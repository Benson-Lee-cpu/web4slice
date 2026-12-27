import { describe, it, expect, beforeAll } from "vitest";
import Module, { type ManifoldToplevel } from "manifold-3d";
import { readFileSync, existsSync } from "node:fs";
import { prepareModel } from "../src/workers/model";
import { sliceModel } from "../src/workers/slice";
import { bboxOf, signedVolume, type Mesh } from "../src/workers/clean";
import { demoBox, demoCylinderHemisphere, demoFrustum } from "../src/core/demos";
import { writeBinaryStl, layerMatrix } from "../src/io/stlWriter";
import { parseModel } from "../src/io/parsers";
import { computeDims } from "../src/core/dims";

let wasm: ManifoldToplevel;
beforeAll(async () => { wasm = await Module(); wasm.setup(); });
const none = () => {};
const size = (m: Mesh) => { const b = bboxOf(m.positions); return b.max.map((v, i) => +(v - b.min[i]!).toFixed(3)); };

describe("demo models", () => {
  it("dimensions match spec 2.3, manifold, positive volume", () => {
    const exp: Record<string, number[]> = { cyl: [40, 40, 280], box: [40, 40, 200], fru: [100, 100, 80] };
    for (const [k, d] of [["cyl", demoCylinderHemisphere()], ["box", demoBox()], ["fru", demoFrustum()]] as const) {
      const p = prepareModel(wasm, { positions: d.positions, indices: d.indices });
      expect(p.model, k).not.toBeNull();
      const s = size(p.mesh);
      expect(Math.abs(s[0]! - exp[k]![0]!)).toBeLessThan(0.2); expect(Math.abs(s[1]! - exp[k]![1]!)).toBeLessThan(0.2);
      expect(Math.abs(s[2]! - exp[k]![2]!)).toBeLessThan(1e-3);
      expect(signedVolume(p.mesh)).toBeGreaterThan(0);
    }
  });
});

describe("solid3d exact path", () => {
  it("every layer is manifold, volumes sum to the original, no empty slots", () => {
    const d = demoCylinderHemisphere(), p = prepareModel(wasm, { positions: d.positions, indices: d.indices });
    const N = 37, r = sliceModel(wasm, p.mesh, p.model, { engine: "solid3d", layerCount: N, overlapMm: 0 }, 280, none);
    expect(r.slots.length).toBe(N);
    let vol = 0;
    r.slots.forEach((s, i) => { expect(s.status).toBe("ok"); expect(s.index).toBe(i); vol += signedVolume(r.meshes[i]!); });
    expect(Math.abs(vol - signedVolume(p.mesh)) / signedVolume(p.mesh)).toBeLessThan(1e-4);
    r.meshes.forEach(m => { const q = new wasm.Manifold(new wasm.Mesh({ numProp: 3, vertProperties: m!.positions, triVerts: m!.indices })); expect(q.status()).toBe("NoError"); });
  });
  it("overlap extends layers upward only", () => {
    const d = demoBox(), p = prepareModel(wasm, { positions: d.positions, indices: d.indices });
    const r = sliceModel(wasm, p.mesh, p.model, { engine: "solid3d", layerCount: 10, overlapMm: 0.5 }, 200, none);
    r.slots.forEach((s, i) => { expect(s.zMin).toBeCloseTo(i * 20, 3); expect(s.zMax).toBeCloseTo(Math.min(200, (i + 1) * 20 + 0.5), 3); });
  });
  it("gap in Z keeps empty slots so layer indices do not shift", () => {
    // two boxes: z 0..10 and z 90..100 (gap in between)
    const box = (z0: number, z1: number, off: number) => [
      -5, -5, z0, 5, -5, z0, 5, 5, z0, -5, 5, z0, -5, -5, z1, 5, -5, z1, 5, 5, z1, -5, 5, z1].map(v => v);
    const f = [0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7, 0, 1, 5, 0, 5, 4, 1, 2, 6, 1, 6, 5, 2, 3, 7, 2, 7, 6, 3, 0, 4, 3, 4, 7];
    const pos = Float32Array.from([...box(0, 10, 0), ...box(90, 100, 0)]), idx = Uint32Array.from([...f, ...f.map(i => i + 8)]);
    const p = prepareModel(wasm, { positions: pos, indices: idx });
    const r = sliceModel(wasm, p.mesh, p.model, { engine: "solid3d", layerCount: 10, overlapMm: 0 }, 100, none);
    expect(r.slots.map(s => s.status)).toEqual(["ok", ...Array(8).fill("empty"), "ok"]);
    expect(r.slots.map(s => s.index)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  });
});

describe("contour25d", () => {
  it("manifold path: N layers of height sh+overlap placed at i*sh", () => {
    const d = demoBox(), p = prepareModel(wasm, { positions: d.positions, indices: d.indices });
    const r = sliceModel(wasm, p.mesh, p.model, { engine: "contour25d", layerCount: 8, overlapMm: 0.2 }, 200, none);
    r.slots.forEach((s, i) => { expect(s.status).toBe("ok"); expect(s.zMin).toBeCloseTo(i * 25, 3); expect(s.zMax).toBeCloseTo(i * 25 + 25.2, 3); });
  });
  it("robust path handles an open (non-manifold) mesh", () => {
    const d = demoBox(); // drop the top cap (2 triangles) -> open mesh
    const idx = Uint32Array.from(Array.from(d.indices).filter((_, i) => i < 6 || i >= 12));
    const p = prepareModel(wasm, { positions: d.positions, indices: idx });
    expect(p.model).toBeNull(); expect(p.stats.openEdges).toBeGreaterThan(0);
    const r = sliceModel(wasm, p.mesh, p.model, { engine: "contour25d", layerCount: 5, overlapMm: 0 }, 200, none);
    r.slots.forEach(s => expect(s.status).toBe("ok"));
    r.slots.forEach((_, i) => expect(Math.abs(signedVolume(r.meshes[i]!) - 40 * 40 * 40)).toBeLessThan(1));
  });
});

describe("solid3d best-effort path", () => {
  it("open mesh: every layer ok, flagged bestEffort, near-correct volume, caps present", () => {
    const d = demoBox(), idx = Uint32Array.from(Array.from(d.indices).filter((_, i) => i < 6 || i >= 12)); // top cap removed
    const p = prepareModel(wasm, { positions: d.positions, indices: idx }); expect(p.model).toBeNull();
    const r = sliceModel(wasm, p.mesh, p.model, { engine: "solid3d", layerCount: 5, overlapMm: 0 }, 200, none);
    r.slots.forEach((s, i) => {
      expect(s.status).toBe("ok"); expect(s.quality).toBe("bestEffort");
      expect(s.zMin).toBeCloseTo(i * 40, 3); expect(s.zMax).toBeCloseTo((i + 1) * 40, 3);
      expect(Math.abs(signedVolume(r.meshes[i]!) - 40 * 40 * 40)).toBeLessThan(5);
    });
  });
  it("overlap extends upward on the best-effort path too", () => {
    const d = demoBox(), idx = Uint32Array.from(Array.from(d.indices).filter((_, i) => i < 6 || i >= 12));
    const p = prepareModel(wasm, { positions: d.positions, indices: idx });
    const r = sliceModel(wasm, p.mesh, p.model, { engine: "solid3d", layerCount: 5, overlapMm: 0.5 }, 200, none);
    expect(r.slots[1]!.zMax).toBeCloseTo(80.5, 3); expect(r.slots[4]!.zMax).toBeCloseTo(200, 3);
  });
  it("two overlapping shells do not throw and keep all slots", () => {
    const d = demoBox(), n = d.positions.length / 3, pos = new Float32Array(d.positions.length * 2), idx = new Uint32Array(d.indices.length * 2);
    pos.set(d.positions); for (let i = 0; i < d.positions.length; i += 3) { pos[d.positions.length + i] = d.positions[i]! + 10; pos[d.positions.length + i + 1] = d.positions[i + 1]!; pos[d.positions.length + i + 2] = d.positions[i + 2]! + 30; }
    idx.set(d.indices); d.indices.forEach((v, i) => (idx[d.indices.length + i] = v + n));
    const p = prepareModel(wasm, { positions: pos, indices: idx });
    const r = sliceModel(wasm, p.mesh, p.model, { engine: "solid3d", layerCount: 8, overlapMm: 0 }, bboxOf(p.mesh.positions).max[2], none);
    expect(r.slots.length).toBe(8); expect(r.slots.filter(s => s.status === "failed").length).toBe(0);
  });
});

describe("binary STL writer", () => {
  it("round-trips triangle count and transformed bbox equals computeDims", () => {
    const d = demoBox(), p = prepareModel(wasm, { positions: d.positions, indices: d.indices });
    const N = 6, r = sliceModel(wasm, p.mesh, p.model, { engine: "solid3d", layerCount: N, overlapMm: 0 }, 200, none);
    const off = new Float64Array(N * 2), ang = new Float64Array(N), M = new Float64Array(N * 16);
    for (let i = 0; i < N; i++) { off[i * 2] = i * 3.3; off[i * 2 + 1] = -i; ang[i] = i * 7; layerMatrix(M, i * 16, ang[i]!, off[i * 2]!, off[i * 2 + 1]!); }
    const { buffer, triangles } = writeBinaryStl(r.meshes, M, new Uint8Array(N).fill(1));
    expect(buffer.byteLength).toBe(84 + triangles * 50);
    const parsed = parseModel(new Uint8Array(buffer), "stl");
    expect(parsed.indices.length / 3).toBe(triangles);
    const b = bboxOf(parsed.positions), dm = computeDims(r.slots.map(s => ({ ok: true, zMin: s.zMin, zMax: s.zMax, hullXY: s.hullXY })), off, ang)!;
    for (let k = 0; k < 3; k++) { expect(Math.abs(b.min[k]! - dm.min[k]!)).toBeLessThan(1e-3); expect(Math.abs(b.max[k]! - dm.max[k]!)).toBeLessThan(1e-3); }
  });
});

describe("fixtures", () => {
  // Real-file regression: skipped (not failed) when the sample is not in the repo.
  const bambu = new URL("./fixtures/gay big body.3mf", import.meta.url);
  it.skipIf(!existsSync(bambu))("Bambu 3MF loads and cleans", () => {
    const m = parseModel(new Uint8Array(readFileSync(bambu)), "3mf");
    const p = prepareModel(wasm, { positions: m.positions, indices: m.indices });
    expect(p.mesh.indices.length).toBeGreaterThan(0);
    expect(bboxOf(p.mesh.positions).min[2]).toBeCloseTo(0, 5);
  });
});
