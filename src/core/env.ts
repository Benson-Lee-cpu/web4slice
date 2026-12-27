export interface Caps { webAssembly: boolean; worker: boolean; webgl2: boolean; multiDraw: boolean; webgpu: boolean; }
export interface EnvIssue { level: "warn" | "error"; title: string; detail: string; }

export function detectCaps(): Caps {
  let webgl2 = false, multiDraw = false;
  try { const gl = document.createElement("canvas").getContext("webgl2"); webgl2 = !!gl; multiDraw = !!gl?.getExtension("WEBGL_multi_draw"); } catch { /* ignore */ }
  return { webAssembly: typeof WebAssembly === "object", worker: typeof Worker !== "undefined", webgl2, multiDraw, webgpu: "gpu" in navigator };
}

/** Pure: capabilities -> user-facing issues. Empty list means nothing to tell the user. */
export function evaluateEnv(c: Caps): EnvIssue[] {
  const out: EnvIssue[] = [];
  if (!c.webAssembly) out.push({ level: "error", title: "不支援 WebAssembly", detail: "幾何運算核心（manifold）無法執行，切片功能不可用。請改用最新版 Chrome、Edge 或 Firefox。" });
  if (!c.worker) out.push({ level: "error", title: "不支援 Web Worker", detail: "切片與匯入在背景執行緒進行，缺少時無法使用。請改用最新版瀏覽器。" });
  if (!c.webgl2 && !c.webgpu) out.push({ level: "error", title: "無法使用 3D 繪圖（WebGPU 與 WebGL2 皆不可用）", detail: "無法顯示預覽。請更新瀏覽器，並在瀏覽器設定中開啟「硬體加速」。" });
  else {
    if (!c.webgpu) out.push({ level: "warn", title: "未偵測到 WebGPU，將使用 WebGL2", detail: "功能完整，只是 GPU 效能略低。若要使用 WebGPU，請更新瀏覽器。" });
    if (c.webgl2 && !c.multiDraw && !c.webgpu) out.push({ level: "warn", title: "缺少 WEBGL_multi_draw 擴充", detail: "層數很多（上千層）時預覽可能變慢。可嘗試開啟硬體加速或更新顯示卡驅動。" });
  }
  return out;
}
