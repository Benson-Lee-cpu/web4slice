import { MeshoptSimplifier } from "meshoptimizer";
import { weldAndClean, type Mesh } from "./clean";

/**
 * Reduce faces by `ratio` (0..0.99). ratio 0 returns the mesh unchanged.
 * Uses LockBorder to prevent tearing open boundaries on non-manifold parts.
 */
export async function simplifyMesh(m: Mesh, ratio: number): Promise<Mesh> {
  if (ratio <= 0) return m;
  await MeshoptSimplifier.ready;
  const faces = m.indices.length / 3, target = Math.max(4, Math.floor(faces * (1 - ratio))) * 3;
  const [idx] = MeshoptSimplifier.simplify(m.indices, m.positions, 3, target, 1.0, ["LockBorder"]);
  return weldAndClean({ positions: m.positions, indices: idx }); // compacts unused vertices
}
