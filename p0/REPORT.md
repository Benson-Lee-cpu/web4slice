# Phase 0 驗證報告

環境：Windows 11、Node 22.14、Python 3.11.9 / numpy 2.4.6、RTX 4080。
行為依據：`reference/stl_slice_shifter_v3.4.py`（無 v3.5、無 spec_v3.5.md）。

## 安裝版本
three 0.187.0 · manifold-3d 3.5.4 · three-mesh-bvh 0.9.18 · meshoptimizer 1.3.0 · fflate 0.8.3 ·
react 19.3.1 · zustand 5.1.0 · vite 8.3.7 · vitest 5.1.0 · typescript 7.0.2

## 結果

| # | 項目 | 結果 | 實測 |
|---|---|---|---|
| P0-1 | manifold-3d API | **通過** | `splitByPlane`、`trimByPlane`、`slice`、`CrossSection.extrude`、`ofPolygons` 皆存在。CrossSection 建構子與 `ofPolygons` 接受 `fillRule`（`EvenOdd\|NonZero\|Positive\|Negative`，預設 Positive）。實測：重疊方塊面積 Positive/NonZero=175、EvenOdd=150；含洞=64（正確） |
| P0-1 | 在 Vite Worker 中載入 | **通過** | 瀏覽器 Module Worker（無 DOM）載入 wasm 51 ms，`splitByPlane` 前後體積總和守恆、`slice` 面積正確；`vite build` 正確輸出 `.wasm`（541 KB，gzip 208 KB）與 worker chunk（`p0/manifold.worker.ts`、`p0/worker-test.html`） |
| P0-2 | 切片效能（Node，4,478 面模型，主執行緒單線） | **通過** | 見下表 |
| P0-3 | 黃金資料 + `core/transforms` | **通過** | 16 組案例，最大誤差 < 1e-9（含多規則重疊、carry 開關、keep_ori、start>end、負角度、N=1000） |
| P0-4 | 3MF 解析器 | **部分通過** | Bambu Studio 3MF（Production Extension）：2 物件、88 頂點、200 面，索引無越界，bbox 160×150×150 mm。**PrusaSlicer 樣本尚未提供**，未驗證 |
| P0-4 | PLYLoader 於 Worker | **通過（僅合成資料）** | 無 DOM 的 worker_thread 內，ASCII 與 binary 皆解析成功。真實 PLY 檔未測 |
| P0-5 | BatchedMesh 5000 層基準頁 | **通過（WebGPU 與 WebGL 皆實測）** | 見下 |

### P0-2 切片耗時

| N | 真 3D 遞迴二分 | 2.5D（slice+extrude） | 驗證 |
|---|---|---|---|
| 100 | 266 ms | 92 ms | 體積總和與原模型相同（343325.9），0 層非 manifold |
| 1000 | 2,454 ms | 875 ms | 同上 |
| 5000 | 12,361 ms | 4,495 ms | 同上 |

### P0-5 BatchedMesh（`p0/bench.html?r=webgl|webgpu&n=100|1000|5000`）
- WebGL：5000 層、480,072 tris、14 次 draw call，每幀更新全部 5000 個矩陣；穩定後讀數 119.9 FPS（顯示器上限）、CPU 0.92 ms/幀。WebGL2 與 `WEBGL_multi_draw` 皆可用。CSS2D 座標軸標籤與 ViewHelper 在 WebGL 下顯示正常、無 console 錯誤。
- **注意**：載入後前幾幀曾量到約 8 FPS／42 ms（暖機），之後才穩定。
- WebGPU（使用者在可見瀏覽器實測）：後端為真正的 WebGPU，5000 層、466,924 tris、18 次 draw call，每幀更新 5000 矩陣，120.0 FPS、CPU 0.99 ms/幀，無錯誤。先前在內嵌窗格「卡住」是窗格隱藏導致 rAF 不觸發，非程式問題。
- 未確認：使用者只回報 HUD 數字；WebGPU 下 CSS2D 標籤與 ViewHelper 的視覺正確性、點擊切換視角，尚未由人眼確認（HUD 無錯誤，代表呼叫未丟例外）。

## 發現與風險
1. **Float32 精度**：manifold 的 `Mesh.vertProperties` 是 Float32Array，輸入輸出頂點都被量化為 float32。對 mm 尺度可接受，但「逐頂點暴力法 < 1e-6 mm」的尺寸測試要以 float32 後的頂點為基準。
2. **真 3D 速度**：N=5000 約 12 秒（單執行緒，模型很小）。平行化與大模型的表現需在 Phase 1 以多 Worker 量測。
3. **fixtures 路徑**：你放的檔案在 `test/fixtures/`（單數），規格寫 `tests/fixtures/`。目前未移動，Phase 1 前請告訴我要統一成哪個。
4. `-I` 隔離模式會讓 Python 找不到使用者 site-packages；黃金腳本是自己的程式碼，故以一般模式執行。

## 檔案
`tests/golden/generate.py`、`tests/golden/cases.json`、`tests/transforms.test.ts`、`src/core/transforms.ts`、`src/core/ticks.ts`、
`src/io/parsers/threemf.ts`、`p0/manifold-probe.ts`、`p0/inspect3mf.ts`、`p0/parse-test.ts`、`p0/ply-worker-test.mjs`、`p0/bench.html`、`p0/bench.ts`
