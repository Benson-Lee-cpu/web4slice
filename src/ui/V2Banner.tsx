import { useState } from "react";

const KEY = "v2BannerDismissed", V2_URL = "https://v2.web4slice.thuid.net";
const dismissed = () => { try { return sessionStorage.getItem(KEY) === "1"; } catch { return false; } };

/** Simplified Rust-style cog with an "R" (drawn inline: the CSP allows no external images). Same as the V2 banner's. */
const RustIcon = () => (
  <svg className="rust-ico" viewBox="0 0 32 32" aria-hidden="true">
    <g fill="currentColor">
      {Array.from({ length: 16 }, (_, i) => <rect key={i} x="14.6" y="1" width="2.8" height="5" rx="0.8" transform={`rotate(${i * 22.5} 16 16)`} />)}
      <circle cx="16" cy="16" r="11.2" />
    </g>
    <circle cx="16" cy="16" r="8.6" fill="none" stroke="#000" strokeOpacity=".25" strokeWidth="1" />
    <text x="16" y="21.2" textAnchor="middle" fontSize="14" fontWeight="800" fontFamily="Georgia, 'Times New Roman', serif" fill="#B7410E">R</text>
  </svg>
);

/** Top banner on V1 inviting users to try the Rust rewrite (V2). ✕ hides it for this browser session. */
export function V2Banner() {
  const [open, setOpen] = useState(() => !dismissed());
  if (!open) return null;
  const close = () => { setOpen(false); try { sessionStorage.setItem(KEY, "1"); } catch { /* storage unavailable: show again next load */ } };
  return (
    <div className="rust-banner" role="region" aria-label="V2 試用提示">
      <RustIcon />
      <span className="rust-msg">搶先試用 Rust 重構版！</span>
      <a className="rust-go" href={V2_URL}>點我試用V2</a>
      <button type="button" className="rust-x" aria-label="關閉橫幅" onClick={close}>✕</button>
    </div>
  );
}
