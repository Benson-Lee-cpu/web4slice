import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { getSimplifyBase, previewSimplify, finishSimplify, cancelSimplify, useStore } from "../state/store";
import { SliderField } from "./SliderField";
import { CloseIcon, WireframeIcon } from "./Icons";

/** Independent studio preview scene (own WebGLRenderer so it never competes with main viewport WebGPU context). */
class Preview {
  private r = new THREE.WebGLRenderer({ antialias: true });
  private scene = new THREE.Scene();
  private cam = new THREE.PerspectiveCamera(42, 1, 1, 10000);
  private ctl: OrbitControls;
  private mesh: THREE.Mesh | null = null;
  private wire: THREE.Mesh | null = null;
  private mat = new THREE.MeshStandardMaterial({
    color: "#E4DED4",
    roughness: 0.72,
    metalness: 0.03,
    polygonOffset: true,
    polygonOffsetFactor: 1,
    polygonOffsetUnits: 1,
  });
  private wireMat = new THREE.MeshBasicMaterial({ color: 0x101216, wireframe: true, transparent: true, opacity: 0.52 });
  private raf = 0;
  private ro: ResizeObserver;
  private dirty = true;
  private framed = false;
  private showWire = false;

  constructor(private host: HTMLElement) {
    this.cam.up.set(0, 0, 1);
    this.r.setClearColor(0x101216);
    this.r.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
    this.r.toneMapping = THREE.ACESFilmicToneMapping;
    this.r.toneMappingExposure = 1.04;
    this.r.domElement.style.cssText = "position:absolute;inset:0;width:100%;height:100%;display:block;touch-action:none";
    host.appendChild(this.r.domElement);

    this.scene.add(new THREE.HemisphereLight(0xf6f3ee, 0x222630, 1.35));
    const key = new THREE.DirectionalLight(0xfff5e8, 1.8);
    key.position.set(1.4, -1.2, 2.2);
    this.scene.add(key);
    const rim = new THREE.DirectionalLight(0xb8cde8, 0.9);
    rim.position.set(-1.6, 1.5, 1.15);
    this.scene.add(rim);

    this.ctl = new OrbitControls(this.cam, this.r.domElement);
    this.ctl.addEventListener("change", () => (this.dirty = true));
    this.ro = new ResizeObserver(() => {
      const w = host.clientWidth || 1;
      const h = host.clientHeight || 1;
      this.r.setSize(w, h, false);
      this.cam.aspect = w / h;
      this.cam.updateProjectionMatrix();
      this.dirty = true;
    });
    this.ro.observe(host);
    const loop = () => {
      this.raf = requestAnimationFrame(loop);
      if (!this.dirty) return;
      this.dirty = false;
      this.r.render(this.scene, this.cam);
    };
    loop();
  }

  setWire(on: boolean) {
    this.showWire = on;
    if (this.wire) this.wire.visible = on;
    this.dirty = true;
  }

  setMesh(positions: Float32Array, indices: Uint32Array) {
    if (this.mesh) {
      this.scene.remove(this.mesh, this.wire!);
      this.mesh.geometry.dispose();
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    g.setIndex(new THREE.BufferAttribute(indices, 1));
    const triCount = indices.length / 3;
    // Skip heavy CPU vertex normal computation on massive >120k meshes (use GPU dFdx/dFdy flat shading instead!)
    const useFlat = triCount > 120_000;
    if (this.mat.flatShading !== useFlat) {
      this.mat.flatShading = useFlat;
      this.mat.needsUpdate = true;
    }
    if (!useFlat) g.computeVertexNormals();
    this.mesh = new THREE.Mesh(g, this.mat);
    this.wire = new THREE.Mesh(g, this.wireMat);
    this.wire.visible = this.showWire;
    this.scene.add(this.mesh, this.wire);
    if (!this.framed) {
      g.computeBoundingBox();
      const bb = g.boundingBox!;
      const c = bb.getCenter(new THREE.Vector3());
      const size = Math.max(...bb.getSize(new THREE.Vector3()).toArray(), 1);
      this.ctl.target.copy(c);
      this.cam.position.copy(c).add(new THREE.Vector3(1.05, -1.05, 0.78).normalize().multiplyScalar(size * 2.35));
      this.cam.near = size / 1000;
      this.cam.far = size * 30;
      this.cam.updateProjectionMatrix();
      this.ctl.update();
      this.framed = true;
    }
    this.dirty = true;
  }

  dispose() {
    cancelAnimationFrame(this.raf);
    this.ro.disconnect();
    this.ctl.dispose();
    this.mesh?.geometry.dispose();
    this.mat.dispose();
    this.wireMat.dispose();
    this.r.dispose();
    this.r.forceContextLoss();
    this.r.domElement.remove();
  }
}

const PRESETS = [
  { pct: 0, label: "原始 0%" },
  { pct: 25, label: "−25%" },
  { pct: 50, label: "−50%" },
  { pct: 75, label: "−75%" },
  { pct: 90, label: "−90%" },
] as const;

export function SimplifyDialog() {
  const sim = useStore(s => s.simplify!);
  const faces = sim.faces;
  const host = useRef<HTMLDivElement>(null);
  const pv = useRef<Preview | null>(null);
  const seq = useRef(0);
  const ok = useRef<HTMLButtonElement>(null);

  const [pct, setPct] = useState(0);
  const [wire, setWire] = useState(false);
  const [actual, setActual] = useState<number | null>(faces);
  const [previewMs, setPreviewMs] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const p = new Preview(host.current!);
    pv.current = p;
    const b = getSimplifyBase();
    if (b) p.setMesh(b.positions, b.indices);
    ok.current?.focus();
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") cancelSimplify(); };
    addEventListener("keydown", k);
    return () => {
      removeEventListener("keydown", k);
      p.dispose();
      pv.current = null;
    };
  }, []);

  useEffect(() => {
    pv.current?.setWire(wire);
  }, [wire]);

  useEffect(() => {
    const my = ++seq.current;
    if (pct === 0) {
      const b = getSimplifyBase();
      if (b) pv.current?.setMesh(b.positions, b.indices);
      setActual(faces);
      setPreviewMs(null);
      setBusy(false);
      return;
    }
    setBusy(true);
    setActual(null);
    const t = setTimeout(async () => {
      try {
        const r = await previewSimplify(pct / 100);
        if (my !== seq.current) return;
        pv.current?.setMesh(r.positions, r.indices);
        setActual(r.faces);
        setPreviewMs(r.ms ?? null);
      } catch {
        /* keep previous preview */
      }
      if (my === seq.current) setBusy(false);
    }, 120);
    return () => clearTimeout(t);
  }, [pct, faces]);

  const est = Math.max(4, Math.floor(faces * (1 - pct / 100)));
  const shown = actual ?? est;

  return (
    <div className="modal-bg" onMouseDown={e => { if (e.target === e.currentTarget) cancelSimplify(); }}>
      <div className="modal simplify" role="dialog" aria-modal="true" aria-labelledby="simp-title" aria-describedby="simp-desc">
        <header className="modal-head">
          <div>
            <h3 id="simp-title">匯入模型減面設定</h3>
            <p id="simp-desc" className="simp-sub">
              {sim.fileName} · 原始 <span className="num">{faces.toLocaleString()}</span> 面
            </p>
          </div>
          <button type="button" className="icon-btn" aria-label="取消匯入" onClick={() => cancelSimplify()}>
            <CloseIcon />
          </button>
        </header>

        <div className="simp-content">
          <div className="prev" ref={host}>
            <button
              type="button"
              className={"simp-wire-btn icon-text" + (wire ? " is-on" : "")}
              aria-pressed={wire}
              onClick={() => setWire(w => !w)}
            >
              <WireframeIcon />
              <span>網格線</span>
            </button>
            <span className="simp-badge" aria-live="polite">
              {busy ? "預覽計算中…" : `${shown.toLocaleString()} 面`}
            </span>
          </div>

          <SliderField
            label="減少面數比例"
            value={pct}
            min={0}
            max={95}
            step={1}
            unit="%"
            onChange={v => setPct(v)}
          />

          <div className="preset-strip" role="group" aria-label="快速減面比例">
            {PRESETS.map(p => (
              <button
                key={p.pct}
                type="button"
                className={"btn-preset" + (pct === p.pct ? " is-on" : "")}
                onClick={() => setPct(p.pct)}
              >
                {p.label}
              </button>
            ))}
          </div>

          <div className="simp-summary">
            {pct === 0 ? (
              <span>保留原始完整網格（<strong className="num">{faces.toLocaleString()}</strong> 面）</span>
            ) : (
              <span>
                減少 <strong className="num">{pct}%</strong> ·{" "}
                <strong className="num">{shown.toLocaleString()}</strong> 面（原始{" "}
                <span className="num">{faces.toLocaleString()}</span> 面
                {previewMs !== null ? ` · ${previewMs} ms` : ""}）
              </span>
            )}
          </div>
        </div>

        <footer className="modal-actions">
          <button type="button" className="btn-secondary" onClick={() => cancelSimplify()}>取消匯入</button>
          <button type="button" ref={ok} className="btn-primary" onClick={() => finishSimplify(pct / 100)}>
            {pct === 0 ? "以原始面數匯入" : `減面 ${pct}% 並匯入`}
          </button>
        </footer>
      </div>
    </div>
  );
}
