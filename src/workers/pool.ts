import type { Rule } from "../core/transforms";
import { writeMeshByFormat, type ExportFormat } from "../io/exporters";
import type { ExportOptimizeMode, Req, Res, LoadSource, LayerSlot, LayerGeom, SliceParams } from "./protocol";

type Progress = Extract<Res, { type: "PROGRESS" }>;

/** One worker with jobId routing. */
class Handle {
  w!: Worker; private job = 0; version = -1;
  private pending = new Map<number, { resolve: (r: Res) => void; reject: (e: Error) => void; onProgress?: (r: Progress) => void }>();
  constructor() { this.spawn(); }
  private spawn() {
    this.w = new Worker(new URL("./geometry.worker.ts", import.meta.url), { type: "module" });
    this.w.onmessage = e => {
      const r = e.data as Res, p = this.pending.get(r.jobId); if (!p) return;
      if (r.type === "PROGRESS") { p.onProgress?.(r); return; }
      this.pending.delete(r.jobId); p.resolve(r);
    };
    this.w.onerror = e => { for (const [, p] of this.pending) p.reject(new Error(e.message || "Worker crashed")); this.pending.clear(); };
  }
  send(make: (id: number) => Req, tr: Transferable[] = [], onProgress?: (r: Progress) => void) {
    const id = ++this.job;
    return new Promise<Res>((resolve, reject) => { this.pending.set(id, { resolve, reject, onProgress }); this.w.postMessage(make(id), tr); });
  }
  kill(reason = "已取消") {
    this.w.terminate();
    for (const [, p] of this.pending) p.reject(Object.assign(new Error(reason), { name: "Cancelled" }));
    this.pending.clear();
  }
  respawn() { this.spawn(); }
}

const MAX_WORKERS = 8;
export function pickWorkerCount(N: number): number {
  const o = Number((globalThis as { __workers?: number }).__workers ?? new URLSearchParams(globalThis.location?.search ?? "").get("workers") ?? 0);
  if (o > 0) return Math.max(1, Math.min(o, MAX_WORKERS, N));
  const hw = (globalThis.navigator?.hardwareConcurrency ?? 4) - 1;
  return Math.max(1, Math.min(hw, MAX_WORKERS, Math.floor(N / 100)));
}
export function splitRanges(N: number, K: number): [number, number][] {
  const out: [number, number][] = []; let lo = 0;
  for (let k = 0; k < K; k++) { const hi = lo + Math.floor(N / K) + (k < N % K ? 1 : 0); out.push([lo, hi]); lo = hi; }
  return out;
}

export interface ExportRequestOpts {
  format?: ExportFormat;
  fileName?: string;
  optimize?: ExportOptimizeMode;
  params?: SliceParams;
  rules?: Rule[];
  carry?: boolean;
  offsets?: Float64Array;
  anglesDeg?: Float64Array;
  onProgress?: (p: { done: number; total: number; stage: string }) => void;
}

export class GeometryClient {
  private primary = new Handle(); private extras: Handle[] = []; private version = 0;
  private copy: { positions: Float32Array; indices: Uint32Array; fileName: string } | null = null;
  private used: { h: Handle; lo: number; hi: number }[] = [];
  private lastRawTriangles = 0;

  private setCopy(r: Res) { if (r.type === "LOADED") { this.copy = { positions: r.positions, indices: r.indices, fileName: r.info.fileName }; this.version++; } return r; }
  async load(src: LoadSource, deferManifold = false) {
    return this.setCopy(
      await this.primary.send(jobId => ({ type: "LOAD", jobId, src, deferManifold }), src.kind === "file" ? [src.buffer] : [])
    );
  }
  private replace(make: (id: number) => Req) { return this.primary.send(make).then(r => this.setCopy(r)); }
  rescale(factor: number) { return this.replace(jobId => ({ type: "RESCALE", jobId, factor })); }
  setScale(scale: number) { return this.replace(jobId => ({ type: "SET_SCALE", jobId, scale })); }
  orient(normal: [number, number, number]) { return this.replace(jobId => ({ type: "ORIENT", jobId, normal })); }
  simplifyApply(ratio: number) { return this.replace(jobId => ({ type: "SIMPLIFY_APPLY", jobId, ratio })); }
  simplifyPreview(ratio: number) { return this.primary.send(jobId => ({ type: "SIMPLIFY_PREVIEW", jobId, ratio })); }
  getCopy() { return this.copy; }

  private async ensureExtra(h: Handle) {
    if (h.version === this.version || !this.copy) return;
    const c = { positions: this.copy.positions.slice(), indices: this.copy.indices.slice(), fileName: this.copy.fileName };
    const r = await h.send(jobId => ({ type: "LOAD", jobId, src: { kind: "mesh", ...c } }), [c.positions.buffer, c.indices.buffer]);
    if (r.type === "ERROR") throw new Error(r.message);
    h.version = this.version;
  }

  async slice(
    params: SliceParams,
    onProgress: (p: { done: number; total: number; stage: string }) => void,
    rules: Rule[] = [],
    carry = true
  ): Promise<Res> {
    // Continuous warp runs on primary worker in a single ultra-fast pass
    if (params.engine === "warp") {
      const r = await this.primary.send(
        jobId => ({ type: "SLICE", jobId, params, rules, carry }),
        [],
        p => onProgress({ done: p.done, total: p.total, stage: p.stage })
      );
      if (r.type === "LAYERS") {
        this.used = [{ h: this.primary, lo: 0, hi: 1 }];
        this.lastRawTriangles = r.rawTriangles ?? 0;
      }
      return r;
    }

    const N = params.layerCount, K = pickWorkerCount(N), ranges = splitRanges(N, K);
    while (this.extras.length < K - 1) this.extras.push(new Handle());
    const handles = [this.primary, ...this.extras.slice(0, K - 1)];
    await Promise.all(handles.slice(1).map(h => this.ensureExtra(h)));
    const done = new Array(K).fill(0); let stage = "";
    const report = () => onProgress({ done: done.reduce((a, b) => a + b, 0), total: N, stage: K > 1 ? `${stage}（${K} 個 Worker）` : stage });
    const results = await Promise.all(
      handles.map((h, k) =>
        h.send(jobId => ({ type: "SLICE", jobId, params, range: ranges[k]!, rules, carry }), [], p => {
          done[k] = p.done; stage = p.stage; report();
        })
      )
    );
    const err = results.find(r => r.type === "ERROR"); if (err) return err;
    const parts = results.filter((r): r is Extract<Res, { type: "LAYERS" }> => r.type === "LAYERS").sort((a, b) => a.lo - b.lo);
    this.used = handles.map((h, k) => ({ h, lo: ranges[k]![0], hi: ranges[k]![1] }));
    const slots: LayerSlot[] = [], layers: (LayerGeom | null)[] = [];
    let rawTriangles = 0, maxMs = 0;
    for (const p of parts) {
      slots.push(...p.slots);
      layers.push(...p.layers);
      rawTriangles += p.rawTriangles ?? 0;
      if ((p.sliceMs ?? 0) > maxMs) maxMs = p.sliceMs ?? 0;
    }
    this.lastRawTriangles = rawTriangles;
    return {
      type: "LAYERS",
      jobId: 0,
      lo: 0,
      slots,
      layers,
      totalH: parts[0]!.totalH,
      sliceH: parts[0]!.sliceH,
      rawTriangles,
      sliceMs: maxMs,
      printMetrics: parts[0]!.printMetrics,
    };
  }

  /**
   * Exports STL / 3MF / OBJ.
   * - `warp`, `merge_unchanged`, or single-worker: runs directly in primary worker.
   * - multi-worker STL: parallel binary concatenation.
   * - multi-worker 3MF/OBJ: collects transformed mesh parts in parallel and serializes once.
   */
  async export(matrices: Float64Array, include: Uint8Array, opts: ExportRequestOpts = {}): Promise<Res> {
    const mode = opts.optimize ?? "none";
    const format: ExportFormat = opts.format ?? "stl";
    const isWarp = opts.params?.engine === "warp";
    const useLosslessMerge = mode === "merge_unchanged" && opts.params?.engine === "solid3d" && opts.offsets && opts.anglesDeg;
    if (isWarp || useLosslessMerge || this.used.length <= 1) {
      const r = await this.primary.send(
        jobId => ({
          type: "EXPORT",
          jobId,
          matrices: matrices.slice(),
          include: include.slice(),
          format,
          fileName: opts.fileName,
          optimize: mode,
          params: opts.params,
          rules: opts.rules,
          carry: opts.carry,
          offsets: opts.offsets?.slice(),
          anglesDeg: opts.anglesDeg?.slice(),
        }),
        [],
        p => opts.onProgress?.({ done: p.done, total: p.total, stage: p.stage })
      );
      if (r.type === "EXPORTED" && this.lastRawTriangles > 0 && (!r.rawTriangles || r.rawTriangles < this.lastRawTriangles)) {
        return { ...r, rawTriangles: this.lastRawTriangles };
      }
      return r;
    }

    if (format !== "stl") {
      const parts = await Promise.all(
        this.used.map(u =>
          u.h.send(jobId => ({ type: "EXPORT", jobId, matrices: matrices.slice(), include: include.slice(), format: "raw_mesh", optimize: "none" }))
        )
      );
      const err = parts.find(r => r.type === "ERROR"); if (err) return err;
      const meshes = parts
        .filter((r): r is Extract<Res, { type: "EXPORTED_MESH" }> => r.type === "EXPORTED_MESH")
        .map(r => (r.triangles > 0 ? { positions: r.positions, indices: r.indices } : null));
      const ids = new Float64Array(meshes.length * 16);
      const inc = new Uint8Array(meshes.length);
      for (let i = 0; i < meshes.length; i++) {
        ids.set([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], i * 16);
        inc[i] = meshes[i] ? 1 : 0;
      }
      const { buffer, triangles } = writeMeshByFormat(format, meshes, ids, inc, 0, opts.fileName ?? "real_slicer_model");
      if (!triangles) return { type: "ERROR", jobId: 0, code: "EMPTY", message: "沒有任何可匯出的層", degradable: false };
      return { type: "EXPORTED", jobId: 0, buffer, triangles, format, rawTriangles: triangles, optimizeMode: "none" };
    }

    const parts = await Promise.all(
      this.used.map(u => u.h.send(jobId => ({ type: "EXPORT", jobId, matrices: matrices.slice(), include: include.slice(), format: "stl", optimize: "none" })))
    );
    const err = parts.find(r => r.type === "ERROR"); if (err) return err;
    const ex = parts.filter((r): r is Extract<Res, { type: "EXPORTED" }> => r.type === "EXPORTED");
    const tris = ex.reduce((a, r) => a + r.triangles, 0);
    if (!tris) return { type: "ERROR", jobId: 0, code: "EMPTY", message: "沒有任何可匯出的層", degradable: false };
    const out = new Uint8Array(84 + tris * 50);
    out.set(new Uint8Array(ex[0]!.buffer, 0, 80));
    new DataView(out.buffer).setUint32(80, tris, true);
    let o = 84;
    for (const r of ex) { const body = new Uint8Array(r.buffer, 84); out.set(body, o); o += body.length; }
    return { type: "EXPORTED", jobId: 0, buffer: out.buffer, triangles: tris, format: "stl", rawTriangles: tris, optimizeMode: "none" };
  }

  async cancel() {
    this.primary.kill(); this.extras.forEach(h => h.kill()); this.extras = []; this.used = [];
    this.primary.respawn();
    if (this.copy) {
      const c = { positions: this.copy.positions.slice(), indices: this.copy.indices.slice(), fileName: this.copy.fileName };
      await this.primary.send(jobId => ({ type: "LOAD", jobId, src: { kind: "mesh", ...c } }), [c.positions.buffer, c.indices.buffer]);
    }
  }
}
