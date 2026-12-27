import { useEffect, useRef, useState } from "react";
import { isPhone } from "../core/device";

const KEY = "mobileNoticeDismissed", URL_ = "https://web4slice.thuid.net";
type Nav = Navigator & { userAgentData?: { mobile?: boolean } };
const detect = () => { try { return isPhone({ uaMobile: (navigator as Nav).userAgentData?.mobile, coarse: !!matchMedia?.("(pointer: coarse)").matches, screenMin: Math.min(screen.width, screen.height) }); } catch { return false; } };
const dismissed = () => { try { return sessionStorage.getItem(KEY) === "1"; } catch { return false; } };

export function MobileNotice() {
  const [open, setOpen] = useState(() => detect() && !dismissed()), [copied, setCopied] = useState(false), ok = useRef<HTMLButtonElement>(null);
  const close = () => { setOpen(false); try { sessionStorage.setItem(KEY, "1"); } catch { /* storage unavailable: show again next load */ } };
  useEffect(() => {
    if (!open) return;
    ok.current?.focus(); const k = (e: KeyboardEvent) => { if (e.key === "Escape") close(); }; addEventListener("keydown", k); return () => removeEventListener("keydown", k);
  }, [open]);
  useEffect(() => { if (!copied) return; const t = setTimeout(() => setCopied(false), 1500); return () => clearTimeout(t); }, [copied]);
  const copy = async () => { try { await navigator.clipboard.writeText(URL_); setCopied(true); } catch { /* ignore */ } };
  if (!open) return null;
  return (
    <div className="modal-bg" role="dialog" aria-modal="true" aria-label="請使用電腦" onClick={e => { if (e.target === e.currentTarget) close(); }}>
      <div className="modal mobile-notice">
        <p>此網站專為電腦設計，請使用電腦造訪 <b>web4slice.thuid.net</b> 以獲得最佳體驗!</p>
        <div className="actions"><button onClick={copy}>{copied ? "已複製!" : "複製網址"}</button><button ref={ok} className="primary" onClick={close}>我知道了</button></div>
      </div>
    </div>
  );
};