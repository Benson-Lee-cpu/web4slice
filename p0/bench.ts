import * as THREE from "three";
import { CSS2DRenderer, CSS2DObject } from "three/examples/jsm/renderers/CSS2DRenderer.js";
import { ViewHelper } from "three/examples/jsm/helpers/ViewHelper.js";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { computeLayerTransforms } from "../src/core/transforms";
import { ticks } from "../src/core/ticks";

const q = new URLSearchParams(location.search);
const N = +(q.get("n") ?? 5000), want = q.get("r") ?? "webgpu";
const hud = document.getElementById("hud")!;
const fail = (e: unknown) => { hud.textContent = "ERROR: " + ((e as Error)?.stack ?? String(e)).slice(0, 600); };
window.addEventListener("unhandledrejection", e => fail(e.reason));
window.addEventListener("error", e => fail(e.error ?? e.message));
const stage = (s: string) => { if (hud.textContent!.startsWith("loading")) hud.textContent = "loading… " + s; };

let renderer: any, backend = "WebGLRenderer";
if (want === "webgpu" && "gpu" in navigator) {
  const { WebGPURenderer } = await import("three/webgpu");
  stage("init"); renderer = new WebGPURenderer({ antialias: true }); await renderer.init(); stage("init done");
  backend = renderer.backend?.isWebGPUBackend ? "WebGPU" : "WebGPURenderer(WebGL2 fallback)";
} else renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(devicePixelRatio); renderer.setSize(innerWidth, innerHeight);
renderer.setClearColor?.(0x181818); document.body.appendChild(renderer.domElement);
renderer.domElement.style.cssText = "position:fixed;inset:0";
const css = new CSS2DRenderer(); css.setSize(innerWidth, innerHeight);
css.domElement.style.cssText = "position:fixed;inset:0;pointer-events:none"; document.body.appendChild(css.domElement);

const scene = new THREE.Scene();
scene.add(new THREE.HemisphereLight(0xffffff, 0x444444, 1.6));
const dl = new THREE.DirectionalLight(0xffffff, 1.5); dl.position.set(1, -1, 2); scene.add(dl);
const camera = new THREE.PerspectiveCamera(45, innerWidth / innerHeight, 1, 5000);
camera.up.set(0, 0, 1); camera.position.set(300, -300, 250);
const controls = new OrbitControls(camera, renderer.domElement); controls.target.set(0, 0, 140);

// per-layer geometry: short cylinder slice, same for every layer (bench only)
const H = 280, sh = H / N, R = 20;
const g = new THREE.CylinderGeometry(R, R, sh, 24, 1).rotateX(Math.PI / 2).translate(0, 0, sh / 2);
const bm = new THREE.BatchedMesh(N, g.attributes.position!.count * N, g.index!.count * N,
  new THREE.MeshStandardMaterial({ roughness: 0.8, flatShading: false }));
const gid = bm.addGeometry(g);
const odd = new THREE.Color("#dfd9d0"), even = new THREE.Color("#8b857c");
const inst: number[] = [];
for (let i = 0; i < N; i++) { const id = bm.addInstance(gid); inst.push(id); bm.setColorAt(id, i % 2 ? even : odd); }
scene.add(bm);

// rules like the default (spiral c=(0,20) 5deg) + sliding dx so every frame all N matrices change
const m4 = new THREE.Matrix4(), rz = new THREE.Matrix4();
let t0 = 0;
function applyRules(t: number) {
  const { offsets, anglesDeg } = computeLayerTransforms([{
    start: 1, end: N, dxMm: 0.02 * Math.sin(t), dyMm: 0, spiralCxMm: 0, spiralCyMm: 20,
    spiralDthDeg: 5 * 10 / N * (1 + 0.5 * Math.sin(t)), keepOrientation: false, selfDthDeg: 0 }], true, N);
  for (let i = 0; i < N; i++) {
    rz.makeRotationZ(anglesDeg[i]! * Math.PI / 180);
    m4.copy(rz).setPosition(offsets[i * 2]!, offsets[i * 2 + 1]!, i * sh);
    bm.setMatrixAt(inst[i]!, m4);
  }
}
applyRules(0);

// axes from 0 (0..W, 0..D, 0..H); here fixed to the static extents just for the bench
const axes = new THREE.Group(); scene.add(axes);
function label(txt: string, p: THREE.Vector3) { const d = document.createElement("div"); d.className = "lbl"; d.textContent = txt; const o = new CSS2DObject(d); o.position.copy(p); axes.add(o); }
const W = 80, D = 80, mn = new THREE.Vector3(-40, -40, 0);
const L = (a: number[], b: number[], c: number) => { const geo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(...a as [number, number, number]), new THREE.Vector3(...b as [number, number, number])]); axes.add(new THREE.Line(geo, new THREE.LineBasicMaterial({ color: c }))); };
L([mn.x, mn.y, 0], [mn.x + W, mn.y, 0], 0xff5555); L([mn.x, mn.y, 0], [mn.x, mn.y + D, 0], 0x55ff55); L([mn.x, mn.y, 0], [mn.x, mn.y, H], 0x5599ff);
for (const v of ticks(W)) label(String(v), new THREE.Vector3(mn.x + v, mn.y - 4, 0));
for (const v of ticks(D)) label(String(v), new THREE.Vector3(mn.x - 4, mn.y + v, 0));
for (const v of ticks(H)) label(String(v), new THREE.Vector3(mn.x, mn.y - 4, v));
label(`X ${W}`, new THREE.Vector3(mn.x + W, mn.y - 4, 0)); label(`Y ${D}`, new THREE.Vector3(mn.x - 4, mn.y + D, 0)); label(`Z ${H}`, new THREE.Vector3(mn.x, mn.y - 4, H));
const grid = new THREE.GridHelper(80, 8, 0x333333, 0x333333); grid.rotation.x = Math.PI / 2; scene.add(grid);

const vh = new ViewHelper(camera, renderer.domElement); vh.setLabels?.("X", "Y", "Z");
window.addEventListener("pointerup", e => { if (e.clientX > innerWidth - 140 && e.clientY < 140) vh.handleClick(e); });
window.addEventListener("resize", () => { camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); renderer.setSize(innerWidth, innerHeight); css.setSize(innerWidth, innerHeight); });

renderer.info.autoReset = false;
let frames = 0, last = performance.now(), fps = 0, animate = true, ms = 0;
window.addEventListener("keydown", e => { if (e.key === " ") animate = !animate; });
stage("loop"); renderer.setAnimationLoop((now: number) => {
  const s = performance.now();
  if (animate) applyRules(now / 1000);
  renderer.info.reset(); controls.update(); renderer.autoClear = false; renderer.clear?.();
  renderer.render(scene, camera); css.render(scene, camera); vh.render(renderer);
  ms += performance.now() - s; frames++;
  if (now - last > 500) { fps = frames * 1000 / (now - last); hud.innerHTML = `<b>${backend}</b>  layers=${N}\nFPS ${fps.toFixed(1)}   CPU/frame ${(ms / frames).toFixed(2)} ms\ndraw calls ${renderer.info.render.drawCalls ?? renderer.info.render.calls}   tris ${renderer.info.render.triangles}\nmatrices updated/frame: ${animate ? N : 0} (space = pause)\n?r=webgl|webgpu  ?n=100|1000|5000`; frames = 0; ms = 0; last = now; }
});
