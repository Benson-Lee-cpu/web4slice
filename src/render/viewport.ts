import * as THREE from "three";
import { CSS2DRenderer } from "three/examples/jsm/renderers/CSS2DRenderer.js";
import { ViewGizmo } from "./ViewGizmo";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { toCreasedNormals } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { MeshBVH, acceleratedRaycast } from "three-mesh-bvh";
import type { LayerGeom } from "../workers/protocol";
import type { Dims } from "../core/dims";
import { buildAxes, disposeGroup } from "./axes";
import { createEdgeMaterial, baryAttribute, type EdgeMaterial } from "./edges";

export type Backend = "WebGPU" | "WebGL2" | "WebGPURenderer (WebGL2 fallback)";
export type MaterialFinish = "plaster" | "ceramic" | "aluminum";

const FINISH_PARAMS: Record<MaterialFinish, { roughness: number; metalness: number }> = {
  plaster: { roughness: 0.74, metalness: 0.03 },
  ceramic: { roughness: 0.40, metalness: 0.08 },
  aluminum: { roughness: 0.32, metalness: 0.56 },
};

const WARN = new THREE.Color("#E09F3E");

const AXIS_TIP: Record<string, string> = {
  posX: "從 +X 方向看（右視）",
  negX: "從 −X 方向看（左視）",
  posY: "從 +Y 方向看（後視）",
  negY: "從 −Y 方向看（前視）",
  posZ: "從 +Z 方向看（俯視）",
  negZ: "從 −Z 方向看（仰視）",
};

/**
 * Architectural studio 3D showcase viewport:
 * - 3-point key/rim/fill lighting + ACES Filmic tone mapping
 * - BatchedMesh layers with per-instance GPU transforms
 * - Dynamic PBR material finishes (plaster / ceramic / aluminum)
 * - Calibrated CSS2D build-plate axes + interactive ViewGizmo
 */
export class Viewport {
  backend: Backend = "WebGL2";
  fallbackReason: string | null = null;
  stats = { fps: 0, cpuMs: 0, calls: 0, tris: 0 };
  private statFrames = 0;
  private statT = performance.now();
  private statCpu = 0;

  private r: any;
  private css = new CSS2DRenderer();
  private scene = new THREE.Scene();
  private cam = new THREE.PerspectiveCamera(42, 1, 1, 10000);
  private ctl!: OrbitControls;
  private vh!: ViewGizmo;
  private hoverType: string | null = null;
  private bm: THREE.BatchedMesh | null = null;
  private ids: number[] = [];
  private bestEffort: boolean[] = [];
  private layerTris = 0;
  private axes: THREE.Group | null = null;
  private trajectory: THREE.Group | null = null;
  private lastDims: Dims | null = null;
  private dirty = true;
  private lastT = performance.now();
  private ro: ResizeObserver;
  private lastMid = 0;
  private colors = { odd: "#DFD7CC", even: "#B4A99D", grid: "#C2B8AA" };
  private finish: MaterialFinish = "plaster";
  private edges = false;
  private edgeMat!: EdgeMaterial;
  private pickEdge: EdgeMaterial | null = null;
  private spin: { from: number; to: number; t: number } | null = null;
  private spinAngle = 0;
  private pickMesh: THREE.Mesh | null = null;
  private onPick: ((n: [number, number, number]) => void) | null = null;

  static async create(host: HTMLElement): Promise<Viewport> {
    const v = new Viewport(host);
    let r: any = null;
    if ("gpu" in navigator && new URLSearchParams(location.search).get("renderer") !== "webgl") {
      try {
        const { WebGPURenderer } = await import("three/webgpu");
        r = new WebGPURenderer({ antialias: true });
        await r.init();
        v.backend = r.backend?.isWebGPUBackend ? "WebGPU" : "WebGPURenderer (WebGL2 fallback)";
      } catch (e) {
        r = null;
        v.fallbackReason = String((e as Error)?.message ?? e);
      }
    }
    if (!r) {
      r = new THREE.WebGLRenderer({ antialias: true });
      v.backend = "WebGL2";
    }
    await v.attach(r, host);
    return v;
  }

  private constructor(private host: HTMLElement) {
    this.cam.up.set(0, 0, 1);

    // 3-point warm architectural studio lighting rig
    const hemi = new THREE.HemisphereLight(0xfffdf9, 0xcec4b5, 1.35);
    this.scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xfff4e6, 1.55);
    keyLight.position.set(1.4, -1.2, 2.2);
    this.scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0xe8e0d5, 0.72);
    rimLight.position.set(-1.6, 1.5, 1.15);
    this.scene.add(rimLight);

    const fillLight = new THREE.DirectionalLight(0xede8e1, 0.48);
    fillLight.position.set(-0.9, -1.4, 0.45);
    this.scene.add(fillLight);

    this.ro = new ResizeObserver(() => this.resize());
  }

  private async attach(r: any, host: HTMLElement) {
    this.r = r;
    r.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
    r.setClearColor(0xefece6);
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 1.02;

    this.edgeMat = await createEdgeMaterial(this.backend !== "WebGL2");
    const fp = FINISH_PARAMS[this.finish];
    this.edgeMat.setSurface(fp.roughness, fp.metalness);

    r.domElement.style.cssText = "position:absolute;inset:0;width:100%;height:100%;display:block";
    host.appendChild(r.domElement);
    this.css.domElement.style.cssText = "position:absolute;inset:0;pointer-events:none;overflow:hidden";
    host.appendChild(this.css.domElement);

    this.ctl = new OrbitControls(this.cam, r.domElement);
    this.ctl.enableDamping = true;
    this.ctl.dampingFactor = 0.08;
    this.ctl.addEventListener("change", () => (this.dirty = true));

    this.vh = new ViewGizmo(this.cam, r.domElement);
    this.vh.location = { top: 52, right: 16, bottom: 0, left: null };
    this.vh.center = this.ctl.target;
    this.vh.setLabels("X", "Y", "Z");
    this.vh.setLabelStyle("600 54px 'IBM Plex Sans', sans-serif", "#ffffff", 30);

    const el: HTMLElement = r.domElement;
    let down: { x: number; y: number } | null = null;
    el.addEventListener("pointerdown", (e: PointerEvent) => {
      down = e.button === 0 ? { x: e.clientX, y: e.clientY } : null;
    });
    el.addEventListener("pointerup", (e: PointerEvent) => {
      if (this.vh.handleClick(e)) {
        this.dirty = true;
        return;
      }
      if (this.pickMesh && down && Math.hypot(e.clientX - down.x, e.clientY - down.y) < 4) this.pick(e);
      down = null;
    });
    el.addEventListener("pointermove", (e: PointerEvent) => {
      const t = this.vh.handleHover(e);
      if (t === this.hoverType) return;
      this.hoverType = t;
      this.dirty = true;
      el.style.cursor = t ? "pointer" : this.pickMesh ? "crosshair" : "";
      el.title = t ? (AXIS_TIP[t] ?? "") : "";
    });
    el.addEventListener("pointerleave", () => {
      if (this.vh.clearHover()) this.dirty = true;
      this.hoverType = null;
      el.title = "";
      el.style.cursor = this.pickMesh ? "crosshair" : "";
    });
    el.addEventListener("mousedown", (e: MouseEvent) => {
      if (e.button !== 1) return;
      e.preventDefault();
      const now = performance.now();
      if (now - this.lastMid < 400) this.resetView();
      this.lastMid = now;
    });

    this.ro.observe(host);
    this.resize();
    r.autoClear = false;
    r.info.autoReset = false;
    r.setAnimationLoop(() => this.frame());
    this.resetView();
  }

  private resize() {
    const w = this.host.clientWidth || 1;
    const h = this.host.clientHeight || 1;
    const g = Math.round(Math.max(76, Math.min(112, Math.min(w, h) * 0.165)));
    const top = 56;
    if (this.vh) {
      this.vh.size = g;
      this.vh.location = { top, right: 16, bottom: 0, left: null };
    }
    this.host.style.setProperty("--gizmo", g + "px");
    this.host.style.setProperty("--gizmo-top", top + "px");
    this.r.setSize(w, h, false);
    this.css.setSize(w, h);
    this.cam.aspect = w / h;
    this.cam.updateProjectionMatrix();
    this.dirty = true;
  }

  private frame() {
    const now = performance.now();
    const dt = (now - this.lastT) / 1000;
    this.lastT = now;

    if (this.ctl.update()) this.dirty = true;

    if (this.vh.animating) {
      this.vh.update(dt);
      this.dirty = true;
      if (!this.vh.animating) this.ctl.update();
    }
    if (this.spin) {
      const sp = this.spin;
      sp.t = Math.min(1, sp.t + dt / 0.24);
      const e = 1 - Math.pow(1 - sp.t, 3);
      const a = sp.from + (sp.to - sp.from) * e;
      this.orbitZ(a - this.spinAngle);
      this.spinAngle = a;
      if (sp.t >= 1) this.spin = null;
      this.dirty = true;
    }
    if (!this.dirty) return;
    this.dirty = false;

    const t0 = performance.now();
    this.r.info.reset();
    this.r.clear?.();
    this.r.render(this.scene, this.cam);
    this.css.render(this.scene, this.cam);
    this.vh.render(this.r);

    this.statCpu += performance.now() - t0;
    this.statFrames++;
    if (now - this.statT >= 500 || this.statFrames === 1) {
      const inf = this.r.info.render;
      const reportedTris = inf.triangles ?? 0;
      const actualTris = this.pickMesh ? reportedTris : Math.max(reportedTris, this.layerTris);
      this.stats = {
        fps: (this.statFrames * 1000) / Math.max(1, now - this.statT),
        cpuMs: this.statCpu / this.statFrames,
        calls: inf.drawCalls ?? inf.calls ?? 0,
        tris: actualTris,
      };
      if (now - this.statT >= 500) {
        this.statFrames = 0;
        this.statCpu = 0;
        this.statT = now;
      }
    }
  }

  setLayers(geoms: (LayerGeom | null)[], bestEffort: boolean[] = []) {
    if (this.bm) {
      this.scene.remove(this.bm);
      this.bm.dispose();
      this.bm = null;
    }
    this.ids = new Array(geoms.length).fill(-1);
    this.bestEffort = bestEffort;
    let verts = 0, n = 0, maxV = 0;
    for (const g of geoms) {
      if (g) {
        const c = g.positions.length / 3;
        verts += c;
        n++;
        if (c > maxV) maxV = c;
      }
    }
    this.layerTris = Math.floor(verts / 3);
    if (!n) {
      this.stats = { ...this.stats, tris: 0 };
      this.dirty = true;
      return;
    }
    const bm = new THREE.BatchedMesh(n, verts, verts, this.edgeMat.material as THREE.Material);
    bm.sortObjects = false;
    bm.frustumCulled = false;
    const bary = baryAttribute(maxV);
    geoms.forEach((g, i) => {
      if (!g) return;
      const c = g.positions.length / 3;
      const geo = new THREE.BufferGeometry();
      geo.setAttribute("position", new THREE.BufferAttribute(g.positions, 3));
      geo.setAttribute("normal", new THREE.BufferAttribute(g.normals, 3));
      geo.setAttribute("bary", new THREE.BufferAttribute(bary.subarray(0, c * 3), 3));
      geo.setIndex(new THREE.BufferAttribute(Uint32Array.from({ length: c }, (_, k) => k), 1));
      const gid = bm.addGeometry(geo);
      this.ids[i] = bm.addInstance(gid);
      geo.dispose();
    });
    this.bm = bm;
    bm.visible = !this.pickMesh;
    this.scene.add(bm);
    this.recolor();
    this.edgeMat.setEnabled(this.edges);
    this.dirty = true;
  }

  setTransforms(offsets: ArrayLike<number>, anglesDeg: ArrayLike<number>) {
    if (!this.bm) return;
    const m = new THREE.Matrix4();
    for (let i = 0; i < this.ids.length; i++) {
      const id = this.ids[i]!;
      if (id < 0) continue;
      m.makeRotationZ((anglesDeg[i]! * Math.PI) / 180).setPosition(offsets[i * 2]!, offsets[i * 2 + 1]!, 0);
      this.bm.setMatrixAt(id, m);
    }
    this.dirty = true;
  }

  private recolor() {
    if (!this.bm) return;
    const o = new THREE.Color(this.colors.odd);
    const e = new THREE.Color(this.colors.even);
    const c = new THREE.Color();
    this.ids.forEach((id, i) => {
      if (id >= 0) {
        c.copy(i % 2 === 0 ? o : e);
        if (this.bestEffort[i]) c.lerp(WARN, 0.45);
        this.bm!.setColorAt(id, c);
      }
    });
    this.dirty = true;
  }

  setColors(odd: string, even: string) {
    this.colors.odd = odd;
    this.colors.even = even;
    this.recolor();
  }

  setBackground(c: string) {
    this.r.setClearColor(new THREE.Color(c));
    this.dirty = true;
  }

  setGridColor(c: string) {
    this.colors.grid = c;
    if (this.lastDims) this.setAxes(this.lastDims);
  }

  setEdges(on: boolean) {
    this.edges = on;
    this.edgeMat.setEnabled(on);
    this.dirty = true;
  }

  setMaterialFinish(finish: MaterialFinish) {
    this.finish = finish;
    const p = FINISH_PARAMS[finish];
    this.edgeMat?.setSurface(p.roughness, p.metalness);
    this.dirty = true;
  }

  /** Instant 60 FPS GPU preview scaling while user drags the Model Size Status Bar slider. */
  setPreviewScale(ratio: number) {
    if (!this.bm) return;
    const s = Math.max(0.05, Math.min(20, ratio));
    this.bm.scale.setScalar(s);
    this.dirty = true;
  }

  setAxes(d: Dims | null) {
    if (this.axes) {
      this.scene.remove(this.axes);
      disposeGroup(this.axes);
      this.axes = null;
    }
    this.lastDims = d;
    if (d && !this.pickMesh) {
      this.axes = buildAxes(d, this.colors.grid);
      this.scene.add(this.axes);
    }
    this.dirty = true;
  }

  /**
   * Renders a sleek 3D warm-copper center trajectory polyline + optional spiral pivot axis.
   * Gives immediate spatial feedback for cumulative linear & spiral deformation.
   */
  setTrajectory(pathPts: Float32Array | null, pivotXY: [number, number] | null, totalH: number) {
    if (this.trajectory) {
      this.scene.remove(this.trajectory);
      disposeGroup(this.trajectory);
      this.trajectory = null;
    }
    if (this.pickMesh || (!pathPts && !pivotXY) || totalH <= 0) {
      this.dirty = true;
      return;
    }
    const g = new THREE.Group();
    if (pathPts && pathPts.length >= 6) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute("position", new THREE.BufferAttribute(pathPts, 3));
      const mat = new THREE.LineBasicMaterial({ color: "#9A6852", depthTest: false, transparent: true, opacity: 0.92 });
      const line = new THREE.Line(geo, mat);
      line.renderOrder = 10;
      g.add(line);
    }
    if (pivotXY && (Math.abs(pivotXY[0]) > 1e-4 || Math.abs(pivotXY[1]) > 1e-4)) {
      const [px, py] = pivotXY;
      const arm = Math.max(4, Math.min(14, totalH * 0.04));
      const pts = [
        px, py, 0, px, py, totalH,
        px - arm, py, 0.1, px + arm, py, 0.1,
        px, py - arm, 0.1, px, py + arm, 0.1,
      ];
      const pGeo = new THREE.BufferGeometry();
      pGeo.setAttribute("position", new THREE.Float32BufferAttribute(pts, 3));
      const pMat = new THREE.LineBasicMaterial({ color: "#B0826B", transparent: true, opacity: 0.55 });
      g.add(new THREE.LineSegments(pGeo, pMat));
    }
    this.trajectory = g;
    this.scene.add(g);
    this.dirty = true;
  }

  async setPickMesh(m: { positions: Float32Array; indices: Uint32Array } | null, cb?: (n: [number, number, number]) => void) {
    if (this.pickMesh) {
      this.scene.remove(this.pickMesh);
      this.pickMesh.geometry.dispose();
      this.pickMesh = null;
    }
    if (this.pickEdge) {
      this.pickEdge.material.dispose();
      this.pickEdge = null;
    }
    this.onPick = cb ?? null;
    this.r.domElement.style.cursor = m ? "crosshair" : "";
    if (this.bm) this.bm.visible = !m;
    if (!m) {
      this.setAxes(this.lastDims);
      this.dirty = true;
      return;
    }
    if (this.axes) {
      this.scene.remove(this.axes);
      disposeGroup(this.axes);
      this.axes = null;
    }
    const g0 = new THREE.BufferGeometry();
    g0.setAttribute("position", new THREE.BufferAttribute(m.positions, 3));
    g0.setIndex(new THREE.BufferAttribute(m.indices, 1));
    const g = toCreasedNormals(g0, (30 * Math.PI) / 180);
    g0.dispose();
    g.setAttribute("bary", new THREE.BufferAttribute(baryAttribute(g.getAttribute("position").count).slice(0, g.getAttribute("position").count * 3), 3));
    (g as any).boundsTree = new MeshBVH(g);
    this.pickEdge = await createEdgeMaterial(this.backend !== "WebGL2", "#DFD7CC");
    this.pickEdge.setEnabled(true);
    const mesh = new THREE.Mesh(g, this.pickEdge.material as THREE.Material);
    mesh.raycast = acceleratedRaycast as any;
    g.computeBoundingBox();
    this.pickMesh = mesh;
    this.scene.add(mesh);
    const bb = g.boundingBox!;
    const c = bb.getCenter(new THREE.Vector3());
    const size = Math.max(...bb.getSize(new THREE.Vector3()).toArray());
    this.ctl.target.copy(c);
    this.cam.position.copy(c).add(new THREE.Vector3(1.05, -1.05, 0.78).normalize().multiplyScalar(size * 2.35));
    this.cam.near = size / 1000;
    this.cam.far = size * 30;
    this.cam.updateProjectionMatrix();
    this.ctl.update();
    this.dirty = true;
  }

  private pick(e: PointerEvent) {
    const rc = this.r.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(((e.clientX - rc.left) / rc.width) * 2 - 1, -((e.clientY - rc.top) / rc.height) * 2 + 1);
    const ray = new THREE.Raycaster();
    (ray as any).firstHitOnly = true;
    ray.setFromCamera(ndc, this.cam);
    const hit = ray.intersectObject(this.pickMesh!, false)[0];
    if (hit?.face) this.onPick?.([hit.face.normal.x, hit.face.normal.y, hit.face.normal.z]);
  }

  debugSnapshot(): string {
    this.r.clear?.();
    this.r.render(this.scene, this.cam);
    this.vh.render(this.r);
    return this.r.domElement.toDataURL("image/png");
  }

  private orbitZ(rad: number) {
    const t = this.ctl.target;
    const v = this.cam.position.clone().sub(t);
    const c = Math.cos(rad);
    const sn = Math.sin(rad);
    this.cam.position.set(t.x + v.x * c - v.y * sn, t.y + v.x * sn + v.y * c, t.z + v.z);
    this.ctl.update();
  }

  rotateView(dir: 1 | -1) {
    if (this.spin) this.orbitZ(this.spin.to - this.spinAngle);
    this.spin = { from: 0, to: dir * (Math.PI / 2), t: 0 };
    this.spinAngle = 0;
    this.dirty = true;
  }

  debugCamera() {
    const q = this.cam.quaternion;
    return {
      pos: this.cam.position.toArray(),
      target: this.ctl.target.toArray(),
      up: new THREE.Vector3(0, 1, 0).applyQuaternion(q).toArray(),
      right: new THREE.Vector3(1, 0, 0).applyQuaternion(q).toArray(),
    };
  }

  resetView() {
    const d = this.lastDims;
    const c = d ? new THREE.Vector3(...d.min).add(new THREE.Vector3(...d.max)).multiplyScalar(0.5) : new THREE.Vector3(0, 0, 100);
    const size = d ? Math.max(...d.size, 1) : 200;
    const dist = size * 2.35;
    this.ctl.target.copy(c);
    this.cam.position.copy(c).add(new THREE.Vector3(1.05, -1.05, 0.78).normalize().multiplyScalar(dist));
    this.cam.near = dist / 1000;
    this.cam.far = dist * 30;
    this.cam.updateProjectionMatrix();
    this.ctl.update();
    this.dirty = true;
  }

  dispose() {
    this.ro.disconnect();
    this.r.setAnimationLoop(null);
    this.ctl.dispose();
    this.vh.dispose();
    if (this.bm) {
      this.scene.remove(this.bm);
      this.bm.dispose();
      this.bm = null;
    }
    if (this.axes) {
      this.scene.remove(this.axes);
      disposeGroup(this.axes);
      this.axes = null;
    }
    if (this.pickMesh) {
      this.pickMesh.geometry.dispose();
      this.pickMesh = null;
    }
    if (this.trajectory) {
      this.scene.remove(this.trajectory);
      disposeGroup(this.trajectory);
      this.trajectory = null;
    }
    this.pickEdge?.material.dispose();
    this.edgeMat.material.dispose();
    this.r.dispose?.();
    this.r.forceContextLoss?.();
    this.r.domElement.remove();
    this.css.domElement.remove();
  }
}
