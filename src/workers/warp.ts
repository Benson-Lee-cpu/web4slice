import { evaluateContinuousTransform, planWarpZPlanes, type Rule } from "../core/transforms";
import { bboxOf, type Mesh } from "./clean";

interface PolyVert {
  id: number;
  /** Canonical [lo, hi] original mesh edge if this edge segment came from an original triangle edge, else null for horizontal cut edges. */
  outEdge: [number, number] | null;
}

/**
 * Exact O(M) horizontal Z-plane strip subdivision on an indexed triangle mesh.
 * Each original triangle crossing planes z_1 < ... < z_m is clipped band-by-band into
 * convex 3-to-5-vertex strips (2 triangles per band, NEVER quadratic O(M^2)).
 * Shared original edges reuse identical deduplicated split vertex indices at every plane,
 * preserving 100% outward CCW winding, zero T-junctions, and exact watertight manifoldness.
 * Zero internal caps are created.
 */
export function subdivideMeshAlongZ(mesh: Mesh, zPlanes: readonly number[]): Mesh {
  if (!zPlanes.length || !mesh.indices.length) {
    return { positions: mesh.positions.slice(), indices: mesh.indices.slice() };
  }

  const origPos = mesh.positions;
  const origIdx = mesh.indices;
  const pos: number[] = Array.from(origPos);
  const outIdx: number[] = [];
  const edgeCache = new Map<string, number>();
  const eps = 1e-6;

  const getOrigEdgeSplit = (lo: number, hi: number, zPlane: number, planeIdx: number): number => {
    const key = `${lo}_${hi}_${planeIdx}`;
    const existing = edgeCache.get(key);
    if (existing !== undefined) return existing;

    const ax = origPos[lo * 3]!, ay = origPos[lo * 3 + 1]!, az = origPos[lo * 3 + 2]!;
    const bx = origPos[hi * 3]!, by = origPos[hi * 3 + 1]!, bz = origPos[hi * 3 + 2]!;
    const dz = bz - az;
    const t = Math.abs(dz) > 1e-12 ? Math.max(0, Math.min(1, (zPlane - az) / dz)) : 0.5;
    const id = pos.length / 3;
    pos.push(ax + t * (bx - ax), ay + t * (by - ay), zPlane);
    edgeCache.set(key, id);
    return id;
  };

  const emitFan = (poly: PolyVert[]) => {
    if (poly.length < 3) return;
    const v0 = poly[0]!.id;
    for (let i = 1; i + 1 < poly.length; i++) {
      const v1 = poly[i]!.id, v2 = poly[i + 1]!.id;
      if (v0 !== v1 && v1 !== v2 && v0 !== v2) outIdx.push(v0, v1, v2);
    }
  };

  // Binary search for first plane strictly above targetZ
  const lowerBound = (targetZ: number): number => {
    let lo = 0, hi = zPlanes.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (zPlanes[mid]! <= targetZ) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  };

  const canon = (a: number, b: number): [number, number] => (a < b ? [a, b] : [b, a]);

  for (let t = 0; t < origIdx.length; t += 3) {
    const v0 = origIdx[t]!, v1 = origIdx[t + 1]!, v2 = origIdx[t + 2]!;
    const z0 = origPos[v0 * 3 + 2]!, z1 = origPos[v1 * 3 + 2]!, z2 = origPos[v2 * 3 + 2]!;
    const zMin = Math.min(z0, z1, z2), zMax = Math.max(z0, z1, z2);

    const first = lowerBound(zMin + eps);
    if (first >= zPlanes.length || zPlanes[first]! >= zMax - eps) {
      outIdx.push(v0, v1, v2);
      continue;
    }

    // Track current active convex polygon above the previous plane, along with each outgoing edge's original mesh edge
    let poly: PolyVert[] = [
      { id: v0, outEdge: canon(v0, v1) },
      { id: v1, outEdge: canon(v1, v2) },
      { id: v2, outEdge: canon(v2, v0) },
    ];

    for (let pIdx = first; pIdx < zPlanes.length; pIdx++) {
      const zPlane = zPlanes[pIdx]!;
      if (zPlane >= zMax - eps) break;

      const below: PolyVert[] = [];
      const above: PolyVert[] = [];
      const n = poly.length;

      for (let i = 0; i < n; i++) {
        const cur = poly[i]!;
        const nxt = poly[(i + 1) % n]!;
        const zCur = pos[cur.id * 3 + 2]!;
        const zNxt = pos[nxt.id * 3 + 2]!;
        const sCur = zCur - zPlane > eps ? 1 : zCur - zPlane < -eps ? -1 : 0;
        const sNxt = zNxt - zPlane > eps ? 1 : zNxt - zPlane < -eps ? -1 : 0;

        if (sCur <= 0) below.push({ id: cur.id, outEdge: cur.outEdge });
        if (sCur >= 0) above.push({ id: cur.id, outEdge: cur.outEdge });

        // Edge strictly crosses zPlane
        if ((sCur < 0 && sNxt > 0) || (sCur > 0 && sNxt < 0)) {
          const origEdge = cur.outEdge ?? canon(cur.id, nxt.id);
          const splitId = getOrigEdgeSplit(origEdge[0], origEdge[1], zPlane, pIdx);
          if (sCur < 0 && sNxt > 0) {
            // Crossing from below -> above:
            // In `below`, splitId starts the flat horizontal closing edge (outEdge: null).
            // In `above`, splitId continues along the original mesh edge toward nxt (outEdge: origEdge).
            below.push({ id: splitId, outEdge: null });
            above.push({ id: splitId, outEdge: origEdge });
          } else {
            // Crossing from above -> below:
            // In `above`, splitId starts the flat horizontal closing edge (outEdge: null).
            // In `below`, splitId continues along the original mesh edge toward nxt (outEdge: origEdge).
            above.push({ id: splitId, outEdge: null });
            below.push({ id: splitId, outEdge: origEdge });
          }
        }
      }

      emitFan(below);
      poly = above;
      if (poly.length < 3) break;
    }

    emitFan(poly);
  }

  return { positions: Float32Array.from(pos), indices: Uint32Array.from(outIdx) };
}

export interface WarpResult {
  mesh: Mesh;
  zPlanes: number;
  bbox: { min: [number, number, number]; max: [number, number, number] };
}

/**
 * Continuous volume-preserving spatial deformation (Zero slicing caps, minimal O(M) triangles).
 * Inserts only the minimal Z-rings required by the active rules and warps every vertex continuously.
 */
export function warpMesh(
  mesh: Mesh,
  totalH: number,
  rules: readonly Rule[],
  carry: boolean,
  numLayers: number
): WarpResult {
  const zPlanes = planWarpZPlanes(totalH, rules, carry, numLayers);
  const sub = subdivideMeshAlongZ(mesh, zPlanes);

  if (rules.length > 0 && totalH > 0) {
    const p = sub.positions;
    for (let i = 0; i < p.length; i += 3) {
      const x = p[i]!, y = p[i + 1]!, z = p[i + 2]!;
      const { ox, oy, angleDeg } = evaluateContinuousTransform(z, totalH, rules, carry, numLayers);
      if (angleDeg !== 0) {
        const rad = (angleDeg * Math.PI) / 180;
        const c = Math.cos(rad), s = Math.sin(rad);
        p[i] = x * c - y * s + ox;
        p[i + 1] = x * s + y * c + oy;
      } else {
        p[i] = x + ox;
        p[i + 1] = y + oy;
      }
    }
  }

  return { mesh: sub, zPlanes: zPlanes.length, bbox: bboxOf(sub.positions) };
}
