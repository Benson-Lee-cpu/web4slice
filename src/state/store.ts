import { create } from "zustand";
import { computeLayerTransforms, evaluateContinuousTransform, formatRule, type Rule } from "../core/transforms";
import { computeDims, type Dims } from "../core/dims";
import { cmToMm } from "../core/units";
import { demoBox, demoCylinderHemisphere, demoFrustum, demoSphere } from "../core/demos";
import { GeometryClient } from "../workers/pool";
import { layerMatrix } from "../io/stlWriter";
import type { ExportFormat, ExportOptimizeMode, LayerSlot, MeshInfo, PrintMetrics, SliceParams } from "../workers/protocol";
import type { MaterialFinish, Viewport } from "../render/viewport";
import { detectCaps, evaluateEnv, type EnvIssue } from "../core/env";
import { needsUnitHint } from "../core/units";

export interface Form { start: number; end: number; fbCm: number; lrCm: number; cxCm: number; cyCm: number; dth: number; keepOri: boolean; meshDth: number; }
export interface ViewSettings { bg: string; grid: string; odd: string; even: string; showEdges: boolean; finish: MaterialFinish; }
export interface ErrorInfo { title: string; message: string; stack?: string; }
export const DEFAULT_FORM: Form = { start: 1, end: 10, fbCm: 0, lrCm: 0, cxCm: 0, cyCm: 0, dth: 0, keepOri: true, meshDth: 0 };
export const MAX_LAYERS = 5000;
export const DEFAULT_COLORS = { bg: "#EFECE6", grid: "#C2B8AA", odd: "#DFD7CC", even: "#B4A99D" } as const;

const FORMAT_STORAGE_KEY = "web4slice.exportFormat";
function loadSavedFormat(): ExportFormat {
  try {
    const v = localStorage.getItem(FORMAT_STORAGE_KEY);
    if (v === "stl" || v === "3mf" || v === "obj") return v;
  } catch { /* ignore */ }
  return "stl";
}

interface RuleSnapshot {
  rules: Rule[];
  selected: number;
  form: Form;
  carry: boolean;
}
const MAX_HISTORY = 30;
let historyPast: RuleSnapshot[] = [];
let historyFuture: RuleSnapshot[] = [];
let feedbackTimer = 0;

interface State {
  info: MeshInfo | null;
  params: SliceParams;
  exportFormat: ExportFormat;
  exportOptimize: ExportOptimizeMode;
  rules: Rule[];
  carry: boolean;
  form: Form;
  selected: number;
  ruleFeedback: string | null;
  canUndo: boolean;
  canRedo: boolean;
  showTrajectory: boolean;
  slots: LayerSlot[];
  sliceH: number;
  totalH: number;
  sliceTriangles: number;
  sliceMs: number | null;
  dims: Dims | null;
  printMetrics: PrintMetrics | null;
  stepOverhangDeg: number;
  stepOverhangLayers: number;
  modelScale: number;
  baseSizeMm: [number, number, number] | null;
  view: ViewSettings;
  busy: boolean;
  progress: { done: number; total: number; stage: string } | null;
  modelSummary: string;
  status: string;
  notice: string | null;
  error: ErrorInfo | null;
  backend: string;
  envIssues: EnvIssue[];
  unitHint: boolean;
  simplify: { faces: number; fileName: string; reopened?: boolean } | null;
  picking: boolean;
  exportConfirm: number[] | null;
}
export const useStore = create<State>(() => ({
  info: null,
  params: { engine: "solid3d", layerCount: 10, overlapMm: 0, contourSimplifyMm: 0.0001 },
  exportFormat: loadSavedFormat(),
  exportOptimize: "merge_unchanged",
  rules: [],
  carry: true,
  form: { ...DEFAULT_FORM },
  selected: -1,
  ruleFeedback: null,
  canUndo: false,
  canRedo: false,
  showTrajectory: false,
  slots: [],
  sliceH: 0,
  totalH: 0,
  sliceTriangles: 0,
  sliceMs: null,
  dims: null,
  printMetrics: null,
  stepOverhangDeg: 0,
  stepOverhangLayers: 0,
  modelScale: 1,
  baseSizeMm: null,
  view: { ...DEFAULT_COLORS, showEdges: false, finish: "plaster" },
  busy: false,
  progress: null,
  modelSummary: "",
  status: "請匯入 3D 模型或選擇內建示範模型",
  notice: null,
  error: null,
  backend: "",
  envIssues: [],
  unitHint: false,
  simplify: null,
  picking: false,
  exportConfirm: null,
}));
const set = useStore.setState, get = useStore.getState;

let viewport: Viewport | null = null;
export const getViewport = () => viewport;
const client = new GeometryClient();
export function attachViewport(v: Viewport) {
  viewport = v; const s = get(); set({ backend: v.backend });
  if (v.fallbackReason) set({ envIssues: [...get().envIssues, { level: "warn", title: "WebGPU 初始化失敗，已改用 WebGL2", detail: "功能不受影響，僅渲染效能可能略低。可嘗試更新瀏覽器或確認已開啟硬體加速。" }] });
  v.setBackground(s.view.bg); v.setColors(s.view.odd, s.view.even); v.setEdges(s.view.showEdges); v.setGridColor(s.view.grid); v.setMaterialFinish(s.view.finish);
  scheduleRecompute();
}

export function initEnv() { set({ envIssues: evaluateEnv(detectCaps()) }); }
export const dismissEnv = () => set({ envIssues: [] });

// ---------- rules + undo/redo ----------
export const formToRule = (f: Form, enabled = true): Rule => ({
  start: f.start, end: f.end, dxMm: cmToMm(f.lrCm), dyMm: cmToMm(f.fbCm), spiralCxMm: cmToMm(f.cxCm), spiralCyMm: cmToMm(f.cyCm),
  spiralDthDeg: f.dth, keepOrientation: f.keepOri, selfDthDeg: f.meshDth, enabled,
});
const ruleToForm = (r: Rule): Form => ({
  start: r.start, end: r.end, lrCm: r.dxMm / 10, fbCm: r.dyMm / 10, cxCm: r.spiralCxMm / 10, cyCm: r.spiralCyMm / 10, dth: r.spiralDthDeg, keepOri: r.keepOrientation, meshDth: r.selfDthDeg,
});
export { formatRule };

const rulesEqual = (a: Rule, b: Rule) =>
  a.start === b.start &&
  a.end === b.end &&
  Math.abs(a.dxMm - b.dxMm) < 1e-6 &&
  Math.abs(a.dyMm - b.dyMm) < 1e-6 &&
  Math.abs(a.spiralCxMm - b.spiralCxMm) < 1e-6 &&
  Math.abs(a.spiralCyMm - b.spiralCyMm) < 1e-6 &&
  Math.abs(a.spiralDthDeg - b.spiralDthDeg) < 1e-6 &&
  a.keepOrientation === b.keepOrientation &&
  Math.abs(a.selfDthDeg - b.selfDthDeg) < 1e-6;

function showRuleFeedback(msg: string | null) {
  if (feedbackTimer) { clearTimeout(feedbackTimer); feedbackTimer = 0; }
  set({ ruleFeedback: msg });
  if (msg) feedbackTimer = window.setTimeout(() => { feedbackTimer = 0; set({ ruleFeedback: null }); }, 3600);
}

function takeSnapshot(): RuleSnapshot {
  const s = get();
  return {
    rules: s.rules.map(r => ({ ...r })),
    selected: s.selected,
    form: { ...s.form },
    carry: s.carry,
  };
}

let lastFormPushAt = 0;
function pushHistory(coalesceMs = 0) {
  const now = performance.now();
  if (coalesceMs > 0 && now - lastFormPushAt < coalesceMs && historyPast.length > 0) return;
  lastFormPushAt = now;
  historyPast.push(takeSnapshot());
  if (historyPast.length > MAX_HISTORY) historyPast.shift();
  historyFuture = [];
  set({ canUndo: historyPast.length > 0, canRedo: false });
}

function clearHistory() {
  historyPast = [];
  historyFuture = [];
  set({ canUndo: false, canRedo: false, ruleFeedback: null });
}

function triggerRuleRefresh() {
  if (get().params.engine === "warp") scheduleWarpUpdate();
  else scheduleRecompute();
}

export function undo() {
  const prev = historyPast.pop();
  if (!prev) return;
  historyFuture.push(takeSnapshot());
  set({
    rules: prev.rules,
    selected: prev.selected,
    form: prev.form,
    carry: prev.carry,
    canUndo: historyPast.length > 0,
    canRedo: historyFuture.length > 0,
    ruleFeedback: null,
  });
  triggerRuleRefresh();
}

export function redo() {
  const next = historyFuture.pop();
  if (!next) return;
  historyPast.push(takeSnapshot());
  set({
    rules: next.rules,
    selected: next.selected,
    form: next.form,
    carry: next.carry,
    canUndo: historyPast.length > 0,
    canRedo: historyFuture.length > 0,
    ruleFeedback: null,
  });
  triggerRuleRefresh();
}

// Debounced live re-warp when rules change in continuous "warp" mode
let warpTimer = 0;
let warpPending = false;
function scheduleWarpUpdate() {
  if (get().params.engine !== "warp" || !get().info) return;
  if (warpTimer) clearTimeout(warpTimer);
  warpTimer = window.setTimeout(() => {
    warpTimer = 0;
    if (get().busy) { warpPending = true; return; }
    void runSlice(false);
  }, 50);
}

export function setForm(patch: Partial<Form>) {
  pushHistory(500);
  const form = { ...get().form, ...patch }, { selected, rules } = get();
  if (selected >= 0 && selected < rules.length) {
    const r = rules.slice();
    r[selected] = formToRule(form, rules[selected]!.enabled !== false);
    set({ form, rules: r, ruleFeedback: null });
    triggerRuleRefresh();
  } else {
    set({ form, ruleFeedback: null });
    scheduleRecompute();
  }
}

export function addRule() {
  const { form, rules } = get();
  const hasShift = Math.abs(form.fbCm) > 1e-6 || Math.abs(form.lrCm) > 1e-6;
  const hasSpiralOrbit = Math.abs(form.dth) > 1e-6 && (Math.abs(form.cxCm) > 1e-6 || Math.abs(form.cyCm) > 1e-6 || !form.keepOri);
  const hasSelfSpin = Math.abs(form.meshDth) > 1e-6;
  if (!hasShift && !hasSpiralOrbit && !hasSelfSpin) {
    if (Math.abs(form.dth) > 1e-6 && form.cxCm === 0 && form.cyCm === 0 && form.keepOri) {
      showRuleFeedback("旋轉中心為 (0, 0) 且勾選僅平移時不會產生偏移，請調整中心 X / Y。");
    } else {
      showRuleFeedback("請先拖曳滑桿調整至少一項平移或旋轉數值。");
    }
    return;
  }
  const cand = formToRule(form, true);
  const dupIdx = rules.findIndex(r => rulesEqual(r, cand));
  if (dupIdx >= 0) {
    set({ selected: dupIdx });
    showRuleFeedback(`此設定與第 ${dupIdx + 1} 條規則完全相同，已為你選取該條規則。`);
    return;
  }
  pushHistory(0);
  const next = [...rules, cand];
  set({ rules: next, selected: next.length - 1, ruleFeedback: null });
  triggerRuleRefresh();
}

export function removeRuleAt(index: number) {
  const { rules, selected } = get();
  if (index < 0 || index >= rules.length) return;
  pushHistory(0);
  const next = rules.filter((_, i) => i !== index);
  const nextSel = next.length === 0 ? -1 : index === selected ? Math.min(index, next.length - 1) : selected > index ? selected - 1 : selected;
  const nextForm = nextSel >= 0 ? ruleToForm(next[nextSel]!) : get().form;
  set({ rules: next, selected: nextSel, form: nextForm, ruleFeedback: null });
  triggerRuleRefresh();
}

export function removeRule() {
  const { selected } = get();
  if (selected >= 0) removeRuleAt(selected);
}

export function toggleRuleEnabled(index: number) {
  const { rules } = get();
  const r = rules[index];
  if (!r) return;
  pushHistory(0);
  const next = rules.slice();
  next[index] = { ...r, enabled: r.enabled === false };
  set({ rules: next, ruleFeedback: null });
  triggerRuleRefresh();
}

export function selectRule(i: number) { const r = get().rules[i]; if (r) set({ selected: i, form: ruleToForm(r), ruleFeedback: null }); }
export function setCarry(carry: boolean) {
  pushHistory(0);
  set({ carry });
  triggerRuleRefresh();
}
export function setShowTrajectory(showTrajectory: boolean) {
  set({ showTrajectory });
  scheduleRecompute();
}
export function setExportOptimize(mode: ExportOptimizeMode) {
  set({ exportOptimize: mode });
}
export function setExportFormat(exportFormat: ExportFormat) {
  try { localStorage.setItem(FORMAT_STORAGE_KEY, exportFormat); } catch { /* ignore */ }
  set({ exportFormat });
}

const followSliceCount = (prev: number, n: number) => {
  const { form, selected, rules } = get();
  const fit = <T extends { start: number; end: number }>(r: T): T => {
    const end = r.end >= prev || r.end > n ? n : r.end, start = Math.min(r.start, end);
    return end === r.end && start === r.start ? r : { ...r, start, end };
  };
  const next = rules.map(fit), changed = next.some((r, i) => r !== rules[i]);
  const sel = next[selected], f = sel ? ruleToForm(sel) : { ...form, start: Math.min(form.start, n), end: n };
  set({ form: f, ...(changed ? { rules: next } : {}) });
  if (changed) {
    if (get().params.engine === "warp") scheduleWarpUpdate();
    else scheduleRecompute();
  }
};
export function setParams(p: Partial<SliceParams>) {
  const prevEngine = get().params.engine;
  const prev = get().params.layerCount;
  const prevSimp = get().params.contourSimplifyMm;
  set({ params: { ...get().params, ...p } });
  if (p.layerCount !== undefined && p.layerCount !== prev) followSliceCount(prev, p.layerCount);
  const engineChanged = p.engine !== undefined && p.engine !== prevEngine;
  const simpChanged = p.contourSimplifyMm !== undefined && p.contourSimplifyMm !== prevSimp;
  if ((engineChanged || simpChanged) && get().info && !get().busy && !get().picking) {
    void runSlice(engineChanged);
  }
}
export const multiplySliceCount = (k: number) => setParams({ layerCount: Math.min(MAX_LAYERS, get().params.layerCount * k) });

// ---------- transforms + dims (rAF-throttled) ----------
let raf = 0;
export function scheduleRecompute() { if (!raf) raf = requestAnimationFrame(() => { raf = 0; recompute(); }); }
export function currentTransforms() {
  const { rules, carry, slots, params } = get();
  if (params.engine === "warp") {
    return { offsets: new Float64Array(slots.length * 2), anglesDeg: new Float64Array(slots.length) };
  }
  return computeLayerTransforms(rules, carry, slots.length);
}
function recompute() {
  const { slots, rules, carry, form, totalH, sliceH, params, showTrajectory } = get();
  if (!slots.length) {
    viewport?.setAxes(null);
    viewport?.setTrajectory(null, null, 0);
    set({ dims: null, stepOverhangDeg: 0, stepOverhangLayers: 0 });
    return;
  }
  const { offsets, anglesDeg } = currentTransforms();
  viewport?.setTransforms(offsets, anglesDeg);
  const dims = computeDims(slots.map(s => ({ ok: s.status === "ok", zMin: s.zMin, zMax: s.zMax, hullXY: s.hullXY })), offsets, anglesDeg);
  viewport?.setAxes(dims);

  // Layer-to-layer XY step overhang check (for sliced engines)
  let maxStepDeg = 0;
  let over45Count = 0;
  if (params.engine !== "warp" && slots.length > 1 && sliceH > 1e-6) {
    for (let i = 1; i < slots.length; i++) {
      const dx = offsets[i * 2]! - offsets[(i - 1) * 2]!;
      const dy = offsets[i * 2 + 1]! - offsets[(i - 1) * 2 + 1]!;
      const stepMm = Math.hypot(dx, dy);
      if (stepMm > 1e-5) {
        const deg = (Math.atan2(stepMm, sliceH) * 180) / Math.PI;
        if (deg > maxStepDeg) maxStepDeg = deg;
        if (deg > 45) over45Count++;
      }
    }
  }
  set({ dims, stepOverhangDeg: Math.round(maxStepDeg * 10) / 10, stepOverhangLayers: over45Count });

  // 3D Center Trajectory + Spiral Pivot Axis visualization (shown in Deform step or when active rules exist)
  const activeRules = rules.filter(r => r.enabled !== false);
  const previewRules = activeRules.length > 0 ? activeRules : (showTrajectory ? [formToRule(form, true)] : []);
  const shouldShowPath = (showTrajectory || activeRules.length > 0) && totalH > 0;
  if (shouldShowPath && previewRules.length > 0) {
    const samples = Math.min(120, Math.max(24, params.layerCount));
    const pts = new Float32Array((samples + 1) * 3);
    let hasDisplacement = false;
    for (let i = 0; i <= samples; i++) {
      const z = (totalH * i) / samples;
      const tr = evaluateContinuousTransform(z, totalH, previewRules, carry, params.layerCount);
      pts[i * 3] = tr.ox;
      pts[i * 3 + 1] = tr.oy;
      pts[i * 3 + 2] = z;
      if (Math.abs(tr.ox) > 0.05 || Math.abs(tr.oy) > 0.05) hasDisplacement = true;
    }
    const pivot: [number, number] | null =
      showTrajectory && (Math.abs(form.cxCm) > 1e-4 || Math.abs(form.cyCm) > 1e-4)
        ? [cmToMm(form.cxCm), cmToMm(form.cyCm)]
        : null;
    viewport?.setTrajectory(hasDisplacement ? pts : null, pivot, totalH);
  } else {
    viewport?.setTrajectory(null, null, 0);
  }
}

// ---------- view settings ----------
export function setView(p: Partial<ViewSettings>) {
  const view = { ...get().view, ...p }; set({ view });
  if (p.bg !== undefined) viewport?.setBackground(view.bg);
  if (p.grid !== undefined) viewport?.setGridColor(view.grid);
  if (p.odd !== undefined || p.even !== undefined) viewport?.setColors(view.odd, view.even);
  if (p.showEdges !== undefined) viewport?.setEdges(view.showEdges);
  if (p.finish !== undefined) viewport?.setMaterialFinish(view.finish);
}
export const resetColors = () => setView({ ...DEFAULT_COLORS, finish: "plaster" });
export const resetView = () => viewport?.resetView();
export const rotateView = (dir: 1 | -1) => viewport?.rotateView(dir);
export const dismissError = () => set({ error: null });
export const dismissNotice = () => set({ notice: null });

// ---------- load / slice / export ----------
const bestLayers = (slots: LayerSlot[]) => slots.filter(x => x.quality === "bestEffort" && x.status === "ok").map(x => x.index + 1);
const layerList = (a: number[]) => (a.length > 20 ? a.slice(0, 20).join(", ") + ` … 共 ${a.length} 層` : a.join(", "));
const fmt1 = (a: number[]) => a.map(v => v.toFixed(1)).join(" x ");
const sizeOf = (i: MeshInfo) => i.bbox.max.map((v, k) => v - i.bbox.min[k]!);
function describe(i: MeshInfo) {
  const manifold = i.isManifold ? "水密流形" : `非封閉網格（開放邊 ${i.openEdges}、非流形邊 ${i.nonManifoldEdges}）`;
  return `${i.fileName} · 原始 ${i.faceCount.toLocaleString()} 面 · ${manifold}`;
}
const fail = (title: string, e: unknown) => { const er = e as Error; set({ busy: false, progress: null, error: { title, message: er?.message ?? String(e), stack: er?.stack } }); };

let simplifyBase: { positions: Float32Array; indices: Uint32Array } | null = null;
const applyLoaded = (
  info: MeshInfo,
  extra = "",
  opts: { resetScale?: boolean; resetDeform?: boolean } = { resetScale: true, resetDeform: false }
) => {
  const { resetScale = true, resetDeform = false } = opts;
  const summary = describe(info) + extra;
  const sz = sizeOf(info);
  const basePatch = resetScale
    ? { modelScale: 1, baseSizeMm: [sz[0]!, sz[1]!, sz[2]!] as [number, number, number] }
    : {};
  const deformPatch = resetDeform
    ? {
        rules: [] as Rule[],
        selected: -1,
        carry: true,
        picking: false,
        form: { ...DEFAULT_FORM, start: 1, end: get().params.layerCount },
      }
    : {};
  if (resetDeform) clearHistory();
  set({
    info,
    modelSummary: summary,
    status: summary,
    slots: [],
    sliceTriangles: 0,
    sliceMs: null,
    dims: null,
    printMetrics: null,
    stepOverhangDeg: 0,
    stepOverhangLayers: 0,
    unitHint: resetScale ? needsUnitHint(info.bbox.min, info.bbox.max) : false,
    ...basePatch,
    ...deformPatch,
  });
  viewport?.setLayers([]); viewport?.setAxes(null); viewport?.setTrajectory(null, null, 0);
};
async function afterLoad(r: Awaited<ReturnType<GeometryClient["load"]>>, promptSimplify = false) {
  if (r.type === "ERROR") { fail("讀取失敗", Object.assign(new Error(r.message), { stack: r.stack })); return; }
  if (r.type !== "LOADED") return;
  // Every new model load resets all deformation rules & sliders to clean 0 defaults
  applyLoaded(r.info, "", { resetScale: true, resetDeform: true });
  if ((promptSimplify && r.info.faceCount >= 12) || r.info.faceCount > 10000) {
    simplifyBase = { positions: r.positions, indices: r.indices };
    set({ simplify: { faces: r.info.faceCount, fileName: r.info.fileName } });
    return;
  }
  await runSlice();
}

// ---------- simplify dialog ----------
export const getSimplifyBase = () => simplifyBase;
export function reopenSimplify() {
  const s = get();
  if (!s.info || s.busy || s.picking) return;
  const copy = client.getCopy();
  if (!copy) return;
  simplifyBase = { positions: copy.positions, indices: copy.indices };
  set({ simplify: { faces: s.info.faceCount, fileName: s.info.fileName, reopened: true } });
}
export async function previewSimplify(ratio: number) {
  const r = await client.simplifyPreview(ratio);
  if (r.type !== "PREVIEW") throw new Error(r.type === "ERROR" ? r.message : "預覽失敗");
  return r;
}
export function cancelSimplify() {
  const wasReopened = get().simplify?.reopened === true;
  simplifyBase = null;
  if (wasReopened) {
    set({ simplify: null });
    return;
  }
  set({
    simplify: null,
    info: null,
    modelSummary: "",
    status: "請匯入 3D 模型或選擇內建示範模型",
    slots: [],
    sliceTriangles: 0,
    dims: null,
    modelScale: 1,
    baseSizeMm: null,
    unitHint: false,
  });
  viewport?.setLayers([]); viewport?.setAxes(null); viewport?.setTrajectory(null, null, 0);
}
export async function finishSimplify(ratio: number) {
  set({ simplify: null }); simplifyBase = null;
  if (ratio > 0) {
    set({ busy: true, progress: { done: 0, total: 1, stage: "模型減面" } });
    try {
      const r = await client.simplifyApply(ratio);
      set({ busy: false, progress: null });
      if (r.type === "ERROR") set({ notice: `簡化失敗，保持原解析度載入。\n${r.message}` });
      else if (r.type === "LOADED") applyLoaded(r.info, `（已減面 ${Math.round(ratio * 100)}%）`, { resetScale: true, resetDeform: false });
    } catch (e) { set({ busy: false, progress: null, notice: `簡化失敗，保持原解析度載入。\n${(e as Error).message}` }); }
  }
  await runSlice();
}

// ---------- live model size bar (non-destructive exact scaling) ----------
export function previewModelScale(scale: number) {
  const curScale = get().modelScale;
  if (!get().info || curScale <= 0) return;
  viewport?.setPreviewScale(scale / curScale);
}

export async function commitModelScale(scale: number) {
  const s = get();
  if (!s.info || s.busy || s.picking) return;
  const clamped = Math.max(0.05, Math.min(10, Math.round(scale * 1000) / 1000));
  if (Math.abs(clamped - s.modelScale) < 1e-4) {
    viewport?.setPreviewScale(1);
    return;
  }
  set({ busy: true, progress: { done: 0, total: 1, stage: "調整模型尺寸" } });
  try {
    const r = await client.setScale(clamped);
    set({ busy: false, progress: null });
    if (r.type === "LOADED") {
      set({ modelScale: clamped });
      applyLoaded(r.info, "", { resetScale: false, resetDeform: false });
      await runSlice(false);
    } else if (r.type === "ERROR") {
      viewport?.setPreviewScale(1);
      fail("調整尺寸失敗", new Error(r.message));
    }
  } catch (e) {
    viewport?.setPreviewScale(1);
    fail("調整尺寸失敗", e);
  }
}

// ---------- unit hint ----------
export const dismissUnitHint = () => set({ unitHint: false });
export async function applyUnitScale(k: number) {
  set({ unitHint: false, busy: true, progress: { done: 0, total: 1, stage: "縮放模型" } });
  try {
    const r = await client.rescale(k); set({ busy: false, progress: null });
    if (r.type === "LOADED") { applyLoaded(r.info, `（已套用 ×${k} 縮放）`, { resetScale: true, resetDeform: false }); await runSlice(); } else if (r.type === "ERROR") fail("縮放失敗", new Error(r.message));
  } catch (e) { fail("縮放失敗", e); }
}

// ---------- place on face ----------
export async function togglePick() {
  const s = get(); if (!s.info) { set({ notice: "請先匯入模型或選擇示範模型。" }); return; }
  if (s.busy) return;
  if (!s.picking) {
    const copy = client.getCopy(); if (!copy) return;
    set({ picking: true, status: "貼地對齊模式：請在 3D 畫面中點選要朝下的平面" });
    await viewport?.setPickMesh(copy, n => { void doPick(n); });
  } else {
    set({ picking: false, status: s.modelSummary || describe(s.info) }); await viewport?.setPickMesh(null);
  }
}
async function doPick(normal: [number, number, number]) {
  if (!get().picking || get().busy) return;
  set({ busy: true, progress: { done: 0, total: 1, stage: "旋轉對齊底面" } });
  try {
    const r = await client.orient(normal); set({ busy: false, progress: null, picking: false }); await viewport?.setPickMesh(null);
    if (r.type !== "LOADED") { if (r.type === "ERROR") fail("貼地失敗", new Error(r.message)); return; }
    applyLoaded(r.info, "", { resetScale: true, resetDeform: false }); set({ status: `底面已對齊 · 尺寸 ${fmt1(sizeOf(r.info))} mm` });
    await runSlice();
  } catch (e) { set({ picking: false }); await viewport?.setPickMesh(null); fail("貼地失敗", e); }
}

const MAX_FILE_BYTES = 1024 * 1024 * 1024;
export async function loadFile(file: File) {
  if (get().busy) return;
  set({ busy: true, progress: { done: 0, total: 1, stage: "讀取檔案" } });
  try {
    if (file.size > MAX_FILE_BYTES) throw new Error("檔案過大（上限 1 GB）");
    const ext = file.name.split(".").pop()?.toLowerCase() ?? "stl", buffer = await file.arrayBuffer();
    // Defer Manifold construction until after user chooses reduction % in SimplifyDialog
    const r = await client.load({ kind: "file", buffer, ext, fileName: file.name }, true); set({ busy: false, progress: null }); await afterLoad(r, true);
  } catch (e) { fail("讀取失敗", e); }
}
export async function loadDemo(kind: "cyl" | "box" | "fru") {
  if (get().busy) return;
  const d = kind === "cyl" ? demoCylinderHemisphere() : kind === "box" ? demoBox() : demoFrustum();
  set({ busy: true, progress: { done: 0, total: 1, stage: "建立示範模型" } });
  try { const r = await client.load({ kind: "mesh", positions: d.positions, indices: d.indices, fileName: d.name }); set({ busy: false, progress: null }); await afterLoad(r); }
  catch (e) { fail("載入失敗", e); }
}

export async function runSlice(resetCamera = true) {
  const s = get(); if (!s.info) { set({ notice: "請先匯入模型或選擇示範模型。" }); return; }
  if (s.busy) return;
  const params = { ...s.params }, N = params.layerCount;
  const isWarp = params.engine === "warp";
  set({
    busy: true,
    progress: { done: 0, total: isWarp ? 1 : N, stage: isWarp ? "計算連續形變" : "計算切片幾何" },
    status: isWarp ? "計算連續平滑形變中…" : `正在切片（共 ${N} 層）…`,
  });
  try {
    const r = await client.slice(
      params,
      p => set({ progress: { done: p.done, total: p.total, stage: p.stage }, status: `${p.stage}（${p.done}/${p.total}）` }),
      s.rules,
      s.carry
    );
    if (r.type === "ERROR") {
      set({ busy: false, progress: null, status: s.modelSummary || describe(s.info) });
      if (r.degradable) set({ notice: r.message }); else fail("切片失敗", Object.assign(new Error(r.message), { stack: r.stack }));
      return;
    }
    if (r.type !== "LAYERS") return;
    const tris = r.rawTriangles ?? 0;
    const ok = r.slots.filter(x => x.status === "ok").length;
    const best = r.slots.filter(x => x.quality === "bestEffort" && x.status === "ok").length;
    const failed = r.slots.filter(x => x.status === "failed").length;
    viewport?.setLayers(r.layers, r.slots.map(x => x.quality === "bestEffort" && x.status === "ok"));

    const msNote = r.sliceMs !== undefined ? ` · ${r.sliceMs} ms` : "";
    let statusText: string;
    if (isWarp) {
      const ratio = s.info.faceCount > 0 ? (tris / s.info.faceCount).toFixed(2) : "1.00";
      statusText = `連續平滑形變完成 · ${tris.toLocaleString()} 面（原始 ${ratio}×）${msNote}`;
    } else {
      statusText = `已完成 ${ok}/${N} 層${failed ? `（失敗 ${failed} 層）` : ""}${best ? `（盡力路徑 ${best} 層）` : ""} · 層高 ${r.sliceH.toFixed(2)} mm · ${tris.toLocaleString()} 面${msNote}`;
    }

    set({
      slots: r.slots,
      sliceH: r.sliceH,
      totalH: r.totalH,
      sliceTriangles: tris,
      sliceMs: r.sliceMs ?? null,
      printMetrics: r.printMetrics ?? get().printMetrics,
      busy: false,
      progress: null,
      status: statusText,
    });
    followSliceCount(N, N);
    recompute();
    if (resetCamera) viewport?.resetView();
    if (warpPending) {
      warpPending = false;
      scheduleWarpUpdate();
    }
  } catch (e) {
    if ((e as Error).name === "Cancelled") return;
    fail("切片失敗", e);
  }
}

export async function cancelJob() {
  if (!get().busy) return;
  set({ status: "已取消，還原模型中…" });
  try { await client.cancel(); } catch (e) { fail("取消失敗", e); return; }
  const i = get().info; set({ busy: false, progress: null, status: i ? describe(i) + "\n（運算已取消，請重新執行）" : "已取消" });
}

export async function exportStl() {
  const { slots, busy, picking, params } = get(); if (!slots.length || busy || picking) return;
  const best = params.engine === "warp" ? [] : bestLayers(slots);
  if (best.length) { set({ exportConfirm: best }); return; }
  await doExport();
}
export const cancelExportConfirm = () => set({ exportConfirm: null });
export async function confirmExport() { set({ exportConfirm: null }); await doExport(); }
export { layerList };

function buildExportFileName(origName: string, engine: SliceParams["engine"], format: ExportFormat): string {
  const base = origName.replace(/\.[^.]+$/, "").replace(/[^\w\u4e00-\u9fff-]+/g, "_").replace(/^_+|_+$/g, "") || "model";
  const tag = engine === "warp" ? "warp" : engine === "solid3d" ? "solid3d" : "25d";
  return `${base}_${tag}.${format}`;
}

const FORMAT_MIME: Record<ExportFormat, string> = {
  stl: "model/stl",
  "3mf": "model/3mf",
  obj: "text/plain;charset=utf-8",
};

async function doExport() {
  const { slots, params, rules, carry, exportOptimize, exportFormat, info } = get();
  const isWarp = params.engine === "warp";
  const optMode: ExportOptimizeMode = isWarp ? "none" : exportOptimize;
  const fmtUpper = exportFormat.toUpperCase();
  set({ busy: true, progress: { done: 0, total: 1, stage: `匯出 ${fmtUpper}` } });
  try {
    const { offsets, anglesDeg } = currentTransforms(), N = slots.length, M = new Float64Array(N * 16), inc = new Uint8Array(N);
    const dims = computeDims(slots.map(s => ({ ok: s.status === "ok", zMin: s.zMin, zMax: s.zMax, hullXY: s.hullXY })), offsets, anglesDeg);
    slots.forEach((s, i) => { layerMatrix(M, i * 16, anglesDeg[i]!, offsets[i * 2]!, offsets[i * 2 + 1]!); inc[i] = s.status === "ok" ? 1 : 0; });

    const r = await client.export(M, inc, {
      format: exportFormat,
      fileName: info?.fileName ?? "model",
      optimize: optMode,
      params,
      rules,
      carry,
      offsets,
      anglesDeg,
      onProgress: p => set({ progress: p }),
    });
    if (r.type === "ERROR") throw Object.assign(new Error(r.message), { stack: r.stack });
    if (r.type !== "EXPORTED") return;

    const name = buildExportFileName(info?.fileName ?? "model", params.engine, exportFormat);
    const url = URL.createObjectURL(new Blob([r.buffer], { type: FORMAT_MIME[exportFormat] }));
    const a = document.createElement("a"); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 10000);

    const rawTris = r.rawTriangles ?? r.triangles;
    const savedPct = rawTris > r.triangles ? Math.round(((rawTris - r.triangles) / rawTris) * 100) : 0;
    const optNote =
      isWarp
        ? "連續平滑單一水密流形，零內部切面"
        : savedPct > 0
          ? `無損合併為 ${r.mergedRuns} 段，較 ${rawTris.toLocaleString()} 面減少 ${savedPct}%`
          : params.engine === "contour25d"
            ? "去共線冗餘 2.5D 輪廓擠出"
            : "精確水密真 3D 切塊";

    set({
      busy: false,
      progress: null,
      notice: `已匯出 ${name}\n格式：${fmtUpper} · ${r.triangles.toLocaleString()} 個三角形（${optNote}）${dims ? `\n成品尺寸：${fmt1(dims.size)} mm` : ""}`,
    });
  } catch (e) { fail("匯出失敗", e); }
}
export { fmt1, sizeOf };

// ---------- ?debug=1: benchmark hook (console) ----------
if (typeof window !== "undefined" && new URLSearchParams(location.search).has("debug")) {
  const loadMesh = async (name: string, positions: Float32Array, indices: Uint32Array) => { const r = await client.load({ kind: "mesh", positions, indices, fileName: name }); if (r.type === "LOADED") applyLoaded(r.info); return r; };
  (window as unknown as Record<string, unknown>).__slicer = {
    getState: () => useStore.getState(),
    bench: async (o: { model?: "cyl" | "box" | "fru" | "sphere"; ns?: number[]; workers?: number[]; engine?: SliceParams["engine"]; sphere?: [number, number] }) => {
      const d = o.model === "box" ? demoBox() : o.model === "fru" ? demoFrustum() : o.model === "sphere" ? demoSphere(40, o.sphere?.[0] ?? 128, o.sphere?.[1] ?? 96) : demoCylinderHemisphere();
      await loadMesh(d.name, d.positions, d.indices);
      const out: { model: string; faces: number; N: number; workers: number; ms: number; ok: number }[] = [];
      for (const w of o.workers ?? [1]) for (const N of o.ns ?? [100, 1000, 5000]) {
        (globalThis as { __workers?: number }).__workers = w; set({ params: { ...get().params, layerCount: N, engine: o.engine ?? "solid3d" } });
        const t = performance.now(); await runSlice(); const ms = performance.now() - t;
        out.push({ model: d.name, faces: get().info?.faceCount ?? 0, N, workers: Math.min(w, N), ms: Math.round(ms), ok: get().slots.filter(s => s.status === "ok").length });
      }
      delete (globalThis as { __workers?: number }).__workers; return out;
    },
    loadSphere: (nu = 128, nv = 96) => { const d = demoSphere(40, nu, nv); return loadMesh(d.name, d.positions, d.indices); },
    resetView: () => viewport?.resetView(),
    camera: () => viewport?.debugCamera(),
    snapshot: () => viewport?.debugSnapshot(),
  };
}
