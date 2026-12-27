import type { ManifoldToplevel } from "manifold-3d";
import { edgeStats, flipFaces, normalize, signedVolume, weldAndClean, type Mesh } from "./clean";

type Man = InstanceType<ManifoldToplevel["Manifold"]>;

/** weld -> drop degenerate -> fix orientation -> normalise (XY centre, Z=0) -> edge stats -> try manifold. */
export function prepareModel(wasm: ManifoldToplevel, raw: Mesh) {
  const mesh = weldAndClean(raw);
  if (!mesh.indices.length) throw new Error("模型沒有有效的三角形");
  if (signedVolume(mesh) < 0) flipFaces(mesh);
  normalize(mesh);
  const stats = edgeStats(mesh);
  let model: Man | null = null;
  try {
    const cand = new wasm.Manifold(new wasm.Mesh({ numProp: 3, vertProperties: mesh.positions, triVerts: mesh.indices }));
    if (cand.status() === "NoError" && !cand.isEmpty()) model = cand; else cand.delete();
  } catch { model = null; }
  return { mesh, model, stats };
}