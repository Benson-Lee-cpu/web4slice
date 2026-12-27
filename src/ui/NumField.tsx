import { useEffect, useRef, useState } from "react";

interface Props { value: number; onCommit: (v: number) => void; min: number; max: number; step: number; decimals?: number; width?: number; }

/** Numeric field: no IME (inputMode decimal), junk characters dropped, commits only on Enter / blur / step buttons. */
export function NumField({ value, onCommit, min, max, step, decimals = 0, width }: Props) {
  const [draft, setDraft] = useState(value.toFixed(decimals)), focused = useRef(false);
  useEffect(() => { if (!focused.current) setDraft(value.toFixed(decimals)); }, [value, decimals]);
  const clamp = (v: number) => Number(Math.min(max, Math.max(min, v)).toFixed(decimals));
  const commit = (raw: string) => {
    const v = parseFloat(raw);
    if (Number.isNaN(v)) { setDraft(value.toFixed(decimals)); return; }
    const c = clamp(v); setDraft(c.toFixed(decimals)); if (c !== value) onCommit(c);
  };
  const bump = (dir: 1 | -1) => { const c = clamp(value + dir * step); setDraft(c.toFixed(decimals)); if (c !== value) onCommit(c); };
  return (
    <span className="numfield" style={width ? { width } : undefined}>
      <input type="text" inputMode="decimal" value={draft} autoComplete="off" spellCheck={false}
        onFocus={e => { focused.current = true; e.currentTarget.select(); }}
        onChange={e => setDraft(e.target.value.replace(decimals > 0 ? /[^0-9.\-]/g : /[^0-9\-]/g, ""))}
        onBlur={e => { focused.current = false; commit(e.target.value); }}
        onKeyDown={e => {
          if (e.key === "Enter") { commit(e.currentTarget.value); e.currentTarget.blur(); }
          else if (e.key === "ArrowUp") { e.preventDefault(); bump(1); } else if (e.key === "ArrowDown") { e.preventDefault(); bump(-1); }
        }} />
      <span className="steps"><button type="button" tabIndex={-1} onClick={() => bump(1)} aria-label="增加">▲</button><button type="button" tabIndex={-1} onClick={() => bump(-1)} aria-label="減少">▼</button></span>
    </span>
  );
};