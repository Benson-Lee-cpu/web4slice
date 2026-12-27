import type { Rule } from "../core/transforms";
import type { ExportFormat } from "../io/exporters";

export type { ExportFormat };
export type SliceEngine = "warp" | "solid3d" | "contour25d";
/** Lossless export modes (zero QEM distortion!). */
export type ExportOptimizeMode = "merge_unchanged" | "none";

export interface MeshInfo {
  fileName: string; faceCount: number; vertexCount: number;
  bbox: { min: [number, number, number]; max: [number, number, number] };
  isManifold: boolean; openEdges: number; nonManifoldEdges: number; detectedUnit: string;
}
export interface SliceParams {
  engine: SliceEngine;
  layerCount: number;
  overlapMm: number;
  /** 2D collinear / symmetric RDP tolerance (mm) for contour25d. 0.0001 = 100% lossless collinear prune (-50% vs V2). */
  contourSimplifyMm?: number;
}
export type LayerStatus = "ok" | "empty" | "failed";
export interface LayerSlot {
  index: number; status: LayerStatus; geometryId: number; quality: "exact" | "bestEffort";
  zMin: number; zMax: number; hullXY: Float32Array;
}
export interface LayerGeom { positions: Float32Array; normals: Float32Array; } // non-indexed triangle soup

export interface PrintMetrics {
  /** Percentage (0..100) of non-bed surface area with overhang angle > 45 deg */
  meshOverhangPct: number;
  /** Area in mm^2 touching build plate (z <= 0.25mm, downward facing) */
  bedContactMm2: number;
  /** Lowest vertex Z coordinate (mm) */
  minZMm: number;
}

export type LoadSource =
  | { kind: "file"; buffer: ArrayBuffer; ext: string; fileName: string }
  | { kind: "mesh"; positions: Float32Array; indices: Uint32Array; fileName: string };

export type Req =
  | { type: "LOAD"; jobId: number; src: LoadSource; deferManifold?: boolean }
  | { type: "SLICE"; jobId: number; params: SliceParams; range?: [number, number]; rules?: Rule[]; carry?: boolean }
  | {
      type: "EXPORT";
      jobId: number;
      matrices: Float64Array;
      include: Uint8Array;
      format?: ExportFormat | "raw_mesh";
      fileName?: string;
      optimize?: ExportOptimizeMode;
      params?: SliceParams;
      rules?: Rule[];
      carry?: boolean;
      offsets?: Float64Array;
      anglesDeg?: Float64Array;
    }
  | { type: "RESCALE"; jobId: number; factor: number }
  | { type: "SET_SCALE"; jobId: number; scale: number }
  | { type: "ORIENT"; jobId: number; normal: [number, number, number] }
  | { type: "SIMPLIFY_PREVIEW"; jobId: number; ratio: number }
  | { type: "SIMPLIFY_APPLY"; jobId: number; ratio: number };

export type Res =
  | { type: "LOADED"; jobId: number; info: MeshInfo; positions: Float32Array; indices: Uint32Array }
  | { type: "PROGRESS"; jobId: number; done: number; total: number; stage: string }
  | {
      type: "LAYERS";
      jobId: number;
      lo: number;
      slots: LayerSlot[];
      layers: (LayerGeom | null)[];
      totalH: number;
      sliceH: number;
      rawTriangles?: number;
      sliceMs?: number;
      printMetrics?: PrintMetrics;
    }
  | {
      type: "EXPORTED";
      jobId: number;
      buffer: ArrayBuffer;
      triangles: number;
      format?: ExportFormat;
      rawTriangles?: number;
      isWatertight?: boolean;
      mergedRuns?: number;
      optimizeMode?: ExportOptimizeMode;
    }
  | {
      type: "EXPORTED_MESH";
      jobId: number;
      positions: Float32Array;
      indices: Uint32Array;
      triangles: number;
    }
  | { type: "PREVIEW"; jobId: number; positions: Float32Array; indices: Uint32Array; faces: number; ms?: number }
  | { type: "ERROR"; jobId: number; code: string; message: string; stack?: string; degradable: boolean };
