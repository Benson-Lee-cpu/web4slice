import { Fragment, useEffect, useRef, useState, type ReactNode } from "react";
import { CloseIcon, CubeIcon, DownloadIcon, LayersIcon, SlidersIcon, TargetIcon } from "./Icons";

interface Section {
  id: string;
  icon: ReactNode;
  title: string;
  steps?: boolean;
  keys?: [string[], string][];
  items: string[];
}

const SECTIONS: Section[] = [
  {
    id: "start",
    icon: <CubeIcon />,
    title: "快速開始",
    steps: true,
    items: [
      "點選「匯入模型」選擇檔案（STL、OBJ、3MF、PLY），或直接將檔案拖入 3D 展示視窗，也可先載入內建示範模型。",
      "模型會自動置中、貼齊 Z=0 建構板，並以 Rust 幾何核心完成切片。",
      "在「變形規則」中拖動滑桿調整每層平移、螺旋軌跡或自轉角度，按「新增規則」立即在 3D 畫面中檢視效果。",
      "在底部「匯出模型」選擇 STL、3MF 或 OBJ 格式，按下匯出鍵即可下載成品。",
    ],
  },
  {
    id: "model",
    icon: <TargetIcon />,
    title: "模型、減面與縮放",
    items: [
      "所有檔案僅於本機瀏覽器內計算，不會上傳至任何伺服器。",
      "匯入外部模型檔案時會自動開啟「匯入模型減面設定」，可拖動 0%–95% 拉桿即時預覽減面效果與面數，或保留 0% 原始解析度匯入。",
      "3D 展示台底部的「模型大小」狀態欄可隨時透過拉桿、百分比或指定高度 (mm) 進行等比例非破壞性縮放。",
      "若模型最長邊小於 5 mm，系統會提示換算單位，可一鍵放大 ×10（公分）或 ×25.4（英吋）。",
      "「底面貼地對齊」可切換回原始模型，以滑鼠左鍵點選任一平面即可將該面旋轉朝下貼齊建構板。",
    ],
  },
  {
    id: "engine",
    icon: <LayersIcon />,
    title: "形變與切片引擎",
    items: [
      "「連續平滑形變」：不切割內部蓋面，直接以空間場平滑形變原始網格，維持極低三角形數量且完全水密。",
      "「真 3D 切片」：Rust 精準平面切割每層實體；搭配匯出時的無損合併，未受規則影響的區段自動合併為整塊，零失真減少多餘切面。",
      "「2.5D 等高線切片」：提取每層輪廓並去除共線冗餘頂點，適合製作清晰階梯紋理。",
      "總切片次數支援 2 至 5,000 層，拖動滑桿或點選常用層數快速切換；層間重疊僅向上延伸以強化列印結合。",
    ],
  },
  {
    id: "rules",
    icon: <SlidersIcon />,
    title: "變形規則滑桿",
    items: [
      "所有參數均可直接拖動滑桿調整，亦可點擊右側數字直接輸入更廣範圍的精確值。",
      "「作用區間」決定規則套用的起始層與結束層；變更總層數時，套用至頂層的規則會自動同步。",
      "「前後 / 左右遞進」為每層累加的線性偏移；「螺旋中心 X / Y」以建構板上的暖銅色十字為原點。",
      "勾選「僅平移，保持原始朝向」時模型沿螺旋軌道平移不自轉；若要疊加旋轉，可調整「額外自轉」滑桿。",
      "點選下方規則清單的任一項目即可編輯並即時預覽；多條規則的變形效果會獨立累加。",
    ],
  },
  {
    id: "viewport",
    icon: <CubeIcon />,
    title: "3D 展示視窗操作",
    keys: [
      [["左鍵拖曳"], "旋轉視角"],
      [["右鍵拖曳"], "平移視角"],
      [["滾輪"], "縮放視距"],
      [["中鍵", "雙擊"], "重置等角視圖"],
    ],
    items: [
      "右上角座標球可快速切換六個正交視角，上方工具按鈕提供左右旋轉 90° 與重置視角。",
      "畫面底部浮動工具列可即時切換模型材質質感（石膏、陶土、霧鋁）、開啟三角網格邊線與自訂配色。",
    ],
  },
  {
    id: "export",
    icon: <DownloadIcon />,
    title: "多格式匯出",
    items: [
      "支援 Binary STL、標準 3MF（公釐單位，相容 Bambu Studio、PrusaSlicer、OrcaSlicer、Cura）與 Wavefront OBJ。",
      "所有匯出皆保留精確的變形幾何與公釐尺度，不做破壞性模糊減面。",
    ],
  },
];

const rich = (t: string): ReactNode =>
  t.split(/(「[^」]+」)/).map((p, i) =>
    p.startsWith("「") && p.endsWith("」") ? <b key={i} className="ui">{p.slice(1, -1)}</b> : <Fragment key={i}>{p}</Fragment>
  );

export function HelpDialog({ onClose }: { onClose: () => void }) {
  const close = useRef<HTMLButtonElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const secs = useRef<(HTMLElement | null)[]>([]);
  const [active, setActive] = useState(0);

  useEffect(() => {
    close.current?.focus();
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    addEventListener("keydown", k);
    return () => removeEventListener("keydown", k);
  }, [onClose]);

  const onScroll = () => {
    const b = body.current;
    if (!b) return;
    if (b.scrollTop + b.clientHeight >= b.scrollHeight - 4) {
      setActive(SECTIONS.length - 1);
      return;
    }
    let a = 0;
    secs.current.forEach((s, i) => {
      if (s && s.offsetTop - b.offsetTop <= b.scrollTop + 60) a = i;
    });
    setActive(a);
  };

  const go = (i: number) => {
    const b = body.current;
    const s = secs.current[i];
    if (b && s) b.scrollTo({ top: s.offsetTop - b.offsetTop - 4, behavior: "smooth" });
  };

  return (
    <div className="modal-bg" role="dialog" aria-modal="true" aria-labelledby="help-title" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="modal help">
        <header className="help-head">
          <div>
            <h3 id="help-title">使用說明</h3>
            <p>3D 空間形變與切片工作室 · 本機瀏覽器離線運算</p>
          </div>
          <button type="button" className="icon-btn" aria-label="關閉說明" onClick={onClose}>
            <CloseIcon />
          </button>
        </header>
        <div className="help-main">
          <nav className="help-nav" aria-label="說明章節">
            {SECTIONS.map((s, i) => (
              <button
                key={s.id}
                type="button"
                className={i === active ? "on" : ""}
                aria-current={i === active ? "true" : undefined}
                onClick={() => go(i)}
              >
                <span className="nav-ico">{s.icon}</span>
                <span>{s.title}</span>
              </button>
            ))}
          </nav>
          <div className="help-body" ref={body} onScroll={onScroll}>
            {SECTIONS.map((s, i) => (
              <section key={s.id} ref={el => { secs.current[i] = el; }} aria-labelledby={`help-s${i}`}>
                <h4 id={`help-s${i}`}>
                  <span className="sec-ico">{s.icon}</span>
                  <span>{s.title}</span>
                </h4>
                {s.keys && (
                  <dl className="help-keys">
                    {s.keys.map(([ks, d]) => (
                      <Fragment key={d}>
                        <dt>{ks.map(k => <kbd key={k}>{k}</kbd>)}</dt>
                        <dd>{d}</dd>
                      </Fragment>
                    ))}
                  </dl>
                )}
                {s.steps ? (
                  <ol className="help-steps">{s.items.map((t, j) => <li key={j}><span>{rich(t)}</span></li>)}</ol>
                ) : (
                  <ul>{s.items.map((t, j) => <li key={j}>{rich(t)}</li>)}</ul>
                )}
              </section>
            ))}
          </div>
        </div>
        <footer className="help-foot">
          <span className="esc">按 <kbd>Esc</kbd> 關閉</span>
          <button ref={close} type="button" className="btn-primary" onClick={onClose}>關閉說明</button>
        </footer>
      </div>
    </div>
  );
}
