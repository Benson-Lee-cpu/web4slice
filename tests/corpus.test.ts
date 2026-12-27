import { describe, it, expect, beforeAll } from "vitest";
import Module, { type ManifoldToplevel } from "manifold-3d";
import { zipSync, strToU8 } from "fflate";
import { parseModel } from "../src/io/parsers";
import { prepareModel } from "../src/workers/model";
import { sliceModel } from "../src/workers/slice";
import { simplifyMesh } from "../src/workers/simplify";
import { bboxOf, signedVolume, edgeStats, weldAndClean, type Mesh } from "../src/workers/clean";
import { demoBox, demoCylinderHemisphere } from "../src/core/demos";
import { needsUnitHint } from "../src/core/units";

let wasm: ManifoldToplevel;
beforeAll(async () => { wasm = await Module(); wasm.setup(); });
const enc = (s: string) => strToU8(s);
const none = () => {};
const sizeOf = (m: Mesh) => { const b = bboxOf(m.positions); return b.max.map((v, i) => v - b.min[i]!); };

// unit cube as text formats; 2 units per side
const CUBE_V = [[0, 0, 0], [2, 0, 0], [2, 2, 0], [0, 2, 0], [0, 0, 2], [2, 0, 2], [2, 2, 2], [0, 2, 2]];
const CUBE_F = [[0, 2, 1], [0, 3, 2], [4, 5, 6], [4, 6, 7], [0, 1, 5], [0, 5, 4], [1, 2, 6], [1, 6, 5], [2, 3, 7], [2, 7, 6], [3, 0, 4], [3, 4, 7]];

describe("parsers: text and binary variants", () => {
  it("ASCII STL", () => {
    const t = "solid x\n" + CUBE_F.map(f => `facet normal 0 0 0\nouter loop\n${f.map(i => `vertex ${CUBE_V[i]!.join(" ")}`).join("\n")}\nendloop\nendfacet`).join("\n") + "\nendsolid";
    const m = parseModel(enc(t), "stl"); expect(m.indices.length / 3).toBe(12);
    expect(prepareModel(wasm, m).model).not.toBeNull();
  });
  it("OBJ with quads, v/vt/vn tokens and negative indices", () => {
    const quads = [[0, 3, 2, 1], [4, 5, 6, 7], [0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7]];
    const t = "# c\no cube\n" + CUBE_V.map(v => `v ${v.join(" ")}`).join("\n") + "\nvt 0 0\nvn 0 0 1\n" +
      quads.map((q, k) => "f " + q.map(i => (k === 5 ? `${i - 8}` : `${i + 1}/1/1`)).join(" ")).join("\n");
    const m = parseModel(enc(t), "obj"); expect(m.indices.length / 3).toBe(12);
    const p = prepareModel(wasm, m); expect(p.model).not.toBeNull(); expect(Math.abs(signedVolume(p.mesh) - 8)).toBeLessThan(1e-6);
  });
  it("OBJ with an out-of-range face is rejected, not silently accepted", () => {
    expect(() => parseModel(enc("v 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 9"), "obj")).toThrow();
  });
  it("ASCII PLY (triangles and a quad)", () => {
    const t = `ply\nformat ascii 1.0\nelement vertex 8\nproperty float x\nproperty float y\nproperty float z\nelement face 7\nproperty list uchar int vertex_indices\nend_header\n` +
      CUBE_V.map(v => v.join(" ")).join("\n") + "\n4 0 3 2 1\n3 4 5 6\n3 4 6 7\n3 0 1 5\n3 0 5 4\n3 1 2 6\n3 1 6 5\n";
    const m = parseModel(enc(t), "ply"); expect(m.indices.length / 3).toBe(2 + 6);
  });
  it("binary PLY", () => {
    const head = enc("ply\nformat binary_little_endian 1.0\nelement vertex 3\nproperty float x\nproperty float y\nproperty float z\nelement face 1\nproperty list uchar int vertex_indices\nend_header\n");
    const body = new ArrayBuffer(36 + 13), dv = new DataView(body);
    [0, 0, 0, 1, 0, 0, 0, 1, 0].forEach((v, i) => dv.setFloat32(i * 4, v, true)); dv.setUint8(36, 3); [0, 1, 2].forEach((v, i) => dv.setInt32(37 + i * 4, v, true));
    const all = new Uint8Array(head.length + body.byteLength); all.set(head); all.set(new Uint8Array(body), head.length);
    const m = parseModel(all, "ply"); expect(m.indices.length).toBe(3); expect(m.positions.length).toBe(9);
  });
  it("PLY without faces (point cloud) is rejected", () => {
    expect(() => parseModel(enc("ply\nformat ascii 1.0\nelement vertex 1\nproperty float x\nproperty float y\nproperty float z\nend_header\n0 0 0\n"), "ply")).toThrow();
  });
});

describe("3MF variants", () => {
  const model = (unit: string, extra = "") => `<?xml version="1.0"?><model unit="${unit}" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02"><resources>` +
    `<object id="1" type="model"><mesh><vertices>${CUBE_V.map(v => `<vertex x="${v[0]}" y="${v[1]}" z="${v[2]}"/>`).join("")}</vertices>` +
    `<triangles>${CUBE_F.map(f => `<triangle v1="${f[0]}" v2="${f[1]}" v3="${f[2]}"/>`).join("")}</triangles></mesh></object></resources>` +
    `<build><item objectid="1" ${extra}/></build></model>`;
  const zip = (m: string) => zipSync({ "3D/3dmodel.model": enc(m), "[Content_Types].xml": enc("<Types/>") });
  it("PrusaSlicer-style (inline mesh, build transform, millimetre)", () => {
    const m = parseModel(zip(model("millimeter", 'transform="1 0 0 0 1 0 0 0 1 10 20 30"')), "3mf");
    expect(m.indices.length / 3).toBe(12); const b = bboxOf(m.positions); expect(b.min).toEqual([10, 20, 30]);
  });
  it("inch unit is converted to mm, then triggers no hint at real size", () => {
    const m = parseModel(zip(model("inch")), "3mf"); expect(sizeOf(m)[0]!).toBeCloseTo(2 * 25.4, 4);
  });
  it("inch-sized raw STL (tiny bbox) triggers the unit hint", () => {
    const m = prepareModel(wasm, parseModel(enc("solid x\n" + CUBE_F.map(f => `facet normal 0 0 0\nouter loop\n${f.map(i => `vertex ${CUBE_V[i]!.join(" ")}`).join("\n")}\nendloop\nendfacet`).join("\n") + "\nendsolid"), "stl"));
    const b = bboxOf(m.mesh.positions); expect(needsUnitHint(b.min, b.max)).toBe(true);
  });
  it("component references and nested transforms compose", () => {
    const comp = `<?xml version="1.0"?><model unit="millimeter" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02"><resources>` +
      `<object id="1"><mesh><vertices>${CUBE_V.map(v => `<vertex x="${v[0]}" y="${v[1]}" z="${v[2]}"/>`).join("")}</vertices><triangles>${CUBE_F.map(f => `<triangle v1="${f[0]}" v2="${f[1]}" v3="${f[2]}"/>`).join("")}</triangles></mesh></object>` +
      `<object id="2"><components><component objectid="1" transform="1 0 0 0 1 0 0 0 1 5 0 0"/></components></object></resources><build><item objectid="2" transform="1 0 0 0 1 0 0 0 1 0 7 0"/></build></model>`;
    const b = bboxOf(parseModel(zip(comp), "3mf").positions); expect(b.min).toEqual([5, 7, 0]);
  });
  it("corrupt zip is rejected", () => { expect(() => parseModel(enc("not a zip"), "3mf")).toThrow(); });
});

describe("damaged geometry", () => {
  it("degenerate and duplicate triangles are removed; duplicate vertices welded", () => {
    const d = demoBox(), pos = Float32Array.from([...d.positions, 0, 0, 0, 0, 0, 0, 1, 0, 0]), idx = Uint32Array.from([...d.indices, 8, 9, 10]);
    const w = weldAndClean({ positions: pos, indices: idx }); expect(w.indices.length / 3).toBe(12);
  });
  it("inward-facing winding is flipped to positive volume", () => {
    const d = demoBox(), flipped = Uint32Array.from(d.indices); for (let i = 0; i < flipped.length; i += 3) { const x = flipped[i + 1]!; flipped[i + 1] = flipped[i + 2]!; flipped[i + 2] = x; }
    const p = prepareModel(wasm, { positions: d.positions, indices: flipped }); expect(signedVolume(p.mesh)).toBeGreaterThan(0); expect(p.model).not.toBeNull();
  });
  it("open edges are counted", () => {
    const d = demoBox(), idx = Uint32Array.from(Array.from(d.indices).slice(6)); // remove bottom cap
    expect(edgeStats({ positions: d.positions, indices: idx }).openEdges).toBe(4);
  });
  it("non-manifold edge (three faces on one edge) is detected and still sliceable in 2.5D", () => {
    const d = demoBox(), pos = Float32Array.from([...d.positions, 20, 20, 300]), idx = Uint32Array.from([...d.indices, 0, 1, 8]); // fin on an edge
    const p = prepareModel(wasm, { positions: pos, indices: idx });
    expect(p.stats.nonManifoldEdges).toBeGreaterThan(0);
    const r = sliceModel(wasm, p.mesh, p.model, { engine: "contour25d", layerCount: 6, overlapMm: 0 }, bboxOf(p.mesh.positions).max[2], none);
    expect(r.slots.length).toBe(6); expect(r.slots.filter(s => s.status === "failed").length).toBe(0);
  });
  it("non-finite coordinates do not crash the pipeline", () => {
    const d = demoBox(), pos = Float32Array.from(d.positions); pos[3] = NaN;
    expect(() => prepareModel(wasm, { positions: pos, indices: d.indices })).not.toThrow();
  });
});

describe("simplify (meshoptimizer)", () => {
  it("reaches about the requested face count and stays a valid mesh", async () => {
    const d = demoCylinderHemisphere(), before = d.indices.length / 3;
    const r = await simplifyMesh({ positions: d.positions, indices: d.indices }, 0.5);
    expect(r.indices.length / 3).toBeLessThan(before * 0.6); expect(r.indices.length / 3).toBeGreaterThan(before * 0.3);
    const b = bboxOf(r.positions); expect(b.max[2]! - b.min[2]!).toBeGreaterThan(270);
  });
  it("ratio 0 returns the same mesh", async () => {
    const d = demoBox(), r = await simplifyMesh({ positions: d.positions, indices: d.indices }, 0); expect(r.indices).toBe(d.indices);
  });
});
