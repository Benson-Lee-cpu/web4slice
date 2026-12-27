import initRust, {
  rust_prepare_mesh,
  rust_slice_contour25d,
  rust_slice_solid3d,
  rust_warp_mesh,
  rust_weld_and_clean,
  rust_write_stl_single,
} from "./wasm-pkg/slicer_wasm";
import rustWasmUrl from "./wasm-pkg/slicer_wasm_bg.wasm?url";
import type { Rule } from "../core/transforms";
import type { Mesh } from "./clean";

export interface RustCoreApi {
  weldAndClean(m: Mesh): Mesh;
  prepareMesh(m: Mesh, skipWeld?: boolean): { mesh: Mesh; openEdges: number; nonManifoldEdges: number };
  warpMesh(m: Mesh, totalH: number, rules: readonly Rule[], carry: boolean, numLayers: number): { mesh: Mesh; openEdges: number; nonManifoldEdges: number };
  sliceSolid3d(m: Mesh, intervals: Float64Array): (Mesh | null)[];
  sliceContour25d(m: Mesh, totalH: number, nLayers: number, overlapMm: number, lo: number, hi: number, collinearEps: number): Mesh[];
  writeStlSingle(m: Mesh): Uint8Array;
}

let readyP: Promise<RustCoreApi> | null = null;

export function getRustCore(): Promise<RustCoreApi> {
  if (!readyP) {
    readyP = (async () => {
      if (typeof window === "undefined" && typeof self === "undefined") {
        // Node/Vitest fallback: load .wasm bytes directly from disk
        const { readFileSync } = await import("node:fs");
        const bytes = readFileSync(new URL("./wasm-pkg/slicer_wasm_bg.wasm", import.meta.url));
        await initRust({ module_or_path: bytes });
      } else {
        await initRust({ module_or_path: rustWasmUrl });
      }
      return {
        weldAndClean(m: Mesh): Mesh {
          const r = rust_weld_and_clean(m.positions, m.indices) as { positions: Float32Array; indices: Uint32Array };
          return { positions: r.positions, indices: r.indices };
        },
        prepareMesh(m: Mesh, skipWeld = false) {
          const r = rust_prepare_mesh(m.positions, m.indices, skipWeld) as {
            positions: Float32Array;
            indices: Uint32Array;
            openEdges: number;
            nonManifoldEdges: number;
          };
          return {
            mesh: { positions: r.positions, indices: r.indices },
            openEdges: r.openEdges,
            nonManifoldEdges: r.nonManifoldEdges,
          };
        },
        warpMesh(m: Mesh, totalH: number, rules: readonly Rule[], carry: boolean, numLayers: number) {
          const r = rust_warp_mesh(m.positions, m.indices, totalH, rules, carry, numLayers) as {
            positions: Float32Array;
            indices: Uint32Array;
            openEdges: number;
            nonManifoldEdges: number;
          };
          return {
            mesh: { positions: r.positions, indices: r.indices },
            openEdges: r.openEdges,
            nonManifoldEdges: r.nonManifoldEdges,
          };
        },
        sliceSolid3d(m: Mesh, intervals: Float64Array): (Mesh | null)[] {
          const arr = rust_slice_solid3d(m.positions, m.indices, intervals) as ({ positions: Float32Array; indices: Uint32Array } | null)[];
          return arr.map(item => (item ? { positions: item.positions, indices: item.indices } : null));
        },
        sliceContour25d(m: Mesh, totalH: number, nLayers: number, overlapMm: number, lo: number, hi: number, collinearEps: number): Mesh[] {
          const arr = rust_slice_contour25d(m.positions, m.indices, totalH, nLayers, overlapMm, lo, hi, collinearEps) as {
            positions: Float32Array;
            indices: Uint32Array;
          }[];
          return arr.map(item => ({ positions: item.positions, indices: item.indices }));
        },
        writeStlSingle(m: Mesh): Uint8Array {
          return rust_write_stl_single(m.positions, m.indices);
        },
      };
    })();
  }
  return readyP;
}
