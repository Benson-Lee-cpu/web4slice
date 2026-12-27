import { useEffect, useRef, useState, type CSSProperties } from "react";
import { useStore, previewModelScale, commitModelScale } from "../state/store";
import { LockIcon, ScaleIcon } from "./Icons";

const SCALE_PRESETS = [50, 100, 200] as const;

export function SizeStatusBar() {
  const info = useStore(s => s.info);
  const modelScale = useStore(s => s.modelScale);
  const baseSizeMm = useStore(s => s.baseSizeMm);
  const busy = useStore(s => s.busy);
  const picking = useStore(s => s.picking);

  const disabled = !info || !baseSizeMm || busy || picking;

  const [draftScale, setDraftScale] = useState(modelScale);
  const draftRef = useRef(modelScale);
  const commitTimerRef = useRef<number>(0);
  const draggingRef = useRef(false);
  const [pctText, setPctText] = useState(String(Math.round(modelScale * 100)));
  const [heightText, setHeightText] = useState("");
  const [editingPct, setEditingPct] = useState(false);
  const [editingH, setEditingH] = useState(false);

  // Sync draft when committed scale or base size changes
  useEffect(() => {
    draftRef.current = modelScale;
    setDraftScale(modelScale);
    if (!editingPct) setPctText(String(Math.round(modelScale * 100)));
    if (!editingH && baseSizeMm) {
      setHeightText((baseSizeMm[2] * modelScale).toFixed(1));
    }
  }, [modelScale, baseSizeMm, editingPct, editingH]);

  useEffect(() => () => { if (commitTimerRef.current) clearTimeout(commitTimerRef.current); }, []);

  const liveW = baseSizeMm ? baseSizeMm[0] * draftScale : 0;
  const liveD = baseSizeMm ? baseSizeMm[1] * draftScale : 0;
  const liveH = baseSizeMm ? baseSizeMm[2] * draftScale : 0;

  const sliderMin = Math.min(10, Math.round(draftScale * 100));
  const sliderMax = Math.max(400, Math.round(draftScale * 100));
  const curPct = Math.round(draftScale * 100);
  const fillPct = sliderMax > sliderMin ? Math.max(0, Math.min(100, ((curPct - sliderMin) / (sliderMax - sliderMin)) * 100)) : 0;

  const commitScale = (sc: number) => {
    if (commitTimerRef.current) { clearTimeout(commitTimerRef.current); commitTimerRef.current = 0; }
    const clamped = Math.max(0.05, Math.min(10, Math.round(sc * 1000) / 1000));
    draftRef.current = clamped;
    setDraftScale(clamped);
    setPctText(String(Math.round(clamped * 100)));
    if (baseSizeMm) setHeightText((baseSizeMm[2] * clamped).toFixed(1));
    void commitModelScale(clamped);
  };

  const handleSliderInput = (nextPct: number) => {
    const sc = nextPct / 100;
    draftRef.current = sc;
    setDraftScale(sc);
    setPctText(String(nextPct));
    if (baseSizeMm) setHeightText((baseSizeMm[2] * sc).toFixed(1));
    previewModelScale(sc);
    // Fallback commit for non-pointer changes (keyboard or accessibility tools)
    if (commitTimerRef.current) clearTimeout(commitTimerRef.current);
    if (!draggingRef.current) {
      commitTimerRef.current = window.setTimeout(() => commitScale(draftRef.current), 260);
    }
  };

  const commitPctInput = () => {
    setEditingPct(false);
    const v = Number(pctText.trim());
    if (!Number.isFinite(v) || v <= 0) {
      setPctText(String(Math.round(modelScale * 100)));
      return;
    }
    commitScale(v / 100);
  };

  const commitHeightInput = () => {
    setEditingH(false);
    if (!baseSizeMm || baseSizeMm[2] <= 0) return;
    const h = Number(heightText.trim());
    if (!Number.isFinite(h) || h <= 0) {
      setHeightText((baseSizeMm[2] * modelScale).toFixed(1));
      return;
    }
    commitScale(h / baseSizeMm[2]);
  };

  return (
    <div className={"size-statusbar" + (disabled ? " is-disabled" : "")} role="region" aria-label="模型大小狀態欄">
      <div className="size-bar-left">
        <span className="size-bar-title icon-text">
          <ScaleIcon />
          <span>模型大小</span>
        </span>
        {baseSizeMm ? (
          <span className="size-bar-dims num" title="模型實體外框寬 × 深 × 高 (mm)">
            {liveW.toFixed(1)} × {liveD.toFixed(1)} × {liveH.toFixed(1)} mm
          </span>
        ) : (
          <span className="size-bar-empty">載入模型後可隨時調整實體大小</span>
        )}
      </div>

      {baseSizeMm && (
        <div className="size-bar-controls">
          <div className="size-slider-wrap">
            <input
              type="range"
              className="slider-range"
              aria-label="模型縮放比例"
              min={sliderMin}
              max={sliderMax}
              step={1}
              value={curPct}
              disabled={disabled}
              style={{ "--pct": `${fillPct}%` } as CSSProperties}
              onPointerDown={() => { draggingRef.current = true; }}
              onChange={e => handleSliderInput(Number(e.target.value))}
              onPointerUp={() => { draggingRef.current = false; commitScale(draftRef.current); }}
              onPointerCancel={() => { draggingRef.current = false; commitScale(draftRef.current); }}
              onTouchEnd={() => { draggingRef.current = false; commitScale(draftRef.current); }}
              onKeyUp={() => commitScale(draftRef.current)}
            />
          </div>

          <label className="size-input-pill" title="輸入縮放百分比（5%–1000%）">
            <input
              type="text"
              inputMode="decimal"
              aria-label="縮放百分比"
              className="size-num"
              value={pctText}
              disabled={disabled}
              onFocus={e => { setEditingPct(true); e.currentTarget.select(); }}
              onChange={e => setPctText(e.target.value)}
              onBlur={commitPctInput}
              onKeyDown={e => {
                if (e.key === "Enter") { commitPctInput(); e.currentTarget.blur(); }
                else if (e.key === "Escape") { setEditingPct(false); setPctText(String(Math.round(modelScale * 100))); e.currentTarget.blur(); }
              }}
            />
            <span className="size-unit">%</span>
          </label>

          <label className="size-input-pill" title="等比鎖定：輸入目標高度 Z (mm) 將自動等比縮放 X / Y / Z">
            <span className="size-lock-ico" aria-hidden="true"><LockIcon /></span>
            <span className="size-unit">高</span>
            <input
              type="text"
              inputMode="decimal"
              aria-label="模型目標高度（等比鎖定，公釐）"
              className="size-num wide"
              value={heightText}
              disabled={disabled}
              onFocus={e => { setEditingH(true); e.currentTarget.select(); }}
              onChange={e => setHeightText(e.target.value)}
              onBlur={commitHeightInput}
              onKeyDown={e => {
                if (e.key === "Enter") { commitHeightInput(); e.currentTarget.blur(); }
                else if (e.key === "Escape") { setEditingH(false); setHeightText((baseSizeMm[2] * modelScale).toFixed(1)); e.currentTarget.blur(); }
              }}
            />
            <span className="size-unit">mm</span>
          </label>

          <div className="size-presets" role="group" aria-label="快速縮放比例">
            {SCALE_PRESETS.map(p => (
              <button
                key={p}
                type="button"
                className={"size-preset-btn" + (Math.round(modelScale * 100) === p ? " is-on" : "")}
                disabled={disabled}
                onClick={() => commitScale(p / 100)}
              >
                {p}%
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
