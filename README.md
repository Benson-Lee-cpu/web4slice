# web4slice — STL 階梯錯位切片工具（Web 版）

> 原名「真 ‧ 切片 / Real Slicer」，2026-12-29 更名為 web4slice。

把 3D 模型沿 Z 軸切成 N 層，依「區間規則」讓每層產生線性平移、繞點螺旋與自轉，即時預覽後合併匯出 binary STL。
純前端、硬體加速；所有檔案只在瀏覽器內處理，**沒有任何伺服器端**。

桌面版（PyQt5 + PyVista + trimesh）的 Web 改寫。計算語意以 `reference/stl_slice_shifter_v3.4.py` 為準。

## 功能
- 匯入 STL（binary／ASCII）、OBJ、3MF（含 Bambu Studio 的 Production Extension）、PLY；可拖放；容忍破損網格。
- 切片引擎：**真 3D**（manifold 精確切割、每層封閉；非封閉網格自動走「盡力路徑」並標示警告）與 **2.5D**（等高線擠出）。
- 區間規則：線性平移、螺旋（自訂中心）、保持朝向或隨軌轉、額外自轉；多規則**各自獨立相加**（刻意設計，見下）。
- 即時預覽：每層是 GPU 實例矩陣，改規則不重算幾何。座標軸從 0 起算並符合變換後尺寸，並即時顯示長寬高。
- 減面（>10,000 面）、貼地模式、單位提示（<5 mm 時提示 ×10、×25.4）、邊線顯示、外觀設定。
- 多 Worker 平行切片、可取消、不凍結介面。

## 開發
需要 Node 24（見 `.nvmrc`；`nvm use` 即可切換）。

```bash
npm install
npm run dev      # 開發伺服器
npm test         # 單元測試（Vitest）
npm run build    # tsc 型別檢查 + 正式建置到 dist/
```

黃金資料由 Python 產生（需要 Python 與 numpy）：

```bash
python tests/golden/generate.py
```

## 網址參數
| 參數 | 作用 |
|---|---|
| `?renderer=webgl` | 強制使用 WebGL2（略過 WebGPU） |
| `?workers=K` | 指定切片 Worker 數（預設：`hardwareConcurrency-1`，上限 8；層數少於 100 時單 Worker） |
| `?debug=1` | 顯示 FPS／draw calls HUD 與「拖動模擬」，並提供 `window.__slicer.bench(...)` 基準函式 |

基準範例（瀏覽器 console）：

```js
await __slicer.bench({ model: "sphere", ns: [1000, 5000], workers: [1, 4, 8] })
```

## 實測效能（RTX 4080、20 執行緒、WebGPU）
真 3D 切片端到端時間（含載入預覽）：

| 模型 | N | 1 Worker | 4 Worker | 8 Worker |
|---|---|---|---|---|
| 圓柱半球（2,176 面） | 1000 | 1.28 s | 0.37 s | 0.24 s |
| 圓柱半球（2,176 面） | 5000 | 6.33 s | 1.85 s | 1.23 s |
| 球體（24,320 面） | 1000 | 4.29 s | 1.30 s | 1.00 s |
| 球體（24,320 面） | 5000 | 18.17 s | 6.78 s | 4.70 s |

長方柱與梯形台（各 12 面）N=100／1000／5000 單 Worker 約 0.04／0.13／0.62 s。
每個額外 Worker 會各持有一份網格，記憶體隨 Worker 數增加。

## 重要語意（請勿「修正」）
- **規則各自獨立相加：** 每層位移與角度是各規則貢獻的和，不是嚴格的變換合成；多條帶旋轉的規則重疊時結果與桌面版一致。
- **層間重疊只往上延伸：** 第 i 層區間是 `[i·h, (i+1)·h + overlap]`。
- **規則座標原點是「模型 XY 置中後的原點」：** 座標軸的 0 點對齊變換後 AABB 最小角，只是顯示；地面上的橘色十字才是規則原點。
- manifold 內部使用 float32 頂點。

## 部署（Vercel）
靜態站，不使用 Function。`vercel.json` 已設定 `/assets/*` 長期快取與 `.wasm` MIME。
Build Command：`npm run build`，Output Directory：`dist`。

## 已知限制
- PrusaSlicer 真實 3MF 與真實 PLY 尚未驗證（僅合成樣本）。
- 盡力路徑（非封閉網格的真 3D）不保證封閉，匯出前會警告並列出層號。
- 不支援 3MF 匯出、雙色／多物件匯出、匯出前 union。
- 逐項功能對照與偏離見 [docs/ACCEPTANCE.md](docs/ACCEPTANCE.md)；Phase 0 技術驗證見 [p0/REPORT.md](p0/REPORT.md)。
