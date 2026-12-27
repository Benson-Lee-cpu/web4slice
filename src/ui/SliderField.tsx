import { useEffect, useId, useState, type CSSProperties } from "react";

export interface SliderFieldProps {
  label: string;
  value: number;
  /** Hard clamp min/max for direct numeric typing */
  min: number;
  max: number;
  /** Optional tighter ergonomic range for the slider track (auto-expands if value exceeds it) */
  sliderMin?: number;
  sliderMax?: number;
  step?: number;
  decimals?: number;
  unit?: string;
  /** Logarithmic slider mapping for wide positive ranges like 2..5000 layers */
  logarithmic?: boolean;
  disabled?: boolean;
  onChange: (value: number) => void;
}

const roundDec = (v: number, dec: number) => {
  const f = Math.pow(10, dec);
  return Math.round(v * f) / f;
};

const formatDisplay = (v: number, dec: number) => {
  const r = roundDec(v, dec);
  if (dec === 0) return String(Math.round(r));
  return r.toFixed(dec).replace(/\.?0+$/, "");
};

export function SliderField({
  label,
  value,
  min,
  max,
  sliderMin,
  sliderMax,
  step = 1,
  decimals = 0,
  unit,
  logarithmic = false,
  disabled = false,
  onChange,
}: SliderFieldProps) {
  const id = useId();
  const [text, setText] = useState(() => formatDisplay(value, decimals));
  const [editing, setEditing] = useState(false);

  useEffect(() => {
    if (!editing) setText(formatDisplay(value, decimals));
  }, [value, decimals, editing]);

  const clampHard = (v: number) => roundDec(Math.max(min, Math.min(max, v)), decimals);

  // Effective slider bounds (auto-expand cleanly if user typed beyond ergonomic slider bounds)
  const effMin = Math.min(sliderMin ?? min, value);
  const effMax = Math.max(sliderMax ?? max, value);

  const commitText = () => {
    setEditing(false);
    const parsed = Number(text.trim());
    if (!Number.isFinite(parsed)) {
      setText(formatDisplay(value, decimals));
      return;
    }
    const next = clampHard(parsed);
    setText(formatDisplay(next, decimals));
    if (next !== value) onChange(next);
  };

  // Slider normalized position [0..1000] when logarithmic, or native value when linear
  let sliderVal: number;
  let sliderLo: number;
  let sliderHi: number;
  let sliderStep: number;
  let pct: number;

  if (logarithmic && effMin > 0 && effMax > effMin) {
    const logMin = Math.log(effMin);
    const logMax = Math.log(effMax);
    const t = Math.max(0, Math.min(1, (Math.log(Math.max(effMin, value)) - logMin) / (logMax - logMin)));
    sliderLo = 0;
    sliderHi = 1000;
    sliderStep = 1;
    sliderVal = Math.round(t * 1000);
    pct = t * 100;
  } else {
    sliderLo = effMin;
    sliderHi = effMax;
    sliderStep = step;
    sliderVal = value;
    pct = effMax > effMin ? Math.max(0, Math.min(100, ((value - effMin) / (effMax - effMin)) * 100)) : 0;
  }

  const handleRangeChange = (raw: number) => {
    let next: number;
    if (logarithmic && effMin > 0 && effMax > effMin) {
      const logMin = Math.log(effMin);
      const logMax = Math.log(effMax);
      const mapped = Math.exp(logMin + (raw / 1000) * (logMax - logMin));
      next = clampHard(Math.round(mapped / step) * step);
    } else {
      next = clampHard(raw);
    }
    setText(formatDisplay(next, decimals));
    if (next !== value) onChange(next);
  };

  return (
    <div className={"slider-field" + (disabled ? " is-disabled" : "")}>
      <div className="slider-head">
        <label className="slider-label" htmlFor={id}>{label}</label>
        <div className="slider-readout">
          <input
            type="text"
            inputMode="decimal"
            className="slider-num"
            aria-label={`${label} 數值`}
            value={text}
            disabled={disabled}
            onFocus={e => {
              setEditing(true);
              e.currentTarget.select();
            }}
            onChange={e => setText(e.target.value)}
            onBlur={commitText}
            onKeyDown={e => {
              if (e.key === "Enter") {
                commitText();
                e.currentTarget.blur();
              } else if (e.key === "Escape") {
                setEditing(false);
                setText(formatDisplay(value, decimals));
                e.currentTarget.blur();
              } else if (e.key === "ArrowUp" || e.key === "ArrowDown") {
                e.preventDefault();
                const delta = (e.key === "ArrowUp" ? 1 : -1) * step * (e.shiftKey ? 10 : 1);
                const next = clampHard(value + delta);
                setText(formatDisplay(next, decimals));
                onChange(next);
              }
            }}
          />
          {unit && <span className="slider-unit">{unit}</span>}
        </div>
      </div>
      <div className="slider-track-wrap">
        <input
          id={id}
          type="range"
          className="slider-range"
          min={sliderLo}
          max={sliderHi}
          step={sliderStep}
          value={sliderVal}
          disabled={disabled}
          style={{ "--pct": `${pct}%` } as CSSProperties}
          onChange={e => handleRangeChange(Number(e.target.value))}
        />
      </div>
    </div>
  );
}
