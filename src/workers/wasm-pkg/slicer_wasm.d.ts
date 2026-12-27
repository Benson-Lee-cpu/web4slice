/* tslint:disable */
/* eslint-disable */

export function init_panic_hook(): void;

/**
 * Single-pass Rust mesh preparation: weld + outward orient + XY-center/Z=0 normalize + edge stats.
 * Replaces 8,000+ ms of JS Map string hashing on 1.68M-triangle models with ~200 ms Rust execution.
 */
export function rust_prepare_mesh(positions: Float32Array | number[], indices: Uint32Array | number[], skip_weld: boolean): any;

/**
 * Exact Rust collinear-free 2.5D slicer for layer range `[lo, hi)`.
 */
export function rust_slice_contour25d(positions: Float32Array | number[], indices: Uint32Array | number[], total_h: number, n_layers: number, overlap_mm: number, lo: number, hi: number, collinear_eps: number): Array<any>;

/**
 * Exact Rust quad-aware solid3d slicer for explicit flat `[z0_0, z1_0, z0_1, z1_1, ...]` intervals.
 * Returns JS Array of `{ positions, indices } | null` (null means non-watertight -> caller can fallback to Manifold).
 */
export function rust_slice_solid3d(positions: Float32Array | number[], indices: Uint32Array | number[], z_intervals: Float64Array | number[]): Array<any>;

/**
 * Quad-aware O(M) continuous volume-preserving spatial warp (zero caps, minimal triangles).
 */
export function rust_warp_mesh(positions: Float32Array | number[], indices: Uint32Array | number[], total_h: number, rules_js: any, carry: boolean, num_layers: number): any;

/**
 * Fast 27-neighbor Rust spatial weld + degenerate face cleanup.
 */
export function rust_weld_and_clean(positions: Float32Array | number[], indices: Uint32Array | number[]): any;

/**
 * Fast Rust Binary STL writer for a single already-transformed mesh.
 */
export function rust_write_stl_single(positions: Float32Array | number[], indices: Uint32Array | number[]): Uint8Array;

export type InitInput = RequestInfo | URL | Response | BufferSource | WebAssembly.Module;

export interface InitOutput {
    readonly memory: WebAssembly.Memory;
    readonly init_panic_hook: () => void;
    readonly rust_prepare_mesh: (a: number, b: number, c: number, d: number, e: number) => any;
    readonly rust_slice_contour25d: (a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number, i: number, j: number) => any;
    readonly rust_slice_solid3d: (a: number, b: number, c: number, d: number, e: number, f: number) => any;
    readonly rust_warp_mesh: (a: number, b: number, c: number, d: number, e: number, f: any, g: number, h: number) => [number, number, number];
    readonly rust_weld_and_clean: (a: number, b: number, c: number, d: number) => any;
    readonly rust_write_stl_single: (a: number, b: number, c: number, d: number) => any;
    readonly __wbindgen_malloc: (a: number, b: number) => number;
    readonly __wbindgen_realloc: (a: number, b: number, c: number, d: number) => number;
    readonly __wbindgen_free: (a: number, b: number, c: number) => void;
    readonly __wbindgen_exn_store: (a: number) => void;
    readonly __externref_table_alloc: () => number;
    readonly __wbindgen_externrefs: WebAssembly.Table;
    readonly __externref_table_dealloc: (a: number) => void;
    readonly __wbindgen_start: () => void;
}

export type SyncInitInput = BufferSource | WebAssembly.Module;

/**
 * Instantiates the given `module`, which can either be bytes or
 * a precompiled `WebAssembly.Module`.
 *
 * @param {{ module: SyncInitInput }} module - Passing `SyncInitInput` directly is deprecated.
 *
 * @returns {InitOutput}
 */
export function initSync(module: { module: SyncInitInput } | SyncInitInput): InitOutput;

/**
 * If `module_or_path` is {RequestInfo} or {URL}, makes a request and
 * for everything else, calls `WebAssembly.instantiate` directly.
 *
 * @param {{ module_or_path: InitInput | Promise<InitInput> }} module_or_path - Passing `InitInput` directly is deprecated.
 *
 * @returns {Promise<InitOutput>}
 */
export default function __wbg_init (module_or_path?: { module_or_path: InitInput | Promise<InitInput> } | InitInput | Promise<InitInput>): Promise<InitOutput>;
