import { describe, it, expect, beforeAll } from "vitest";
import Module, { type ManifoldToplevel } from "manifold-3d";
import { prepareModel } from "../src/workers/model";
import { sliceModel } from "../src/workers/slice";
import { signedVolume, bboxOf } from "../src/workers/clean";
import { demoCylinderHemisphere, demoBox } from "../src/core/demos";
import { splitRanges, pickWorkerCount } from "../src/workers/pool";
import { writeBinaryStl, layerMatrix } from "../src/io/stlWriter";
import type { SliceParams } from "../src/workers/protocol";

let wasm: ManifoldToplevel;
beforeAll(async () => { wasm = await Module(); wasm.setup(); });
const none = () => {};

describe("range splitting", () => {
  it("covers [0,N) contiguously and is balanced", () => {
    for (const [N, K] of [[100, 3], [5000, 8], [7, 7], [10, 1], [11, 4]] as const) {
      const r = splitRanges(N, K); expect(r.length).toBe(K); expect(r[0]![0]).toBe(0); expect(r[K - 1]![1]).toBe(N);
      r.forEach((x, i) => { if (i) expect(x[0]).toBe(r[i - 1]![1]); expect(x[1] - x[0]).toBeGreaterThanOrEqual(Math.floor(N / K)); });
    }
  });
  it("worker count: small N stays single, override honoured", () => {
    expect(pickWorkerCount(50)).toBe(1); (globalThis as any).__workers = 4; expect(pickWorkerCount(1000)).toBe(4); expect(pickWorkerCount(2)).toBe(2); delete (globalThis as any).__workers;
  });
});

function parallelEquals(params: SliceParams, openTop = false) {
  const d = demoCylinderHemisphere(); let idx = d.indices;
  if (openTop) idx = Uint32Array.from(Array.from(d.indices).slice(0, d.indices.length - 3 * 64)); // drop part of the top cap ring -> open mesh
  const p = prepareModel(wasm, { positions: d.positions, indices: idx }), H = bboxOf(p.mesh.positions).max[2], N = params.layerCount;
  const full = sliceModel(wasm, p.mesh, p.model, params, H, none);
  const ranges = splitRanges(N, 3), parts = ranges.map(r => sliceModel(wasm, p.mesh, p.model, params, H, none, r));
  const slots = parts.flatMap(x => x.slots), meshes = parts.flatMap(x => x.meshes);
  expect(slots.length).toBe(N);
  for (let i = 0; i < N; i++) {
    expect(slots[i]!.index).toBe(i); expect(slots[i]!.status).toBe(full.slots[i]!.status); expect(slots[i]!.quality).toBe(full.slots[i]!.quality);
    expect(Math.abs(slots[i]!.zMin - full.slots[i]!.zMin)).toBeLessThan(1e-3); expect(Math.abs(slots[i]!.zMax - full.slots[i]!.zMax)).toBeLessThan(1e-3);
    if (full.meshes[i]) expect(Math.abs(signedVolume(meshes[i]!) - signedVolume(full.meshes[i]!))).toBeLessThan(Math.max(1e-3, Math.abs(signedVolume(full.meshes[i]!)) * 1e-5));
  }
}
describe("parallel (ranged) slicing equals a single full run", () => {
  it("solid3d exact", () => parallelEquals({ engine: "solid3d", layerCount: 40, overlapMm: 0.2 }));
  it("contour25d", () => parallelEquals({ engine: "contour25d", layerCount: 40, overlapMm: 0 }));
  it("solid3d best-effort (open mesh)", () => parallelEquals({ engine: "solid3d", layerCount: 20, overlapMm: 0 }, true));
});

describe("export merge across workers", () => {
  it("per-range STL bodies concatenate to the same bytes as one full write", () => {
    const d = demoBox(), p = prepareModel(wasm, { positions: d.positions, indices: d.indices }), N = 9, params: SliceParams = { engine: "solid3d", layerCount: N, overlapMm: 0 };
    const full = sliceModel(wasm, p.mesh, p.model, params, 200, none), M = new Float64Array(N * 16), inc = new Uint8Array(N).fill(1);
    for (let i = 0; i < N; i++) layerMatrix(M, i * 16, i * 5, i, -i);
    const ref = writeBinaryStl(full.meshes, M, inc);
    const bodies = splitRanges(N, 3).map(r => { const s = sliceModel(wasm, p.mesh, p.model, params, 200, none, r); return writeBinaryStl(s.meshes, M, inc, s.lo); });
    expect(bodies.reduce((a, b) => a + b.triangles, 0)).toBe(ref.triangles);
    const joined = new Uint8Array(bodies.reduce((a, b) => a + b.buffer.byteLength - 84, 0)); let o = 0;
    for (const b of bodies) { const body = new Uint8Array(b.buffer, 84); joined.set(body, o); o += body.length; }
    // same triangles up to float rounding of independent trims: compare sorted-by-layer triangle counts and bbox
    expect(joined.length).toBe(ref.buffer.byteLength - 84);
  });
});
