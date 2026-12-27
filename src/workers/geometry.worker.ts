import Module from "manifold-3d";
import type { ManifoldToplevel } from "manifold-3d";
import wasmUrl from "manifold-3d/manifold.wasm?url";
import { parseModel } from "../io/parsers";
import { collectTransformedMesh, writeMeshByFormat } from "../io/exporters";
import { bboxOf, edgeStats, type Mesh } from "./clean";
import { prepareModel } from "./model";
import { simplifyMesh } from "./simplify";
import { rotationAligningToMinusZ } from "../core/rotation";
import { sliceModel, type SliceResult } from "./slice";
import { buildLosslessMergedExport } from "./exportOpt";
import { getRustCore } from "./rustCore";
import type { MeshInfo, PrintMetrics, Req, Res } from "./protocol";

type Man = InstanceType<ManifoldToplevel["Manifold"]>;
let wasmP: Promise<ManifoldToplevel> | null = null;
const getWasm = () => (wasmP ??= Module({ locateFile: () => wasmUrl }).then(w => { w.setup(); return w; }));

let mesh: Mesh | null = null, origMesh: Mesh | null = null, model: Man | null = null, last: SliceResult | null = null;
let meshOpenEdges = 0, meshNonManifoldEdges = 0, manifoldChecked = false;
let lastPreview: { ratio: number; mesh: Mesh } | null = null;
const post = (r: Res, tr: Transferable[] = []) => (self as unknown as Worker).postMessage(r, tr);

const IDENTITY = new Float64Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);

function ensureManifold(wasm: ManifoldToplevel): Man | null {
  if (manifoldChecked || !mesh) return model;
  manifoldChecked = true;
  if (meshOpenEdges > 0 || meshNonManifoldEdges > 0) {
    model = null;
    return null;
  }
  try {
    const cand = new wasm.Manifold(new wasm.Mesh({ numProp: 3, vertProperties: mesh.positions, triVerts: mesh.indices }));
    if (cand.status() === "NoError" && !cand.isEmpty()) model = cand;
    else { cand.delete(); model = null; }
  } catch {
    model = null;
  }
  return model;
}

let fileName = "";
async function install(
  raw: Mesh,
  name: string,
  unit: string,
  jobId: number,
  updateOrigin = true,
  opts: { skipWeld?: boolean; deferManifold?: boolean } = {}
) {
  const [wasm, rust] = await Promise.all([getWasm(), getRustCore().catch(() => null)]);
  let m: Mesh;
  let openEdges = 0;
  let nonManifoldEdges = 0;
  let builtModel: Man | null = null;

  if (rust) {
    // Fast single-pass Rust preparation (~150-300ms on 1.68M tris instead of ~10,000ms JS Map string hashing!)
    const prep = rust.prepareMesh(raw, opts.skipWeld ?? false);
    m = prep.mesh;
    if (!m.indices.length) throw new Error("模型沒有有效的三角形");
    openEdges = prep.openEdges;
    nonManifoldEdges = prep.nonManifoldEdges;
    manifoldChecked = false;
    if (!opts.deferManifold && openEdges === 0 && nonManifoldEdges === 0) {
      manifoldChecked = true;
      try {
        const cand = new wasm.Manifold(new wasm.Mesh({ numProp: 3, vertProperties: m.positions, triVerts: m.indices }));
        if (cand.status() === "NoError" && !cand.isEmpty()) builtModel = cand;
        else cand.delete();
      } catch { builtModel = null; }
    }
  } else {
    const prep = prepareModel(wasm, raw);
    m = prep.mesh;
    openEdges = prep.stats.openEdges;
    nonManifoldEdges = prep.stats.nonManifoldEdges;
    builtModel = prep.model;
    manifoldChecked = true;
  }

  model?.delete();
  last = null;
  lastPreview = null;
  mesh = m;
  model = builtModel;
  meshOpenEdges = openEdges;
  meshNonManifoldEdges = nonManifoldEdges;
  fileName = name;
  if (updateOrigin) {
    origMesh = { positions: m.positions.slice(), indices: m.indices.slice() };
  }
  const isManifold = opts.deferManifold ? (openEdges === 0 && nonManifoldEdges === 0) : model !== null;
  const info: MeshInfo = {
    fileName: name,
    faceCount: m.indices.length / 3,
    vertexCount: m.positions.length / 3,
    bbox: bboxOf(m.positions),
    isManifold,
    openEdges,
    nonManifoldEdges,
    detectedUnit: unit,
  };
  const pc = m.positions.slice(), ic = m.indices.slice();
  post({ type: "LOADED", jobId, info, positions: pc, indices: ic }, [pc.buffer, ic.buffer]);
}

async function onLoad(msg: Extract<Req, { type: "LOAD" }>) {
  if (msg.src.kind === "file") {
    const p = parseModel(new Uint8Array(msg.src.buffer), msg.src.ext);
    await install({ positions: p.positions, indices: p.indices }, msg.src.fileName, p.unit, msg.jobId, true, { deferManifold: msg.deferManifold });
  } else {
    await install({ positions: msg.src.positions, indices: msg.src.indices }, msg.src.fileName, "millimeter", msg.jobId, true, { deferManifold: msg.deferManifold });
  }
}

function cur(): Mesh { if (!mesh) throw new Error("尚未載入模型"); return { positions: mesh.positions.slice(), indices: mesh.indices.slice() }; }

async function onRescale(msg: Extract<Req, { type: "RESCALE" }>) {
  const m = cur(); for (let i = 0; i < m.positions.length; i++) m.positions[i]! *= msg.factor;
  await install(m, fileName, "millimeter", msg.jobId, true);
}

async function onSetScale(msg: Extract<Req, { type: "SET_SCALE" }>) {
  if (!origMesh) throw new Error("尚未載入模型");
  const s = Math.max(0.05, Math.min(10, msg.scale));
  const scaled: Mesh = {
    positions: origMesh.positions.slice(),
    indices: origMesh.indices.slice(),
  };
  if (Math.abs(s - 1) > 1e-6) {
    for (let i = 0; i < scaled.positions.length; i++) scaled.positions[i]! *= s;
  }
  await install(scaled, fileName, "millimeter", msg.jobId, false, { skipWeld: true });
}

async function onOrient(msg: Extract<Req, { type: "ORIENT" }>) {
  const m = cur(), R = rotationAligningToMinusZ(msg.normal), p = m.positions;
  for (let i = 0; i < p.length; i += 3) {
    const x = p[i]!, y = p[i + 1]!, z = p[i + 2]!;
    p[i] = R[0]! * x + R[1]! * y + R[2]! * z;
    p[i + 1] = R[3]! * x + R[4]! * y + R[5]! * z;
    p[i + 2] = R[6]! * x + R[7]! * y + R[8]! * z;
  }
  await install(m, fileName, "millimeter", msg.jobId, true, { skipWeld: true });
}

async function onSimplify(msg: Extract<Req, { type: "SIMPLIFY_PREVIEW" | "SIMPLIFY_APPLY" }>) {
  if (!mesh) throw new Error("尚未載入模型");
  const t0 = performance.now();
  if (msg.type === "SIMPLIFY_PREVIEW") {
    const r = await simplifyMesh(mesh, msg.ratio, meshOpenEdges > 0);
    const ms = Math.round(performance.now() - t0);
    lastPreview = { ratio: msg.ratio, mesh: r };
    const pc = r.positions.slice(), ic = r.indices.slice();
    post({ type: "PREVIEW", jobId: msg.jobId, positions: pc, indices: ic, faces: ic.length / 3, ms }, [pc.buffer, ic.buffer]);
  } else {
    // Zero-cost cache hit when user confirms the exact ratio they just previewed!
    const r =
      lastPreview && Math.abs(lastPreview.ratio - msg.ratio) < 1e-6
        ? lastPreview.mesh
        : await simplifyMesh(mesh, msg.ratio, meshOpenEdges > 0);
    await install(r, fileName, "millimeter", msg.jobId, true, { skipWeld: true, deferManifold: true });
  }
}

function computePrintMetrics(m: Mesh): PrintMetrics {
  const p = m.positions, idx = m.indices;
  let nonBedArea = 0, overhangArea = 0, bedContactMm2 = 0, minZ = Infinity;
  const COS45 = 0.70710678;
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t]! * 3, b = idx[t + 1]! * 3, c = idx[t + 2]! * 3;
    const ax = p[a]!, ay = p[a + 1]!, az = p[a + 2]!;
    const bx = p[b]!, by = p[b + 1]!, bz = p[b + 2]!;
    const cx = p[c]!, cy = p[c + 1]!, cz = p[c + 2]!;
    const zLo = Math.min(az, bz, cz);
    if (zLo < minZ) minZ = zLo;
    const ux = bx - ax, uy = by - ay, uz = bz - az;
    const vx = cx - ax, vy = cy - ay, vz = cz - az;
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz);
    if (len <= 1e-12) continue;
    const area = len * 0.5;
    const nnz = nz / len;
    if (Math.max(az, bz, cz) <= 0.25 && nnz < -0.5) {
      bedContactMm2 += area;
    } else {
      nonBedArea += area;
      if (nnz < -COS45) overhangArea += area;
    }
  }
  return {
    meshOverhangPct: nonBedArea > 1e-6 ? Math.round((overhangArea / nonBedArea) * 1000) / 10 : 0,
    bedContactMm2: Math.round(bedContactMm2 * 10) / 10,
    minZMm: Number.isFinite(minZ) ? Math.round(minZ * 100) / 100 : 0,
  };
}

async function onSlice(msg: Extract<Req, { type: "SLICE" }>) {
  const [wasm, rust] = await Promise.all([getWasm(), getRustCore().catch(() => null)]);
  if (!mesh) throw new Error("尚未載入模型");
  // Lazily construct Manifold only when needed (solid3d uses Rust first, only needs Manifold for fallback or non-Rust path)
  const activeModel = msg.params.engine === "solid3d" ? ensureManifold(wasm) : model;
  const t0 = performance.now();
  const totalH = bboxOf(mesh.positions).max[2];
  const r = sliceModel(
    wasm,
    mesh,
    activeModel,
    msg.params,
    totalH,
    (done, total, stage) => post({ type: "PROGRESS", jobId: msg.jobId, done, total, stage }),
    msg.range,
    msg.rules ?? [],
    msg.carry ?? true,
    rust
  );
  const sliceMs = Math.round(performance.now() - t0);
  last = r;
  const tr: Transferable[] = [];
  r.geoms.forEach(g => { if (g) tr.push(g.positions.buffer, g.normals.buffer); });
  r.slots.forEach(s => tr.push(s.hullXY.buffer));
  const rawTriangles = r.meshes.reduce((a, m) => a + (m ? m.indices.length / 3 : 0), 0);
  // Compute fast surface overhang & bed contact on warped exterior (warp) or base exterior (solid3d/25d, range lo===0)
  let printMetrics: PrintMetrics | undefined;
  if (msg.params.engine === "warp" && r.meshes[0]) {
    printMetrics = computePrintMetrics(r.meshes[0]);
  } else if (r.lo === 0) {
    printMetrics = computePrintMetrics(mesh);
  }
  post({ type: "LAYERS", jobId: msg.jobId, lo: r.lo, slots: r.slots, layers: r.geoms, totalH: r.totalH, sliceH: r.sliceH, rawTriangles, sliceMs, printMetrics }, tr);
}

async function onExport(msg: Extract<Req, { type: "EXPORT" }>) {
  if (!last || !mesh) throw new Error("沒有可匯出的切片");
  const mode = msg.optimize ?? "none";
  const format = msg.format ?? "stl";
  const exportName = msg.fileName ?? fileName ?? "real_slicer_model";

  // Multi-worker assembly helper for 3MF/OBJ
  if (format === "raw_mesh") {
    const flat = collectTransformedMesh(last.meshes, msg.matrices, msg.include, last.lo);
    post(
      { type: "EXPORTED_MESH", jobId: msg.jobId, positions: flat.positions, indices: flat.indices, triangles: flat.triangles },
      [flat.positions.buffer, flat.indices.buffer]
    );
    return;
  }

  // Engine 1: Continuous Warp — single smooth cap-free mesh
  if (msg.params?.engine === "warp") {
    const warped = last.meshes[0];
    if (!warped || !warped.indices.length) throw new Error("沒有可匯出的幾何");
    const st = edgeStats(warped);
    let buffer: ArrayBuffer;
    let triangles = warped.indices.length / 3;
    if (format === "stl") {
      const rust = await getRustCore().catch(() => null);
      if (rust) {
        const bytes = rust.writeStlSingle(warped);
        buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
      } else {
        const res = writeMeshByFormat("stl", [warped], IDENTITY, new Uint8Array([1]), 0, exportName);
        buffer = res.buffer;
        triangles = res.triangles;
      }
    } else {
      const res = writeMeshByFormat(format, [warped], IDENTITY, new Uint8Array([1]), 0, exportName);
      buffer = res.buffer;
      triangles = res.triangles;
    }
    post(
      {
        type: "EXPORTED",
        jobId: msg.jobId,
        buffer,
        triangles,
        format,
        rawTriangles: triangles,
        isWatertight: st.openEdges === 0 && st.nonManifoldEdges === 0,
        optimizeMode: "none",
      },
      [buffer]
    );
    return;
  }

  // Lossless unchanged-region merging for solid3d (0.0000 mm geometric error, zero QEM melting!)
  if (mode === "merge_unchanged" && msg.params?.engine === "solid3d" && msg.offsets && msg.anglesDeg) {
    const [wasm, rust] = await Promise.all([getWasm(), getRustCore().catch(() => null)]);
    const activeModel = ensureManifold(wasm);
    if (activeModel) {
      const merged = buildLosslessMergedExport(
        wasm,
        rust,
        mesh,
        activeModel,
        msg.params,
        last.totalH,
        msg.offsets,
        msg.anglesDeg,
        msg.include,
        (done, total, stage) => post({ type: "PROGRESS", jobId: msg.jobId, done, total, stage }),
        format,
        exportName
      );
      post(
        {
          type: "EXPORTED",
          jobId: msg.jobId,
          buffer: merged.buffer,
          triangles: merged.triangles,
          format,
          isWatertight: merged.isWatertight,
          mergedRuns: merged.mergedRuns,
          optimizeMode: mode,
        },
        [merged.buffer]
      );
      return;
    }
  }

  // Exact per-layer write (STL / 3MF / OBJ)
  const { buffer, triangles } = writeMeshByFormat(format, last.meshes, msg.matrices, msg.include, last.lo, exportName);
  post({ type: "EXPORTED", jobId: msg.jobId, buffer, triangles, format, rawTriangles: triangles, isWatertight: model !== null, optimizeMode: mode }, [buffer]);
}

self.onmessage = async (e: MessageEvent<Req>) => {
  const msg = e.data;
  try {
    if (msg.type === "LOAD") await onLoad(msg);
    else if (msg.type === "SLICE") await onSlice(msg);
    else if (msg.type === "EXPORT") await onExport(msg);
    else if (msg.type === "RESCALE") await onRescale(msg);
    else if (msg.type === "SET_SCALE") await onSetScale(msg);
    else if (msg.type === "ORIENT") await onOrient(msg);
    else if (msg.type === "SIMPLIFY_PREVIEW" || msg.type === "SIMPLIFY_APPLY") await onSimplify(msg);
  } catch (err) {
    const er = err as Error;
    post({ type: "ERROR", jobId: msg.jobId, code: "FAILED", message: er.message ?? String(err), stack: er.stack, degradable: false });
  }
};
