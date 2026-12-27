import { useEffect, useRef, useState } from "react";
import { getViewport, setForm, addRule, useStore } from "../state/store";

/** ?debug=1 only: live render stats + a drag simulation (changes the spiral angle every frame, like dragging a field). */
export function DebugHud() {
  const [st, setSt] = useState({ fps: 0, cpuMs: 0, calls: 0, tris: 0 }), [drag, setDrag] = useState(false), raf = useRef(0), backend = useStore(s => s.backend), n = useStore(s => s.slots.length);
  useEffect(() => { const t = setInterval(() => { const v = getViewport(); if (v) setSt({ ...v.stats }); }, 500); return () => clearInterval(t); }, []);
  useEffect(() => {
    if (!drag) return;
    if (!useStore.getState().rules.length) addRule();
    const loop = (t: number) => { setForm({ dth: Math.round((5 + 3 * Math.sin(t / 700)) * 100) / 100 }); raf.current = requestAnimationFrame(loop); };
    raf.current = requestAnimationFrame(loop); return () => cancelAnimationFrame(raf.current);
  }, [drag]);
  return (
    <div className="debug-hud">
      <b>{backend}</b> · layers {n}<br />FPS {st.fps.toFixed(1)} · CPU {st.cpuMs.toFixed(2)} ms/frame<br />draw calls {st.calls} · tris {st.tris.toLocaleString()}
      <label className="check"><input type="checkbox" checked={drag} onChange={e => setDrag(e.target.checked)} />拖動模擬（每幀改規則）</label>
    </div>
  );
};