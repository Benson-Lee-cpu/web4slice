import { Suspense, lazy, useEffect, useRef, useState } from "react";
import { Viewport, type MaterialFinish } from "../render/viewport";
import { SliderField } from "./SliderField";
import {
  AlertIcon,
  CheckIcon,
  CloseIcon,
  CubeIcon,
  DownloadIcon,
  HelpIcon,
  LayersIcon,
  PaletteIcon,
  PlusIcon,
  RefreshIcon,
  ResetViewIcon,
  RotateLeftIcon,
  RotateRightIcon,
  SlidersIcon,
  TargetIcon,
  TrashIcon,
  UploadIcon,
  WireframeIcon,
} from "./Icons";
import {
  useStore,
  attachViewport,
  setForm,
  addRule,
  removeRule,
  selectRule,
  setCarry,
  setParams,
  setExportFormat,
  setExportOptimize,
  setView,
  formatRule,
  runSlice,
  cancelJob,
  exportStl,
  loadFile,
  loadDemo,
  dismissError,
  dismissNotice,
  fmt1,
  sizeOf,
  MAX_LAYERS,
  initEnv,
  dismissEnv,
  rotateView,
  resetView,
  resetColors,
  DEFAULT_COLORS,
  togglePick,
  applyUnitScale,
  dismissUnitHint,
  confirmExport,
  cancelExportConfirm,
  layerList,
} from "../state/store";
import type { ExportFormat, ExportOptimizeMode, SliceEngine } from "../workers/protocol";
import { DebugHud } from "./DebugHud";
import { HelpDialog } from "./HelpDialog";
import { SizeStatusBar } from "./SizeStatusBar";

const SimplifyDialog = lazy(() => import("./SimplifyDialog").then(m => ({ default: m.SimplifyDialog })));
const DEBUG = new URLSearchParams(location.search).has("debug");

const ENGINE_OPTIONS: { id: SliceEngine; label: string; desc: string }[] = [
  { id: "warp", label: "連續平滑", desc: "高密度平滑曲面，自動控管於 75 萬面以內" },
  { id: "solid3d", label: "真 3D 切片", desc: "精準切割，零失真合併" },
  { id: "contour25d", label: "2.5D 等高線", desc: "去共線冗餘，階梯紋理" },
];

const FINISH_OPTIONS: { id: MaterialFinish; label: string }[] = [
  { id: "plaster", label: "石膏" },
  { id: "ceramic", label: "陶土" },
  { id: "aluminum", label: "霧鋁" },
];

const FORMAT_OPTIONS: { id: ExportFormat; label: string }[] = [
  { id: "stl", label: "STL" },
  { id: "3mf", label: "3MF" },
  { id: "obj", label: "OBJ" },
];

const LAYER_PRESETS = [10, 50, 100, 300, 1000] as const;

function ColorSwatch({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const i = ref.current;
    if (!i) return;
    const done = () => i.blur();
    i.addEventListener("change", done);
    return () => i.removeEventListener("change", done);
  }, []);
  const release = (e: React.PointerEvent<HTMLInputElement>) => {
    const a = document.activeElement;
    if (a instanceof HTMLInputElement && a.type === "color" && a !== e.currentTarget) a.blur();
  };
  return (
    <label className="swatch-item">
      <span className="swatch-chip" style={{ background: value }} aria-hidden="true" />
      <span className="swatch-label">{label}</span>
      <input ref={ref} type="color" value={value} onChange={e => onChange(e.target.value)} onPointerDown={release} aria-label={label} />
    </label>
  );
}

function Sidebar({ onRequestReload }: { onRequestReload: () => void }) {
  const s = useStore();
  const fileRef = useRef<HTMLInputElement>(null);
  const N = s.params.layerCount;
  const f = s.form;
  const orig = s.info ? sizeOf(s.info) : null;
  const [help, setHelp] = useState(false);

  const exportLabel = `匯出 ${s.exportFormat.toUpperCase()} 模型`;
  const activeEngine = ENGINE_OPTIONS.find(o => o.id === s.params.engine)!;

  return (
    <aside className="sidebar" aria-label="控制工作室">
      <header className="brand-header">
        <div className="brand-title-wrap">
          <span className="brand-mark" aria-hidden="true" />
          <div className="brand-copy">
            <h1 className="brand-title">真 ‧ 切片</h1>
            <span className="brand-sub">3D 空間形變工作室</span>
          </div>
        </div>
        <div className="header-actions">
          <button type="button" className="btn-ghost small icon-text" onClick={onRequestReload} title="重新整理並恢復初始值" aria-label="重設並恢復初始值">
            <RefreshIcon />
            <span>重設</span>
          </button>
          <button type="button" className="btn-ghost small icon-text" onClick={() => setHelp(true)} aria-label="開啟使用說明">
            <HelpIcon />
            <span>說明</span>
          </button>
        </div>
      </header>
      {help && <HelpDialog onClose={() => setHelp(false)} />}

      <div className="sidebar-scroll">
        {/* Section 1: Model Source */}
        <section className="section">
          <div className="section-head">
            <CubeIcon />
            <h2>模型來源</h2>
          </div>

          <input
            ref={fileRef}
            type="file"
            hidden
            accept=".stl,.obj,.3mf,.ply"
            onChange={e => {
              const fl = e.target.files?.[0];
              if (fl) loadFile(fl);
              e.target.value = "";
            }}
          />

          <button
            type="button"
            className="btn-secondary full icon-text"
            disabled={s.busy || s.picking}
            onClick={() => fileRef.current?.click()}
          >
            <UploadIcon />
            <span>匯入 3D 模型（STL / 3MF / OBJ / PLY）</span>
          </button>

          <div className="demo-strip" role="group" aria-label="示範模型">
            <button type="button" className="btn-chip" disabled={s.busy || s.picking} onClick={() => loadDemo("cyl")}>
              圓柱半球 28cm
            </button>
            <button type="button" className="btn-chip" disabled={s.busy || s.picking} onClick={() => loadDemo("box")}>
              長方柱 20cm
            </button>
            <button type="button" className="btn-chip" disabled={s.busy || s.picking} onClick={() => loadDemo("fru")}>
              梯形台 8cm
            </button>
          </div>

          {s.info && (
            <div className="model-card">
              <div className="model-card-top">
                <span className="model-name" title={s.info.fileName}>{s.info.fileName}</span>
                <span className={"status-tag " + (s.info.isManifold ? "ok" : "warn")}>
                  {s.info.isManifold ? <CheckIcon /> : <AlertIcon />}
                  <span>{s.info.isManifold ? "水密" : "非封閉"}</span>
                </span>
              </div>
              <dl className="metrics-grid">
                <div>
                  <dt>原始 / 輸出面數</dt>
                  <dd className="num">
                    {s.info.faceCount.toLocaleString()}
                    {s.sliceTriangles > 0 ? ` → ${s.sliceTriangles.toLocaleString()}` : ""}
                  </dd>
                </div>
                <div>
                  <dt>成品尺寸 (mm)</dt>
                  <dd className="num">{s.dims ? fmt1(s.dims.size) : orig ? fmt1(orig) : "—"}</dd>
                </div>
              </dl>
              <div className="model-card-actions">
                <button
                  type="button"
                  className={"btn-subtle icon-text" + (s.picking ? " is-active" : "")}
                  disabled={s.busy}
                  onClick={() => togglePick()}
                >
                  <TargetIcon />
                  <span>{s.picking ? "取消貼地模式" : "底面貼地對齊"}</span>
                </button>
                <span className="status-note num">
                  {s.params.engine === "warp"
                    ? `平滑流形${s.sliceMs !== null ? ` · ${s.sliceMs} ms` : ""}`
                    : s.sliceH > 0
                      ? `層高 ${s.sliceH.toFixed(2)} mm · ${s.slots.length} 層`
                      : s.status}
                </span>
              </div>
            </div>
          )}

          {s.unitHint && (
            <div className="unit-banner" role="alert">
              <p>模型最長邊小於 5 mm，可能是公分或英吋單位。</p>
              <div className="unit-actions">
                <button type="button" className="btn-chip" onClick={() => applyUnitScale(10)}>換算公分 ×10</button>
                <button type="button" className="btn-chip" onClick={() => applyUnitScale(25.4)}>換算英吋 ×25.4</button>
                <button type="button" className="btn-ghost" onClick={dismissUnitHint}>忽略</button>
              </div>
            </div>
          )}
        </section>

        {/* Section 2: Engine & Slicing */}
        <section className="section">
          <div className="section-head">
            <LayersIcon />
            <h2>形變與切片</h2>
          </div>

          <div className="segmented" role="radiogroup" aria-label="形變與切片引擎">
            {ENGINE_OPTIONS.map(opt => (
              <button
                key={opt.id}
                type="button"
                role="radio"
                aria-checked={s.params.engine === opt.id}
                className={"seg-btn" + (s.params.engine === opt.id ? " is-on" : "")}
                disabled={s.busy || s.picking}
                onClick={() => setParams({ engine: opt.id })}
              >
                {opt.label}
              </button>
            ))}
          </div>
          <p className="field-caption">{activeEngine.desc}</p>

          <SliderField
            label={s.params.engine === "warp" ? "參考切分層數" : "總切片層數"}
            value={s.params.layerCount}
            min={2}
            max={MAX_LAYERS}
            step={1}
            unit="層"
            logarithmic
            disabled={s.busy}
            onChange={v => setParams({ layerCount: v })}
          />

          <div className="preset-strip" role="group" aria-label="常用切片層數">
            {LAYER_PRESETS.map(cnt => (
              <button
                key={cnt}
                type="button"
                className={"btn-preset" + (s.params.layerCount === cnt ? " is-on" : "")}
                disabled={s.busy}
                onClick={() => setParams({ layerCount: cnt })}
              >
                {cnt}
              </button>
            ))}
          </div>

          {s.params.engine !== "warp" && (
            <SliderField
              label="層間重疊"
              value={s.params.overlapMm}
              min={0}
              max={0.5}
              step={0.01}
              decimals={2}
              unit="mm"
              disabled={s.busy}
              onChange={v => setParams({ overlapMm: v })}
            />
          )}

          {s.params.engine === "contour25d" && (
            <div className="inline-control">
              <label htmlFor="contour-prec">2D 輪廓精度</label>
              <select
                id="contour-prec"
                className="select-input"
                value={String(s.params.contourSimplifyMm ?? 0.0001)}
                onChange={e => setParams({ contourSimplifyMm: Number(e.target.value) })}
              >
                <option value="0.0001">完全無損（去除共線冗餘）</option>
                <option value="0.1">列印精準 0.10 mm</option>
                <option value="0.25">俐落簡化 0.25 mm</option>
              </select>
            </div>
          )}

          <button
            type="button"
            className="btn-secondary full icon-text"
            disabled={s.busy || s.picking || !s.info}
            onClick={() => runSlice()}
          >
            <RefreshIcon />
            <span>{s.params.engine === "warp" ? "重新計算形變" : "套用切片設定"}</span>
          </button>
        </section>

        {/* Section 3: Deformation Rules */}
        <section className="section">
          <div className="section-head">
            <SlidersIcon />
            <h2>變形規則</h2>
          </div>

          <div className="rule-group">
            <span className="subhead">作用區間</span>
            <div className="slider-pair">
              <SliderField
                label="起始層"
                value={f.start}
                min={1}
                max={N}
                step={1}
                unit="層"
                onChange={v => setForm({ start: Math.min(v, f.end) })}
              />
              <SliderField
                label="結束層"
                value={f.end}
                min={1}
                max={N}
                step={1}
                unit="層"
                onChange={v => setForm({ end: Math.max(v, f.start) })}
              />
            </div>
          </div>

          <div className="rule-group">
            <span className="subhead">線性平移（每層遞進）</span>
            <SliderField
              label="前後遞進 Y"
              value={f.fbCm}
              min={-50}
              max={50}
              sliderMin={-5}
              sliderMax={5}
              step={0.05}
              decimals={2}
              unit="cm"
              onChange={v => setForm({ fbCm: v })}
            />
            <SliderField
              label="左右遞進 X"
              value={f.lrCm}
              min={-50}
              max={50}
              sliderMin={-5}
              sliderMax={5}
              step={0.05}
              decimals={2}
              unit="cm"
              onChange={v => setForm({ lrCm: v })}
            />
          </div>

          <div className="rule-group">
            <span className="subhead">螺旋與旋轉</span>
            <SliderField
              label="每層旋轉角"
              value={f.dth}
              min={-180}
              max={180}
              sliderMin={-30}
              sliderMax={30}
              step={0.5}
              decimals={1}
              unit="°"
              onChange={v => setForm({ dth: v })}
            />
            <SliderField
              label="螺旋中心 X"
              value={f.cxCm}
              min={-500}
              max={500}
              sliderMin={-20}
              sliderMax={20}
              step={0.5}
              decimals={1}
              unit="cm"
              onChange={v => setForm({ cxCm: v })}
            />
            <SliderField
              label="螺旋中心 Y"
              value={f.cyCm}
              min={-500}
              max={500}
              sliderMin={-20}
              sliderMax={20}
              step={0.5}
              decimals={1}
              unit="cm"
              onChange={v => setForm({ cyCm: v })}
            />
            <SliderField
              label="額外自轉角"
              value={f.meshDth}
              min={-180}
              max={180}
              sliderMin={-30}
              sliderMax={30}
              step={0.5}
              decimals={1}
              unit="°"
              onChange={v => setForm({ meshDth: v })}
            />
          </div>

          <div className="toggle-stack">
            <label className="toggle-row">
              <input type="checkbox" checked={f.keepOri} onChange={e => setForm({ keepOri: e.target.checked })} />
              <span className="toggle-box" aria-hidden="true" />
              <span>僅沿軌道平移，保持模型原始朝向</span>
            </label>
            <label className="toggle-row">
              <input type="checkbox" checked={s.carry} onChange={e => setCarry(e.target.checked)} />
              <span className="toggle-box" aria-hidden="true" />
              <span>結束層之後延續累積偏移與旋轉</span>
            </label>
          </div>

          <div className="rule-actions">
            <button type="button" className="btn-secondary icon-text" onClick={addRule}>
              <PlusIcon />
              <span>新增規則</span>
            </button>
            <button
              type="button"
              className="btn-danger-ghost icon-text"
              onClick={removeRule}
              disabled={s.selected < 0}
            >
              <TrashIcon />
              <span>刪除規則</span>
            </button>
          </div>

          {s.rules.length > 0 ? (
            <ul className="rule-list" aria-label="已套用的變形規則">
              {s.rules.map((r, i) => (
                <li key={i}>
                  <button
                    type="button"
                    className={"rule-item" + (i === s.selected ? " is-selected" : "")}
                    onClick={() => selectRule(i)}
                  >
                    <span className="rule-text">{formatRule(r)}</span>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <div className="empty-rules">
              尚未新增變形規則。調整上方滑桿後點選「新增規則」即可即時預覽效果。
            </div>
          )}
        </section>
      </div>

      {/* Sticky Export Dock — single primary CTA */}
      <footer className="export-dock">
        <div className="export-head">
          <span className="export-label">匯出格式</span>
          <div className="format-seg" role="radiogroup" aria-label="匯出檔案格式">
            {FORMAT_OPTIONS.map(opt => (
              <button
                key={opt.id}
                type="button"
                role="radio"
                aria-checked={s.exportFormat === opt.id}
                className={"fmt-btn" + (s.exportFormat === opt.id ? " is-on" : "")}
                onClick={() => setExportFormat(opt.id)}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {s.params.engine === "solid3d" && (
          <label className="toggle-row compact">
            <input
              type="checkbox"
              checked={s.exportOptimize === "merge_unchanged"}
              onChange={e => setExportOptimize((e.target.checked ? "merge_unchanged" : "none") as ExportOptimizeMode)}
            />
            <span className="toggle-box" aria-hidden="true" />
            <span>無損合併未變形區段（減少多餘切面）</span>
          </label>
        )}

        <button
          type="button"
          className="btn-primary full icon-text"
          disabled={s.busy || s.picking || !s.slots.length}
          onClick={() => exportStl()}
        >
          <DownloadIcon />
          <span>{exportLabel}</span>
        </button>
      </footer>
    </aside>
  );
}

function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  const ok = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    ok.current?.focus();
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    addEventListener("keydown", k);
    return () => removeEventListener("keydown", k);
  }, [onClose]);
  return (
    <div className="modal-bg" role="dialog" aria-modal="true" aria-label={title} onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="modal">
        <header className="modal-head">
          <h3>{title}</h3>
          <button type="button" className="icon-btn" aria-label="關閉" onClick={onClose}>
            <CloseIcon />
          </button>
        </header>
        <div className="modal-body">{children}</div>
        <footer className="modal-actions">
          <button ref={ok} type="button" className="btn-primary" onClick={onClose}>關閉</button>
        </footer>
      </div>
    </div>
  );
}

export function App() {
  const host = useRef<HTMLDivElement>(null);
  const fileDropRef = useRef<HTMLInputElement>(null);
  const allowUnloadRef = useRef(false);
  const s = useStore();
  const [sidebarW, setSidebarW] = useState(368);
  const [drag, setDrag] = useState(false);
  const [vpError, setVpError] = useState("");
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [reloadWarn, setReloadWarn] = useState(false);

  useEffect(() => {
    document.body.classList.toggle("busy-cursor", s.busy);
  }, [s.busy]);

  useEffect(() => {
    // Browser native reload / tab close warning; bypassed only after the user confirms in-app reset
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (allowUnloadRef.current) return;
      e.preventDefault();
      e.returnValue = "";
    };
    // Intercept keyboard reload (Cmd+R / Ctrl+R / F5) to display our explicit warning & reset dialog
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setReloadWarn(false);
        return;
      }
      const isReloadKey = e.key === "F5" || ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "r");
      if (!isReloadKey) return;
      e.preventDefault();
      setReloadWarn(true);
    };
    addEventListener("beforeunload", onBeforeUnload);
    addEventListener("keydown", onKeyDown);
    return () => {
      removeEventListener("beforeunload", onBeforeUnload);
      removeEventListener("keydown", onKeyDown);
    };
  }, []);

  const confirmReload = () => {
    allowUnloadRef.current = true;
    setReloadWarn(false);
    try { sessionStorage.clear(); } catch { /* ignore */ }
    location.reload();
  };

  useEffect(() => {
    initEnv();
    let vp: Viewport | null = null;
    let dead = false;
    Viewport.create(host.current!)
      .then(v => {
        if (dead) { v.dispose(); return; }
        vp = v;
        attachViewport(v);
      })
      .catch(e => setVpError(String(e?.message ?? e)));
    return () => {
      dead = true;
      vp?.dispose();
    };
  }, []);

  const startDrag = (e: React.PointerEvent) => {
    e.preventDefault();
    const x0 = e.clientX;
    const w0 = sidebarW;
    const move = (m: PointerEvent) => setSidebarW(Math.max(320, Math.min(480, w0 + m.clientX - x0)));
    const up = () => {
      removeEventListener("pointermove", move);
      removeEventListener("pointerup", up);
    };
    addEventListener("pointermove", move);
    addEventListener("pointerup", up);
  };

  const colorsDefault =
    (["bg", "grid", "odd", "even"] as const).every(k => s.view[k] === DEFAULT_COLORS[k]) && s.view.finish === "plaster";

  return (
    <div className="studio-shell">
      <div className="sidebar-slot" style={{ width: sidebarW }}>
        <Sidebar onRequestReload={() => setReloadWarn(true)} />
      </div>
      <div className="splitter" onPointerDown={startDrag} role="separator" aria-orientation="vertical" aria-label="調整側欄寬度" />

      <main className="stage-slot">
        <div
          className={"viewport" + (drag ? " is-drag" : "") + (s.picking ? " is-picking" : "")}
          ref={host}
          onDragOver={e => { e.preventDefault(); setDrag(true); }}
          onDragLeave={() => setDrag(false)}
          onDrop={e => {
            e.preventDefault();
            setDrag(false);
            const fl = e.dataTransfer.files[0];
            if (fl) loadFile(fl);
          }}
        >
          {/* Top-left quiet telemetry pill */}
          {s.info && (
            <div className="stage-telemetry" aria-live="polite">
              <span className={"tele-ico " + (s.info.isManifold ? "ok" : "warn")} aria-label={s.info.isManifold ? "水密流形" : "非封閉網格"}>
                {s.info.isManifold ? <CheckIcon /> : <AlertIcon />}
              </span>
              <span className="tele-name">{s.info.fileName}</span>
              <span className="tele-sep" aria-hidden="true" />
              <span className="tele-num">{s.sliceTriangles > 0 ? `${s.sliceTriangles.toLocaleString()} 面` : `${s.info.faceCount.toLocaleString()} 面`}</span>
              {s.dims && (
                <>
                  <span className="tele-sep tele-dims" aria-hidden="true" />
                  <span className="tele-num tele-dims">{fmt1(s.dims.size)} mm</span>
                </>
              )}
              {s.sliceMs !== null && (
                <>
                  <span className="tele-sep tele-muted" aria-hidden="true" />
                  <span className="tele-muted">{s.sliceMs} ms · {s.backend || "WebGL2"}</span>
                </>
              )}
            </div>
          )}

          {/* Pick mode banner */}
          {s.picking && (
            <div className="pick-banner" role="status">
              <TargetIcon />
              <span>請在 3D 模型上點選要貼齊建構板的平面</span>
              <button type="button" className="btn-ghost" onClick={() => togglePick()}>取消</button>
            </div>
          )}

          {/* Top-right camera controls above ViewGizmo */}
          <div className="gizmo-ring" aria-hidden="true" />
          <div className="cam-bar" role="toolbar" aria-label="視角控制">
            <button type="button" className="cam-btn" title="向左旋轉 90°" aria-label="向左旋轉 90 度" onClick={() => rotateView(-1)}>
              <RotateLeftIcon />
            </button>
            <button type="button" className="cam-btn" title="重置等角視角" aria-label="重置等角視角" onClick={() => resetView()}>
              <ResetViewIcon />
            </button>
            <button type="button" className="cam-btn" title="向右旋轉 90°" aria-label="向右旋轉 90 度" onClick={() => rotateView(1)}>
              <RotateRightIcon />
            </button>
          </div>

          {/* Empty state inside 3D showcase */}
          {!s.info && !s.busy && (
            <div className="stage-empty" role="status">
              <div className="empty-card">
                <div className="empty-icon">
                  <CubeIcon />
                </div>
                <h2>拖放 3D 模型到此處開始</h2>
                <p>支援 STL、3MF、OBJ 與 PLY 格式，所有幾何運算皆於本機瀏覽器執行。</p>
                <div className="empty-actions">
                  <button type="button" className="btn-secondary icon-text" onClick={() => fileDropRef.current?.click()}>
                    <UploadIcon />
                    <span>選擇模型檔案</span>
                  </button>
                  <button type="button" className="btn-ghost" onClick={() => loadDemo("cyl")}>
                    載入圓柱半球示範
                  </button>
                </div>
                <input
                  ref={fileDropRef}
                  type="file"
                  hidden
                  accept=".stl,.obj,.3mf,.ply"
                  onChange={e => {
                    const fl = e.target.files?.[0];
                    if (fl) loadFile(fl);
                    e.target.value = "";
                  }}
                />
              </div>
            </div>
          )}

          {/* Busy progress overlay */}
          {s.busy && s.progress && (
            <div className="busy-overlay" role="status" aria-live="polite">
              <div className="busy-card">
                <div className="busy-title">
                  <span>{s.progress.stage}</span>
                  {s.progress.total > 1 && (
                    <span className="num">{s.progress.done} / {s.progress.total}</span>
                  )}
                </div>
                <div className="progress-track">
                  <div
                    className="progress-fill"
                    style={{ width: `${Math.min(100, Math.round((s.progress.done / Math.max(1, s.progress.total)) * 100))}%` }}
                  />
                </div>
                <button type="button" className="btn-ghost" onClick={() => cancelJob()}>取消運算</button>
              </div>
            </div>
          )}

          {/* Bottom floating Studio Dock (Material Finish + Edges + Color Popover) */}
          <div className="studio-dock-wrap">
            {paletteOpen && (
              <div className="palette-popover" role="dialog" aria-label="展示色彩設定">
                <div className="popover-head">
                  <span>展示配色</span>
                  <button
                    type="button"
                    className="btn-ghost small"
                    disabled={colorsDefault}
                    onClick={resetColors}
                  >
                    恢復預設
                  </button>
                </div>
                <div className="swatch-grid">
                  <ColorSwatch label="展示背景" value={s.view.bg} onChange={v => setView({ bg: v })} />
                  <ColorSwatch label="建構網格" value={s.view.grid} onChange={v => setView({ grid: v })} />
                  <ColorSwatch label="奇數層" value={s.view.odd} onChange={v => setView({ odd: v })} />
                  <ColorSwatch label="偶數層" value={s.view.even} onChange={v => setView({ even: v })} />
                </div>
              </div>
            )}

            <div className="studio-dock" role="toolbar" aria-label="模型展示設定">
              <div className="dock-seg" role="radiogroup" aria-label="模型材質質感">
                {FINISH_OPTIONS.map(opt => (
                  <button
                    key={opt.id}
                    type="button"
                    role="radio"
                    aria-checked={s.view.finish === opt.id}
                    className={"dock-btn" + (s.view.finish === opt.id ? " is-on" : "")}
                    onClick={() => setView({ finish: opt.id })}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              <span className="dock-divider" aria-hidden="true" />

              <button
                type="button"
                className={"dock-btn icon-text" + (s.view.showEdges ? " is-on" : "")}
                aria-pressed={s.view.showEdges}
                onClick={() => setView({ showEdges: !s.view.showEdges })}
              >
                <WireframeIcon />
                <span>邊線</span>
              </button>

              <button
                type="button"
                className={"dock-btn icon-text" + (paletteOpen ? " is-on" : "")}
                aria-expanded={paletteOpen}
                onClick={() => setPaletteOpen(o => !o)}
              >
                <PaletteIcon />
                <span>配色</span>
              </button>
            </div>
          </div>

          {DEBUG && <DebugHud />}
          {vpError && <div className="busy-overlay"><div className="busy-card">3D 視窗初始化失敗：{vpError}</div></div>}
        </div>
        <SizeStatusBar />
      </main>

      {s.simplify && <Suspense fallback={null}><SimplifyDialog /></Suspense>}

      {reloadWarn && (
        <div className="modal-bg" role="dialog" aria-modal="true" aria-labelledby="reload-warn-title" onMouseDown={e => { if (e.target === e.currentTarget) setReloadWarn(false); }}>
          <div className="modal">
            <header className="modal-head">
              <div className="warn-title">
                <span className="warn-ico"><AlertIcon /></span>
                <h3 id="reload-warn-title">確認重新整理頁面</h3>
              </div>
              <button type="button" className="icon-btn" aria-label="關閉" onClick={() => setReloadWarn(false)}>
                <CloseIcon />
              </button>
            </header>
            <div className="modal-body">
              <p>重新整理後將清除目前載入的模型、所有變形規則與尺寸設定，並將全數參數恢復為初始值（0）。確定要重新整理嗎？</p>
            </div>
            <footer className="modal-actions">
              <button type="button" className="btn-secondary" onClick={() => setReloadWarn(false)}>取消</button>
              <button type="button" className="btn-primary" onClick={confirmReload}>確認並恢復初始值</button>
            </footer>
          </div>
        </div>
      )}

      {s.envIssues.length > 0 && !s.simplify && (
        <Modal title="環境提示" onClose={dismissEnv}>
          {s.envIssues.map((i, k) => (
            <p key={k} className="env-item">
              <strong className={i.level === "error" ? "is-danger" : "is-warn"}>{i.title}</strong>
              <br />
              {i.detail}
            </p>
          ))}
        </Modal>
      )}

      {s.exportConfirm && (
        <div className="modal-bg" role="dialog" aria-modal="true" aria-label="匯出確認">
          <div className="modal">
            <header className="modal-head">
              <h3>匯出前確認</h3>
              <button type="button" className="icon-btn" aria-label="關閉" onClick={cancelExportConfirm}>
                <CloseIcon />
              </button>
            </header>
            <div className="modal-body">
              <p>下列圖層以盡力路徑產生，網格可能未完全封閉，建議在切片軟體中確認後再列印：</p>
              <pre className="mono-block">{layerList(s.exportConfirm)}</pre>
            </div>
            <footer className="modal-actions">
              <button type="button" className="btn-secondary" onClick={cancelExportConfirm}>取消</button>
              <button type="button" className="btn-primary" onClick={() => confirmExport()}>繼續匯出</button>
            </footer>
          </div>
        </div>
      )}

      {s.notice && (
        <Modal title="完成" onClose={dismissNotice}>
          <pre className="mono-block">{s.notice}</pre>
        </Modal>
      )}

      {s.error && (
        <Modal title={s.error.title} onClose={dismissError}>
          <p>{s.error.message}</p>
          {s.error.stack && (
            <details className="err-details">
              <summary>詳細技術資訊</summary>
              <pre className="mono-block">{s.error.stack}</pre>
            </details>
          )}
        </Modal>
      )}
    </div>
  );
}
