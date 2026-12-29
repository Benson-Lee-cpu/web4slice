import { Suspense, lazy, useEffect, useRef, useState } from "react";
import { Viewport, type MaterialFinish } from "../render/viewport";
import { SliderField } from "./SliderField";
import {
  AlertIcon,
  ArrowLeftIcon,
  ArrowRightIcon,
  BoxSilhouette,
  CheckIcon,
  CloseIcon,
  ContourStepIcon,
  CubeIcon,
  CylHemiSilhouette,
  DownloadIcon,
  EyeIcon,
  EyeOffIcon,
  FileMeshIcon,
  FrustumSilhouette,
  HelpIcon,
  LayersIcon,
  MeshReduceIcon,
  MoveAxesIcon,
  PaletteIcon,
  PanelCollapseIcon,
  PlusIcon,
  RangeBracketIcon,
  RedoIcon,
  RefreshIcon,
  ResetViewIcon,
  RotateLeftIcon,
  RotateRightIcon,
  SlidersIcon,
  SmoothWaveIcon,
  SolidSliceIcon,
  SpiralIcon,
  TargetIcon,
  TrashIcon,
  UndoIcon,
  UploadIcon,
  WireframeIcon,
} from "./Icons";
import {
  useStore,
  attachViewport,
  setForm,
  addRule,
  removeRuleAt,
  toggleRuleEnabled,
  selectRule,
  setCarry,
  setShowTrajectory,
  undo,
  redo,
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
  reopenSimplify,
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

type StudioStep = "model" | "slice" | "deform" | "export";
type DeformTab = "spiral" | "linear";

const STEPS: { id: StudioStep; label: string; en: string; title: string; subtitle: string; icon: React.ReactNode }[] = [
  { id: "model", label: "模型", en: "MODEL", title: "載入模型", subtitle: "匯入檔案或選擇內建幾何模型", icon: <CubeIcon /> },
  { id: "slice", label: "切片", en: "SLICE", title: "形變與切片", subtitle: "選擇幾何引擎與層數設定", icon: <LayersIcon /> },
  { id: "deform", label: "變形", en: "DEFORM", title: "變形規則", subtitle: "拖曳滑桿調整螺旋與線性偏移", icon: <SlidersIcon /> },
  { id: "export", label: "匯出", en: "EXPORT", title: "匯出模型", subtitle: "選擇 3D 列印或網格檔案格式", icon: <DownloadIcon /> },
];

const ENGINE_OPTIONS: { id: SliceEngine; label: string; desc: string; icon: React.ReactNode }[] = [
  { id: "warp", label: "連續平滑", desc: "高密度平滑曲面，控管於 75 萬面內", icon: <SmoothWaveIcon /> },
  { id: "solid3d", label: "真 3D 切片", desc: "精準切割，零失真合併未變形區段", icon: <SolidSliceIcon /> },
  { id: "contour25d", label: "2.5D 等高線", desc: "去除共線冗餘，俐落階梯層紋", icon: <ContourStepIcon /> },
];

const FINISH_OPTIONS: { id: MaterialFinish; label: string }[] = [
  { id: "plaster", label: "石膏" },
  { id: "ceramic", label: "陶土" },
  { id: "aluminum", label: "霧鋁" },
];

const FORMAT_OPTIONS: { id: ExportFormat; label: string; desc: string }[] = [
  { id: "stl", label: "STL", desc: "通用 Binary 網格" },
  { id: "3mf", label: "3MF", desc: "Bambu · Prusa · Orca" },
  { id: "obj", label: "OBJ", desc: "Blender · 通用建模" },
];

const LAYER_PRESETS = [10, 50, 100, 300, 1000] as const;

const UNIT_LABELS: Record<string, string> = {
  micron: "微米",
  millimeter: "公釐",
  centimeter: "公分",
  inch: "英吋",
  foot: "英尺",
  meter: "公尺",
};

function fmtBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function estimateFormatSize(fmt: ExportFormat, tris: number): string {
  if (tris <= 0) return "";
  if (fmt === "stl") return fmtBytes(84 + tris * 50);
  if (fmt === "3mf") return `約 ${fmtBytes(Math.max(1024, Math.round(tris * 10)))}`;
  return `約 ${fmtBytes(Math.max(512, Math.round(tris * 32)))}`;
}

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

function StudioDrawer({
  step,
  setStep,
  collapsed,
  setCollapsed,
  onRequestReload,
  onOpenHelp,
}: {
  step: StudioStep;
  setStep: (s: StudioStep) => void;
  collapsed: boolean;
  setCollapsed: (v: boolean) => void;
  onRequestReload: () => void;
  onOpenHelp: () => void;
}) {
  const s = useStore();
  const fileRef = useRef<HTMLInputElement>(null);
  const [deformTab, setDeformTab] = useState<DeformTab>("spiral");

  const N = s.params.layerCount;
  const f = s.form;
  const orig = s.info ? sizeOf(s.info) : null;
  const stepIdx = STEPS.findIndex(st => st.id === step);
  const curStep = STEPS[stepIdx]!;
  const exportLabel = `匯出 ${s.exportFormat.toUpperCase()} 模型`;

  return (
    <aside className={"left-dock" + (collapsed ? " is-collapsed" : "")} aria-label="工作室控制列">
      {/* Compact Top Brand Pill spanning rail + drawer */}
      <header className="dock-brand">
        <div className="brand-title-wrap">
          <span className="brand-mark" aria-hidden="true" />
          <div className="brand-copy">
            <h1 className="brand-title">web4slice</h1>
            {!collapsed && <span className="brand-sub">STL 階梯錯位切片</span>}
          </div>
        </div>
        {!collapsed && (
          <div className="header-actions">
            <button type="button" className="icon-btn" disabled={!s.canUndo} onClick={() => undo()} title="復原 (Cmd/Ctrl + Z)" aria-label="復原上一步">
              <UndoIcon />
            </button>
            <button type="button" className="icon-btn" disabled={!s.canRedo} onClick={() => redo()} title="重做 (Cmd/Ctrl + Shift + Z)" aria-label="重做">
              <RedoIcon />
            </button>
            <button type="button" className="icon-btn" onClick={onRequestReload} title="重新整理並恢復初始值" aria-label="重設並恢復初始值">
              <RefreshIcon />
            </button>
            <button type="button" className="icon-btn" onClick={onOpenHelp} title="使用說明" aria-label="開啟使用說明">
              <HelpIcon />
            </button>
            <button type="button" className="icon-btn" onClick={() => setCollapsed(true)} title="收合參數面板" aria-label="收合參數面板">
              <PanelCollapseIcon />
            </button>
          </div>
        )}
      </header>

      <div className="dock-body">
        {/* Far-Left Vertical Icon Rail (Intertwin-style compact step rail) */}
        <nav className="step-rail" aria-label="工作流程步驟">
          {STEPS.map(st => {
            const active = st.id === step && !collapsed;
            const badgeCount = st.id === "deform" ? s.rules.filter(r => r.enabled !== false).length : 0;
            return (
              <button
                key={st.id}
                type="button"
                className={"rail-btn" + (active ? " is-on" : "")}
                aria-current={active ? "step" : undefined}
                onClick={() => {
                  if (collapsed) setCollapsed(false);
                  setStep(st.id);
                }}
              >
                <span className="rail-ico">{st.icon}</span>
                <span className="rail-lbl">{st.label}</span><span className="rail-en">{st.en}</span>
                {badgeCount > 0 && <span className="rail-badge num">{badgeCount}</span>}
              </button>
            );
          })}
          {collapsed && (
            <div className="rail-footer">
              <button type="button" className="rail-mini-btn" onClick={() => setCollapsed(false)} title="展開參數面板" aria-label="展開參數面板">
                <PanelCollapseIcon />
              </button>
              <button type="button" className="rail-mini-btn" onClick={onRequestReload} title="重設並恢復初始值" aria-label="重設並恢復初始值">
                <RefreshIcon />
              </button>
              <button type="button" className="rail-mini-btn" onClick={onOpenHelp} title="使用說明" aria-label="開啟使用說明">
                <HelpIcon />
              </button>
            </div>
          )}
        </nav>

        {/* Active Step Parameter Drawer (compact, zero page scroll) */}
        {!collapsed && (
          <div className="step-drawer">
            <div className="drawer-head">
              <div className="drawer-head-row">
                <span className="drawer-ico">{curStep.icon}</span>
                <h2>{curStep.title}</h2>
                <span className="step-counter num">STEP 0{stepIdx + 1} / 0{STEPS.length} · {curStep.en}</span>
              </div>
              <p className="drawer-sub">{curStep.subtitle}</p>
            </div>

            <div className="drawer-content" key={step}>
              {/* STEP 1: MODEL */}
              {step === "model" && (
                <div className="step-pane">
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

                  <div className="group-caption">
                    <CubeIcon />
                    <span>內建示範模型</span>
                  </div>
                  <div className="demo-cards" role="group" aria-label="示範模型">
                    <button type="button" className="demo-card" disabled={s.busy || s.picking} onClick={() => loadDemo("cyl")}>
                      <CylHemiSilhouette />
                      <span className="demo-name">圓柱半球</span>
                      <span className="demo-meta num">28 cm</span>
                    </button>
                    <button type="button" className="demo-card" disabled={s.busy || s.picking} onClick={() => loadDemo("box")}>
                      <BoxSilhouette />
                      <span className="demo-name">長方柱</span>
                      <span className="demo-meta num">20 cm</span>
                    </button>
                    <button type="button" className="demo-card" disabled={s.busy || s.picking} onClick={() => loadDemo("fru")}>
                      <FrustumSilhouette />
                      <span className="demo-name">梯形台</span>
                      <span className="demo-meta num">8 cm</span>
                    </button>
                  </div>

                  {s.info ? (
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
                        <div className="card-btn-row">
                          <button
                            type="button"
                            className={"btn-subtle icon-text" + (s.picking ? " is-active" : "")}
                            disabled={s.busy}
                            onClick={() => togglePick()}
                          >
                            <TargetIcon />
                            <span>{s.picking ? "取消貼地" : "底面貼地"}</span>
                          </button>
                          <button
                            type="button"
                            className="btn-subtle icon-text"
                            disabled={s.busy || s.picking || s.info.faceCount < 12}
                            onClick={() => reopenSimplify()}
                            title="開啟減面拉桿調整模型三角形數量"
                          >
                            <MeshReduceIcon />
                            <span>調整減面</span>
                          </button>
                        </div>
                        <span className="status-note num">
                          {s.params.engine === "warp"
                            ? `平滑流形${s.sliceMs !== null ? ` · ${s.sliceMs} ms` : ""}`
                            : s.sliceH > 0
                              ? `層高 ${s.sliceH.toFixed(2)} mm`
                              : ""}
                        </span>
                      </div>
                      {s.info.detectedUnit && s.info.detectedUnit !== "millimeter" && (
                        <div className="unit-conv-note">
                          已依檔案單位（{UNIT_LABELS[s.info.detectedUnit] ?? s.info.detectedUnit}）自動換算為 mm
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="empty-box">
                      點選上方按鈕匯入檔案，或直接將 3D 模型拖曳進右側展示台。匯入外部模型時可自由拖曳減面拉桿。
                    </div>
                  )}

                  {s.unitHint && (
                    <div className="unit-banner" role="alert">
                      <p>模型最長邊小於 5 mm，可能是公分或英吋單位。</p>
                      <div className="unit-actions">
                        <button type="button" className="btn-chip" onClick={() => applyUnitScale(10)}>換算公分 ×10</button>
                        <button type="button" className="btn-chip" onClick={() => applyUnitScale(25.4)}>換算英吋 ×25.4</button>
                        <button type="button" className="btn-ghost small" onClick={dismissUnitHint}>忽略</button>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* STEP 2: ENGINE & SLICE */}
              {step === "slice" && (
                <div className="step-pane">
                  <div className="engine-list" role="radiogroup" aria-label="形變與切片引擎">
                    {ENGINE_OPTIONS.map(opt => (
                      <button
                        key={opt.id}
                        type="button"
                        role="radio"
                        aria-checked={s.params.engine === opt.id}
                        className={"engine-card" + (s.params.engine === opt.id ? " is-on" : "")}
                        disabled={s.busy || s.picking}
                        onClick={() => setParams({ engine: opt.id })}
                      >
                        <span className="engine-ico">{opt.icon}</span>
                        <span className="engine-copy">
                          <span className="engine-name">{opt.label}</span>
                          <span className="engine-desc">{opt.desc}</span>
                        </span>
                      </button>
                    ))}
                  </div>

                  <div className="compact-card">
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
                  </div>

                  <button
                    type="button"
                    className="btn-secondary full icon-text"
                    disabled={s.busy || s.picking || !s.info}
                    onClick={() => runSlice()}
                  >
                    <RefreshIcon />
                    <span>{s.params.engine === "warp" ? "重新計算形變" : "套用切片設定"}</span>
                  </button>
                </div>
              )}

              {/* STEP 3: DEFORM RULES (Compact sub-tabs so zero scrolling!) */}
              {step === "deform" && (
                <div className="step-pane">
                  <div className="compact-card">
                    <div className="group-caption">
                      <RangeBracketIcon />
                      <span>作用區間</span>
                    </div>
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

                  <div className="subtab-bar" role="tablist" aria-label="變形方式">
                    <button
                      type="button"
                      role="tab"
                      aria-selected={deformTab === "spiral"}
                      className={"subtab-btn icon-text" + (deformTab === "spiral" ? " is-on" : "")}
                      onClick={() => setDeformTab("spiral")}
                    >
                      <SpiralIcon />
                      <span>螺旋與旋轉</span>
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={deformTab === "linear"}
                      className={"subtab-btn icon-text" + (deformTab === "linear" ? " is-on" : "")}
                      onClick={() => setDeformTab("linear")}
                    >
                      <MoveAxesIcon />
                      <span>線性平移</span>
                    </button>
                  </div>

                  {deformTab === "spiral" ? (
                    <div className="compact-card">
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
                      <div className="slider-pair">
                        <SliderField
                          label="中心 X"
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
                          label="中心 Y"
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
                      </div>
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
                      {Math.abs(f.dth) > 1e-6 && f.cxCm === 0 && f.cyCm === 0 && f.keepOri && (
                        <div className="inline-hint" role="status">
                          <span>中心 (0, 0) 且僅平移時螺旋半徑為 0，不會產生偏移。</span>
                          <button type="button" className="btn-hint-fix" onClick={() => setForm({ cyCm: 2 })}>
                            設中心 Y = 2 cm
                          </button>
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="compact-card">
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
                  )}

                  <div className="toggle-stack">
                    <label className="toggle-row compact">
                      <input type="checkbox" checked={f.keepOri} onChange={e => setForm({ keepOri: e.target.checked })} />
                      <span className="toggle-box" aria-hidden="true" />
                      <span>僅沿軌道平移，保持模型原始朝向</span>
                    </label>
                    <label className="toggle-row compact">
                      <input type="checkbox" checked={s.carry} onChange={e => setCarry(e.target.checked)} />
                      <span className="toggle-box" aria-hidden="true" />
                      <span>結束層之後延續累積偏移與旋轉</span>
                    </label>
                  </div>

                  <button type="button" className="btn-secondary full icon-text" onClick={addRule}>
                    <PlusIcon />
                    <span>新增規則</span>
                  </button>

                  {s.ruleFeedback && (
                    <div className="rule-feedback" role="status">
                      <AlertIcon />
                      <span>{s.ruleFeedback}</span>
                    </div>
                  )}

                  {s.rules.length > 0 ? (
                    <ul className="rule-list" aria-label="已套用的變形規則">
                      {s.rules.map((r, i) => {
                        const on = r.enabled !== false;
                        return (
                          <li key={i} className={"rule-card" + (i === s.selected ? " is-selected" : "") + (!on ? " is-disabled" : "")}>
                            <button
                              type="button"
                              className="rule-toggle-btn"
                              aria-label={on ? `停用第 ${i + 1} 條規則` : `啟用第 ${i + 1} 條規則`}
                              title={on ? "停用此規則" : "啟用此規則"}
                              onClick={() => toggleRuleEnabled(i)}
                            >
                              {on ? <EyeIcon /> : <EyeOffIcon />}
                            </button>
                            <button
                              type="button"
                              className="rule-main-btn"
                              onClick={() => selectRule(i)}
                            >
                              {formatRule(r)}
                            </button>
                            <button
                              type="button"
                              className="rule-del-btn"
                              aria-label={`刪除第 ${i + 1} 條規則`}
                              title="刪除此規則"
                              onClick={() => removeRuleAt(i)}
                            >
                              <TrashIcon />
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  ) : (
                    <div className="empty-box compact">尚未新增規則，調整滑桿後按「新增規則」套用。</div>
                  )}
                </div>
              )}

              {/* STEP 4: EXPORT */}
              {step === "export" && (() => {
                const activeTris = s.sliceTriangles || s.info?.faceCount || 0;
                const pm = s.printMetrics;
                const overhangLevel =
                  !pm ? "ok"
                    : pm.meshOverhangPct > 20 || s.stepOverhangLayers > Math.max(2, s.slots.length * 0.15) ? "danger"
                      : pm.meshOverhangPct > 5 || s.stepOverhangLayers > 0 ? "warn"
                        : "ok";
                const bedLevel = !pm ? "ok" : pm.bedContactMm2 >= 25 ? "ok" : pm.bedContactMm2 > 0 ? "warn" : "danger";
                return (
                  <div className="step-pane">
                    <div className="format-list" role="radiogroup" aria-label="匯出檔案格式">
                      {FORMAT_OPTIONS.map(opt => (
                        <button
                          key={opt.id}
                          type="button"
                          role="radio"
                          aria-checked={s.exportFormat === opt.id}
                          className={"format-card" + (s.exportFormat === opt.id ? " is-on" : "")}
                          onClick={() => setExportFormat(opt.id)}
                        >
                          <span className="format-ico"><FileMeshIcon /></span>
                          <span className="format-copy">
                            <span className="format-name">{opt.label}</span>
                            <span className="format-desc">{opt.desc}</span>
                          </span>
                          {activeTris > 0 && (
                            <span className="format-size num">{estimateFormatSize(opt.id, activeTris)}</span>
                          )}
                        </button>
                      ))}
                    </div>

                    {s.params.engine === "solid3d" && (
                      <div className="merge-opt-wrap">
                        <label className="toggle-row compact">
                          <input
                            type="checkbox"
                            checked={s.exportOptimize === "merge_unchanged"}
                            onChange={e => setExportOptimize((e.target.checked ? "merge_unchanged" : "none") as ExportOptimizeMode)}
                          />
                          <span className="toggle-box" aria-hidden="true" />
                          <span>無損合併未變形區段（減少多餘切面）</span>
                        </label>
                      </div>
                    )}

                    {s.info ? (
                      <div className="print-check-card" aria-label="列印快速檢核">
                        <div className="print-check-head">
                          <span>列印快速檢核</span>
                          <span className="num muted-sm">
                            {s.info.faceCount.toLocaleString()} → {activeTris.toLocaleString()} 面
                          </span>
                        </div>
                        <ul className="print-check-list">
                          <li>
                            <span className="chk-lbl">網格水密</span>
                            <span className={"chk-val " + (s.info.isManifold ? "ok" : "warn")}>
                              {s.info.isManifold ? "水密流形" : `開放邊 ${s.info.openEdges} · 非流形 ${s.info.nonManifoldEdges}`}
                            </span>
                          </li>
                          {pm && (
                            <>
                              <li>
                                <span className="chk-lbl">懸垂風險 (&gt;45°)</span>
                                <span className={"chk-val num " + overhangLevel}>
                                  表面 {pm.meshOverhangPct}%
                                  {s.stepOverhangLayers > 0 ? ` · 階梯 ${s.stepOverhangDeg}°` : ""}
                                </span>
                              </li>
                              <li>
                                <span className="chk-lbl">底板接觸</span>
                                <span className={"chk-val num " + bedLevel}>
                                  {pm.bedContactMm2 > 0 ? `${pm.bedContactMm2.toFixed(0)} mm²` : "未貼底"}
                                </span>
                              </li>
                            </>
                          )}
                        </ul>
                        {s.params.engine === "solid3d" && s.exportOptimize === "merge_unchanged" && (
                          <div className="merge-note">已啟用無損合併，實際匯出面數會依未變形區段再縮減。</div>
                        )}
                      </div>
                    ) : (
                      <div className="empty-box">請先在「模型」步驟載入 3D 模型後再匯出。</div>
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
                  </div>
                );
              })()}
            </div>

            {/* Sticky Step Navigation Footer (Intertwin-style prev / next) */}
            <footer className="drawer-foot">
              <button
                type="button"
                className="btn-secondary icon-text"
                disabled={stepIdx === 0}
                onClick={() => setStep(STEPS[stepIdx - 1]!.id)}
              >
                <ArrowLeftIcon />
                <span>上一步</span>
              </button>
              {stepIdx < STEPS.length - 1 ? (
                <button
                  type="button"
                  className="btn-secondary icon-text"
                  onClick={() => setStep(STEPS[stepIdx + 1]!.id)}
                >
                  <span>下一步</span>
                  <ArrowRightIcon />
                </button>
              ) : (
                <button
                  type="button"
                  className="btn-secondary icon-text"
                  onClick={() => setStep("model")}
                >
                  <CubeIcon />
                  <span>回第一步</span>
                </button>
              )}
            </footer>
          </div>
        )}
      </div>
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
  const [step, setStep] = useState<StudioStep>("model");
  const [collapsed, setCollapsed] = useState(false);
  const [drag, setDrag] = useState(false);
  const [vpError, setVpError] = useState("");
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [reloadWarn, setReloadWarn] = useState(false);
  const [help, setHelp] = useState(false);

  useEffect(() => {
    document.body.classList.toggle("busy-cursor", s.busy);
  }, [s.busy]);

  // Show 3D deformation center trajectory & spiral pivot whenever user is in Deform step
  useEffect(() => {
    setShowTrajectory(step === "deform");
  }, [step]);

  // Lock mobile browser page pinch-zoom / gesture-zoom everywhere OUTSIDE the 3D showcase viewport
  useEffect(() => {
    const preventGesture = (e: Event) => {
      if (host.current && e.target instanceof Node && host.current.contains(e.target)) return;
      e.preventDefault();
    };
    const preventMultiTouchOutsideStage = (e: TouchEvent) => {
      if (e.touches.length <= 1) return;
      if (host.current && e.target instanceof Node && host.current.contains(e.target)) return;
      e.preventDefault();
    };
    document.addEventListener("gesturestart", preventGesture, { passive: false });
    document.addEventListener("gesturechange", preventGesture, { passive: false });
    document.addEventListener("touchmove", preventMultiTouchOutsideStage, { passive: false });
    return () => {
      document.removeEventListener("gesturestart", preventGesture);
      document.removeEventListener("gesturechange", preventGesture);
      document.removeEventListener("touchmove", preventMultiTouchOutsideStage);
    };
  }, []);

  useEffect(() => {
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (allowUnloadRef.current) return;
      e.preventDefault();
      e.returnValue = "";
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setReloadWarn(false);
        return;
      }
      const mod = e.metaKey || e.ctrlKey;
      // Undo / Redo shortcuts (skip when typing inside text inputs)
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (mod && !e.altKey && tag !== "INPUT" && tag !== "TEXTAREA" && tag !== "SELECT") {
        const k = e.key.toLowerCase();
        if (k === "z" && !e.shiftKey) {
          e.preventDefault();
          undo();
          return;
        }
        if ((k === "z" && e.shiftKey) || k === "y") {
          e.preventDefault();
          redo();
          return;
        }
      }
      const isReloadKey = e.key === "F5" || (mod && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "r");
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

  const colorsDefault =
    (["bg", "grid", "odd", "even"] as const).every(k => s.view[k] === DEFAULT_COLORS[k]) && s.view.finish === "plaster";

  return (
    <div className="studio-shell">
      <StudioDrawer
        step={step}
        setStep={setStep}
        collapsed={collapsed}
        setCollapsed={setCollapsed}
        onRequestReload={() => setReloadWarn(true)}
        onOpenHelp={() => setHelp(true)}
      />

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
          {/* Top-left persistent telemetry pill (always displays original -> deformed triangle count!) */}
          {s.info && (
            <div className="stage-telemetry" aria-live="polite">
              <span className={"tele-ico " + (s.info.isManifold ? "ok" : "warn")} aria-label={s.info.isManifold ? "水密流形" : "非封閉網格"}>
                {s.info.isManifold ? <CheckIcon /> : <AlertIcon />}
              </span>
              <span className="tele-name">{s.info.fileName}</span>
              <span className="tele-sep" aria-hidden="true" />
              <span className="tele-tris" title="原始三角形數量 → 形變／切片後三角形數量">
                <span className="tele-tag">原始</span>
                <span className="tele-num">{s.info.faceCount.toLocaleString()}</span>
                <span className="tele-arrow" aria-hidden="true">→</span>
                <span className="tele-tag">形變後</span>
                <span className="tele-num strong">{(s.sliceTriangles || s.info.faceCount).toLocaleString()} 面</span>
              </span>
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
              <button type="button" className="btn-ghost small" onClick={() => togglePick()}>取消</button>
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
                <span className="empty-kicker">DROP MODEL / 拖放匯入</span><h2>拖放 3D 模型到此處開始</h2>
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
                  {s.progress.total > 1 && <span className="num">{s.progress.done} / {s.progress.total}</span>}
                </div>
                <div className="progress-track">
                  <div
                    className="progress-fill"
                    style={{ width: `${Math.min(100, Math.round((s.progress.done / Math.max(1, s.progress.total)) * 100))}%` }}
                  />
                </div>
                <button type="button" className="btn-ghost small" onClick={() => cancelJob()}>取消運算</button>
              </div>
            </div>
          )}

          {/* Bottom floating Studio Dock (Finish + Edges + Palette + Quick Export CTA) */}
          <div className="studio-dock-wrap">
            {paletteOpen && (
              <div className="palette-popover" role="dialog" aria-label="展示色彩設定">
                <div className="popover-head">
                  <span>展示配色</span>
                  <button type="button" className="btn-ghost small" disabled={colorsDefault} onClick={resetColors}>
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

            <div className="studio-dock" role="toolbar" aria-label="模型展示與快捷匯出">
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

              <span className="dock-divider" aria-hidden="true" />

              <button
                type="button"
                className={"dock-export-btn icon-text" + (s.busy ? " is-busy" : "")}
                disabled={s.busy || s.picking || !s.slots.length}
                onClick={() => exportStl()}
                title={`以目前格式（${s.exportFormat.toUpperCase()}）立即匯出`}
              >
                <DownloadIcon />
                <span>{s.busy ? "處理中…" : `匯出 ${s.exportFormat.toUpperCase()}`}</span>
              </button>
            </div>
          </div>

          {DEBUG && <DebugHud />}
          {vpError && <div className="busy-overlay"><div className="busy-card">3D 視窗初始化失敗：{vpError}</div></div>}
        </div>
        <SizeStatusBar />
      </main>

      {help && <HelpDialog onClose={() => setHelp(false)} />}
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
