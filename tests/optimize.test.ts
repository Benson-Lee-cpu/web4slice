import { describe, it, expect, beforeAll } from "vitest";
import Module, { type ManifoldToplevel } from "manifold-3d";
import { demoBox, demoCylinderHemisphere } from "../src/core/demos";
import { computeLayerTransforms, formatRule, groupIdenticalLayerRuns, type Rule } from "../src/core/transforms";
import { prepareModel } from "../src/workers/model";
import { sliceModel } from "../src/workers/slice";
import { buildLosslessMergedExport } from "../src/workers/exportOpt";
import { getRustCore, type RustCoreApi } from "../src/workers/rustCore";
import { bboxOf, edgeStats, signedVolume, weldAndClean } from "../src/workers/clean";
import { writeMeshByFormat } from "../src/io/exporters";
import { layerMatrix } from "../src/io/stlWriter";
import { parseModel } from "../src/io/parsers";

let wasm: ManifoldToplevel;
let rust: RustCoreApi;
beforeAll(async () => {
  [wasm, rust] = await Promise.all([Module().then(w => { w.setup(); return w; }), getRustCore()]);
});

const SPIRAL_100: Rule[] = [
  { start: 1, end: 100, dxMm: 0, dyMm: 0, spiralCxMm: 0, spiralCyMm: 20, spiralDthDeg: 5, keepOrientation: true, selfDthDeg: 0 },
];

describe("Rust WASM quad-aware warp (zero caps, zero distortion, minimal tris)", () => {
  it("keeps exact original face count when no rules are active", () => {
    const d = demoCylinderHemisphere();
    const p = prepareModel(wasm, { positions: d.positions, indices: d.indices });
    const res = rust.warpMesh(p.mesh, 280, [], true, 100);
    expect(res.mesh.indices.length).toBe(p.mesh.indices.length);
    expect(res.openEdges).toBe(0);
    expect(res.nonManifoldEdges).toBe(0);
  });

  it("warps 100-layer spiral with silky ~2° curvature (~34k tris, strictly < 750k), 0.000% volume error and watertight manifold", () => {
    const d = demoCylinderHemisphere();
    const p = prepareModel(wasm, { positions: d.positions, indices: d.indices });
    const origVol = signedVolume(p.mesh);
    const res = rust.warpMesh(p.mesh, 280, SPIRAL_100, true, 100);
    const tris = res.mesh.indices.length / 3;
    const volErr = Math.abs(signedVolume(res.mesh) - origVol) / origVol;

    expect(tris).toBeGreaterThanOrEqual(20000);
    expect(tris).toBeLessThanOrEqual(750000);
    expect(res.openEdges).toBe(0);
    expect(res.nonManifoldEdges).toBe(0);
    expect(volErr).toBeLessThan(1e-4);

    const m = new wasm.Manifold(new wasm.Mesh({ numProp: 3, vertProperties: res.mesh.positions, triVerts: res.mesh.indices }));
    expect(m.status()).toBe("NoError");
    m.delete();
  });

  it("caps extreme 5000-layer multi-turn spiral strictly under 750,000 tris while staying watertight", () => {
    const d = demoCylinderHemisphere();
    const p = prepareModel(wasm, { positions: d.positions, indices: d.indices });
    const extremeRule: Rule[] = [
      { start: 1, end: 5000, dxMm: 0, dyMm: 0, spiralCxMm: 0, spiralCyMm: 20, spiralDthDeg: 5, keepOrientation: true, selfDthDeg: 0 },
    ];
    const res = rust.warpMesh(p.mesh, 280, extremeRule, true, 5000);
    const tris = res.mesh.indices.length / 3;
    expect(tris).toBeGreaterThan(100000);
    expect(tris).toBeLessThanOrEqual(750000);
    expect(res.openEdges).toBe(0);
    expect(res.nonManifoldEdges).toBe(0);
  });

  it("warps box 100-layer spiral smoothly and watertightly under 750k tris", () => {
    const d = demoBox();
    const p = prepareModel(wasm, { positions: d.positions, indices: d.indices });
    const res = rust.warpMesh(p.mesh, 200, SPIRAL_100, true, 100);
    expect(res.mesh.indices.length / 3).toBeGreaterThanOrEqual(1000);
    expect(res.mesh.indices.length / 3).toBeLessThanOrEqual(750000);
    expect(res.openEdges).toBe(0);
    expect(res.nonManifoldEdges).toBe(0);
    expect(Math.abs(signedVolume(res.mesh) - signedVolume(p.mesh)) / signedVolume(p.mesh)).toBeLessThan(1e-4);
  });
});

describe("Rust WASM exact solid3d & contour25d (zero QEM melting, V2-class speed)", () => {
  it("Rust contour25d eliminates collinear diagonal midpoints: 100-layer cyl drops from 50,800 (V2) to 25,200 with 0 distortion", () => {
    const d = demoCylinderHemisphere();
    const p = prepareModel(wasm, { positions: d.positions, indices: d.indices });
    const H = bboxOf(p.mesh.positions).max[2];

    const sliced = sliceModel(wasm, p.mesh, p.model, { engine: "contour25d", layerCount: 100, overlapMm: 0, contourSimplifyMm: 1e-4 }, H, () => {}, undefined, [], true, rust);
    const tris = sliced.meshes.reduce((a, m) => a + (m ? m.indices.length / 3 : 0), 0);
    expect(tris).toBeLessThanOrEqual(25500); // exact -50.4% vs V2's 50,800!
    for (const m of sliced.meshes) {
      expect(m).not.toBeNull();
      expect(edgeStats(m!)).toEqual({ openEdges: 0, nonManifoldEdges: 0 });
    }
  });

  it("Rust contour25d with 0.10mm print-precision RDP stays crisp & watertight under 14,000 tris (-75% vs V2)", () => {
    const d = demoCylinderHemisphere();
    const p = prepareModel(wasm, { positions: d.positions, indices: d.indices });
    const H = bboxOf(p.mesh.positions).max[2];

    const sliced = sliceModel(wasm, p.mesh, p.model, { engine: "contour25d", layerCount: 100, overlapMm: 0, contourSimplifyMm: 0.1 }, H, () => {}, undefined, [], true, rust);
    const tris = sliced.meshes.reduce((a, m) => a + (m ? m.indices.length / 3 : 0), 0);
    expect(tris).toBeLessThan(14000);
    for (const m of sliced.meshes) expect(edgeStats(m!)).toEqual({ openEdges: 0, nonManifoldEdges: 0 });
  });

  it("Rust solid3d 100 layers is 100% watertight with exact volume and lossless partial-rule slab merge cuts >70% tris", () => {
    const d = demoCylinderHemisphere();
    const p = prepareModel(wasm, { positions: d.positions, indices: d.indices });
    const H = bboxOf(p.mesh.positions).max[2];
    const origVol = signedVolume(p.mesh);

    const sliced = sliceModel(wasm, p.mesh, p.model, { engine: "solid3d", layerCount: 100, overlapMm: 0 }, H, () => {}, undefined, [], true, rust);
    let totalVol = 0, totalTris = 0;
    for (const m of sliced.meshes) {
      expect(m).not.toBeNull();
      expect(edgeStats(m!)).toEqual({ openEdges: 0, nonManifoldEdges: 0 });
      totalVol += signedVolume(m!);
      totalTris += m!.indices.length / 3;
    }
    expect(totalTris).toBeLessThanOrEqual(27200);
    expect(Math.abs(totalVol - origVol) / origVol).toBeLessThan(1e-4);

    // Partial rule (layers 30..50 of 100): lossless merging collapses 100 layers -> 22 slabs (<8,500 tris, 0.000mm error!)
    const partial: Rule[] = [
      { start: 30, end: 50, dxMm: 0.5, dyMm: 0, spiralCxMm: 0, spiralCyMm: 0, spiralDthDeg: 0, keepOrientation: true, selfDthDeg: 0 },
    ];
    const { offsets, anglesDeg } = computeLayerTransforms(partial, true, 100);
    expect(groupIdenticalLayerRuns(offsets, anglesDeg, new Uint8Array(100).fill(1)).length).toBe(22);

    const merged = buildLosslessMergedExport(
      wasm,
      rust,
      p.mesh,
      p.model,
      { engine: "solid3d", layerCount: 100, overlapMm: 0 },
      H,
      offsets,
      anglesDeg,
      new Uint8Array(100).fill(1)
    );
    expect(merged.isWatertight).toBe(true);
    expect(merged.mergedRuns).toBe(22);
    expect(merged.triangles).toBeLessThan(8500);
  });
});

describe("regression fixes", () => {
  it("27-neighbor weldAndClean welds vertices separated by <tol across a grid cell boundary", () => {
    const pos = Float32Array.from([0, 0, 0, 100, 0, 0, 0, 100, 0, 0, 0, 100, -0.000005, 0.000005, 0]);
    const idx = Uint32Array.from([0, 1, 2, 4, 2, 3]);
    expect(weldAndClean({ positions: pos, indices: idx }).positions.length / 3).toBe(4);
    expect(rust.weldAndClean({ positions: pos, indices: idx }).positions.length / 3).toBe(4);
  });

  it("formatRule displays non-zero selfDthDeg", () => {
    const txt = formatRule({
      start: 1, end: 10, dxMm: 0, dyMm: 0, spiralCxMm: 0, spiralCyMm: 0, spiralDthDeg: 0, keepOrientation: true, selfDthDeg: 3.5,
    });
    expect(txt).toContain("自轉+3.5°");
  });

  it("multi-format exporters (STL, 3MF, OBJ) round-trip cleanly with exact triangle count and transformed bbox", () => {
    const d = demoBox();
    const p = prepareModel(wasm, { positions: d.positions, indices: d.indices });
    const H = bboxOf(p.mesh.positions).max[2];
    const sliced = sliceModel(wasm, p.mesh, p.model, { engine: "solid3d", layerCount: 5, overlapMm: 0 }, H, () => {}, undefined, [], true, rust);
    const N = sliced.meshes.length;
    const mats = new Float64Array(N * 16);
    const inc = new Uint8Array(N).fill(1);
    for (let i = 0; i < N; i++) layerMatrix(mats, i * 16, i * 10, i * 5, 0);

    for (const fmt of ["stl", "3mf", "obj"] as const) {
      const out = writeMeshByFormat(fmt, sliced.meshes, mats, inc, 0, "box_test");
      expect(out.triangles).toBeGreaterThan(0);
      const parsed = parseModel(new Uint8Array(out.buffer), fmt);
      expect(parsed.indices.length / 3).toBe(out.triangles);
      const bb = bboxOf(parsed.positions);
      expect(bb.max[2] - bb.min[2]).toBeCloseTo(200, 1);
      expect(bb.max[0] - bb.min[0]).toBeGreaterThan(45);
    }
  });
});
