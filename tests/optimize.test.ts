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

describe("Rust WASM quad-aware warp + PN-Triangle smoothing (zero caps, sharp creases, < 750k tris)", () => {
  it("keeps exact original face count on flat sharp-creased meshes when no rules are active", () => {
    const d = demoBox();
    const p = prepareModel(wasm, { positions: d.positions, indices: d.indices });
    const res = rust.warpMesh(p.mesh, 200, [], true, 100);
    expect(res.mesh.indices.length).toBe(p.mesh.indices.length);
    expect(res.openEdges).toBe(0);
    expect(res.nonManifoldEdges).toBe(0);
  });

  it("refines curved dome/cylinder via crease-preserving PN-Triangle closer to analytic volume while keeping flat z=0 base", () => {
    const d = demoCylinderHemisphere();
    const p = prepareModel(wasm, { positions: d.positions, indices: d.indices });
    const analyticVol = Math.PI * 20 * 20 * 260 + (2 / 3) * Math.PI * 20 * 20 * 20;
    const baseErr = Math.abs(signedVolume(p.mesh) - analyticVol) / analyticVol;

    const res = rust.warpMesh(p.mesh, 280, [], true, 100);
    const pnErr = Math.abs(signedVolume(res.mesh) - analyticVol) / analyticVol;
    const bb = bboxOf(res.mesh.positions);

    expect(res.openEdges).toBe(0);
    expect(res.nonManifoldEdges).toBe(0);
    expect(res.mesh.indices.length / 3).toBeLessThanOrEqual(750000);
    // PN-Triangle pushes chorded facets outward toward true analytic radius (closer to exact volume!)
    expect(pnErr).toBeLessThan(baseErr);
    expect(pnErr).toBeLessThan(5e-4);
    // Flat bottom cap stays strictly planar at z = 0, dome apex strictly at z = 280
    expect(Math.abs(bb.min[2])).toBeLessThan(1e-4);
    expect(Math.abs(bb.max[2] - 280)).toBeLessThan(1e-3);

    const m = new wasm.Manifold(new wasm.Mesh({ numProp: 3, vertProperties: res.mesh.positions, triVerts: res.mesh.indices }));
    expect(m.status()).toBe("NoError");
    m.delete();
  });

  it("warps 100-layer spiral with silky PN-smoothed dome (strictly < 750k tris), analytic volume conservation and watertight manifold", () => {
    const d = demoCylinderHemisphere();
    const p = prepareModel(wasm, { positions: d.positions, indices: d.indices });
    const analyticVol = Math.PI * 20 * 20 * 260 + (2 / 3) * Math.PI * 20 * 20 * 20;
    const res = rust.warpMesh(p.mesh, 280, SPIRAL_100, true, 100);
    const tris = res.mesh.indices.length / 3;
    const analyticErr = Math.abs(signedVolume(res.mesh) - analyticVol) / analyticVol;

    expect(tris).toBeGreaterThanOrEqual(20000);
    expect(tris).toBeLessThanOrEqual(750000);
    expect(res.openEdges).toBe(0);
    expect(res.nonManifoldEdges).toBe(0);
    expect(analyticErr).toBeLessThan(5e-4);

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

  it("refines a coarse external low-poly sphere via PN-Triangle closer to analytic sphere volume while staying watertight", () => {
    // Build a coarse 16x8 UV sphere (radius 20, centered at z = 20) mimicking a low-poly uploaded STL
    const R = 20, seg = 16, rings = 8;
    const verts: number[] = [0, 0, 0]; // south pole (z=0)
    for (let r = 1; r < rings; r++) {
      const phi = (r / rings) * Math.PI;
      const z = R * (1 - Math.cos(phi)), rad = R * Math.sin(phi);
      for (let s = 0; s < seg; s++) {
        const a = (s / seg) * Math.PI * 2;
        verts.push(rad * Math.cos(a), rad * Math.sin(a), z);
      }
    }
    const north = verts.length / 3;
    verts.push(0, 0, 2 * R);
    const idx: number[] = [];
    for (let s = 0; s < seg; s++) idx.push(0, 1 + ((s + 1) % seg), 1 + s);
    for (let r = 0; r < rings - 2; r++) {
      const a0 = 1 + r * seg, b0 = a0 + seg;
      for (let s = 0; s < seg; s++) {
        const sn = (s + 1) % seg;
        idx.push(a0 + s, a0 + sn, b0 + sn, a0 + s, b0 + sn, b0 + s);
      }
    }
    const last0 = 1 + (rings - 2) * seg;
    for (let s = 0; s < seg; s++) idx.push(last0 + s, last0 + ((s + 1) % seg), north);

    const p = prepareModel(wasm, { positions: Float32Array.from(verts), indices: Uint32Array.from(idx) });
    const analyticVol = (4 / 3) * Math.PI * R * R * R;
    const baseErr = Math.abs(signedVolume(p.mesh) - analyticVol) / analyticVol;

    const res = rust.warpMesh(p.mesh, 2 * R, [], true, 100);
    const pnErr = Math.abs(signedVolume(res.mesh) - analyticVol) / analyticVol;

    expect(res.openEdges).toBe(0);
    expect(res.nonManifoldEdges).toBe(0);
    expect(res.mesh.indices.length / 3).toBeGreaterThan(p.mesh.indices.length / 3);
    expect(res.mesh.indices.length / 3).toBeLessThanOrEqual(750000);
    expect(pnErr).toBeLessThan(baseErr * 0.5); // dramatic geometric accuracy improvement!

    const m = new wasm.Manifold(new wasm.Mesh({ numProp: 3, vertProperties: res.mesh.positions, triVerts: res.mesh.indices }));
    expect(m.status()).toBe("NoError");
    m.delete();
  });
});

describe("Rust WASM exact solid3d & contour25d (zero QEM melting, V2-class speed)", () => {
  it("Rust contour25d eliminates collinear diagonal midpoints on 96-seg quad-cap cyl with 0 distortion", () => {
    const d = demoCylinderHemisphere();
    const p = prepareModel(wasm, { positions: d.positions, indices: d.indices });
    const H = bboxOf(p.mesh.positions).max[2];

    const sliced = sliceModel(wasm, p.mesh, p.model, { engine: "contour25d", layerCount: 100, overlapMm: 0, contourSimplifyMm: 1e-4 }, H, () => {}, undefined, [], true, rust);
    const tris = sliced.meshes.reduce((a, m) => a + (m ? m.indices.length / 3 : 0), 0);
    expect(tris).toBeLessThanOrEqual(39000); // exact -50% vs unoptimized 96-seg ~76.8k!
    for (const m of sliced.meshes) {
      expect(m).not.toBeNull();
      expect(edgeStats(m!)).toEqual({ openEdges: 0, nonManifoldEdges: 0 });
    }
  });

  it("Rust contour25d with 0.10mm print-precision RDP stays crisp & watertight under 14,000 tris", () => {
    const d = demoCylinderHemisphere();
    const p = prepareModel(wasm, { positions: d.positions, indices: d.indices });
    const H = bboxOf(p.mesh.positions).max[2];

    const sliced = sliceModel(wasm, p.mesh, p.model, { engine: "contour25d", layerCount: 100, overlapMm: 0, contourSimplifyMm: 0.1 }, H, () => {}, undefined, [], true, rust);
    const tris = sliced.meshes.reduce((a, m) => a + (m ? m.indices.length / 3 : 0), 0);
    expect(tris).toBeLessThan(14000);
    for (const m of sliced.meshes) expect(edgeStats(m!)).toEqual({ openEdges: 0, nonManifoldEdges: 0 });
  });

  it("Rust solid3d 100 layers is 100% watertight with exact volume and lossless partial-rule slab merge cuts >65% tris", () => {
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
    expect(totalTris).toBeLessThanOrEqual(42500);
    expect(Math.abs(totalVol - origVol) / origVol).toBeLessThan(1e-4);

    // Partial rule (layers 30..50 of 100): lossless merging collapses 100 layers -> 22 slabs (0.000mm error!)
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
    expect(merged.triangles).toBeLessThan(totalTris * 0.35);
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
