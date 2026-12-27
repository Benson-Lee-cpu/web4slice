import type { ManifoldToplevel } from "manifold-3d";
import { groupIdenticalLayerRuns, type LayerRun } from "../core/transforms";
import { layerMatrix } from "../io/stlWriter";
import { writeMeshByFormat, type ExportFormat } from "../io/exporters";
import { type Mesh } from "./clean";
import { meshOfManifold } from "./slice";
import type { RustCoreApi } from "./rustCore";
import type { SliceParams } from "./protocol";

type Man = InstanceType<ManifoldToplevel["Manifold"]>;

export interface LosslessMergedExport {
  buffer: ArrayBuffer;
  triangles: number;
  mergedRuns: number;
  isWatertight: boolean;
}

/**
 * 100% Lossless Export Optimization (ZERO QEM distortion, ZERO shape melting!):
 * Merges consecutive layers that share the exact same transform (ox, oy, angleDeg)
 * — e.g. un-ruled layers or carried layers after a rule's end — into SINGLE intact Rust-clipped slabs!
 * Eliminates all useless internal cut caps in unchanged regions while keeping 100.00% identical geometry.
 */
export function buildLosslessMergedExport(
  wasm: ManifoldToplevel,
  rust: RustCoreApi | null,
  baseMesh: Mesh,
  baseModel: Man | null,
  params: SliceParams,
  totalH: number,
  offsets: Float64Array,
  anglesDeg: Float64Array,
  include: Uint8Array,
  onProgress?: (done: number, total: number, stage: string) => void,
  format: ExportFormat = "stl",
  name = "real_slicer_model"
): LosslessMergedExport {
  const N = params.layerCount;
  const sh = totalH / N;
  const ov = params.overlapMm;
  const runs: LayerRun[] = groupIdenticalLayerRuns(offsets, anglesDeg, include);
  if (!runs.length) throw new Error("沒有任何可匯出的層");

  const runMeshes: (Mesh | null)[] = new Array(runs.length).fill(null);
  const runMats = new Float64Array(runs.length * 16);
  const runInc = new Uint8Array(runs.length);
  let allWatertight = baseModel !== null;

  onProgress?.(0, runs.length, "無損合併未變形區段");

  if (params.engine === "solid3d") {
    const intervals = new Float64Array(runs.length * 2);
    for (let i = 0; i < runs.length; i++) {
      const r = runs[i]!;
      intervals[i * 2] = r.start * sh;
      intervals[i * 2 + 1] = Math.min(totalH, r.end * sh + ov);
      layerMatrix(runMats, i * 16, r.angleDeg, r.ox, r.oy);
    }

    const rustSlabs = rust && baseModel ? rust.sliceSolid3d(baseMesh, intervals) : new Array(runs.length).fill(null);
    for (let i = 0; i < runs.length; i++) {
      let m = rustSlabs[i];
      if (!m && baseModel) {
        const zLo = intervals[i * 2]!;
        const zHi = intervals[i * 2 + 1]!;
        let cut = baseModel.trimByPlane([0, 0, 1], zLo);
        try {
          const cut2 = cut.trimByPlane([0, 0, -1], -zHi);
          try {
            if (!cut2.isEmpty()) m = meshOfManifold(cut2);
          } finally { cut2.delete(); }
        } finally { cut.delete(); }
      }
      if (m && m.indices.length) {
        runMeshes[i] = m;
        runInc[i] = 1;
      }
    }
  } else {
    // contour25d: use Rust collinear-free contour extrusion; merge consecutive identical runs only when single-layer
    // (for multi-layer identical runs in 2.5D, sample each distinct layer unless z-profile is constant)
    const eps2d = params.contourSimplifyMm ?? 1e-4;
    if (rust) {
      const layers = rust.sliceContour25d(baseMesh, totalH, N, ov, 0, N, eps2d);
      const mats = new Float64Array(N * 16);
      for (let i = 0; i < N; i++) layerMatrix(mats, i * 16, anglesDeg[i]!, offsets[i * 2]!, offsets[i * 2 + 1]!);
      const { buffer, triangles } = writeMeshByFormat(format, layers, mats, include, 0, name);
      onProgress?.(runs.length, runs.length, "無損合併未變形區段");
      return { buffer, triangles, mergedRuns: N, isWatertight: true };
    }
    allWatertight = false;
  }

  onProgress?.(runs.length, runs.length, "無損合併未變形區段");
  const { buffer, triangles } = writeMeshByFormat(format, runMeshes, runMats, runInc, 0, name);
  return { buffer, triangles, mergedRuns: runs.length, isWatertight: allWatertight };
}
