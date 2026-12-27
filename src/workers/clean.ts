/** Mesh cleaning: 27-neighbor spatial weld, drop degenerate faces, orientation fix, analysis, normalisation. */
export interface Mesh { positions: Float32Array; indices: Uint32Array; }
export interface Bbox { min: [number, number, number]; max: [number, number, number]; }

export function bboxOf(p: Float32Array): Bbox {
  const min: [number, number, number] = [Infinity, Infinity, Infinity], max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < p.length; i += 3) for (let k = 0; k < 3; k++) { const v = p[i + k]!; if (v < min[k]!) min[k] = v; if (v > max[k]!) max[k] = v; }
  return { min, max };
}

/**
 * Weld vertices within tolerance = bbox diagonal * 1e-6 using a 27-neighbor spatial hash grid
 * (no missed welds across cell boundaries), drop degenerate triangles, and compact unused vertices.
 */
export function weldAndClean(m: Mesh): Mesh {
  const b = bboxOf(m.positions);
  const diag = Math.hypot(b.max[0] - b.min[0], b.max[1] - b.min[1], b.max[2] - b.min[2]) || 1;
  const tol = diag * 1e-6, tol2 = tol * tol, invTol = 1 / tol;
  const buckets = new Map<string, number[]>();
  const remap = new Uint32Array(m.positions.length / 3);
  const pos: number[] = [];

  for (let i = 0; i < remap.length; i++) {
    const x = m.positions[i * 3]!, y = m.positions[i * 3 + 1]!, z = m.positions[i * 3 + 2]!;
    const gx = Math.floor(x * invTol), gy = Math.floor(y * invTol), gz = Math.floor(z * invTol);
    let found = -1;
    outer: for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        for (let dz = -1; dz <= 1; dz++) {
          const list = buckets.get(`${gx + dx},${gy + dy},${gz + dz}`);
          if (!list) continue;
          for (let k = 0; k < list.length; k++) {
            const id = list[k]!;
            const px = pos[id * 3]! - x, py = pos[id * 3 + 1]! - y, pz = pos[id * 3 + 2]! - z;
            if (px * px + py * py + pz * pz <= tol2) { found = id; break outer; }
          }
        }
      }
    }
    if (found < 0) {
      found = pos.length / 3;
      pos.push(x, y, z);
      const homeKey = `${gx},${gy},${gz}`;
      const bucket = buckets.get(homeKey);
      if (bucket) bucket.push(found);
      else buckets.set(homeKey, [found]);
    }
    remap[i] = found;
  }

  const idx: number[] = [];
  for (let t = 0; t < m.indices.length; t += 3) {
    const a = remap[m.indices[t]!]!, c = remap[m.indices[t + 1]!]!, d = remap[m.indices[t + 2]!]!;
    if (a === c || c === d || a === d) continue;
    const ux = pos[c * 3]! - pos[a * 3]!, uy = pos[c * 3 + 1]! - pos[a * 3 + 1]!, uz = pos[c * 3 + 2]! - pos[a * 3 + 2]!;
    const vx = pos[d * 3]! - pos[a * 3]!, vy = pos[d * 3 + 1]! - pos[a * 3 + 1]!, vz = pos[d * 3 + 2]! - pos[a * 3 + 2]!;
    const cx = uy * vz - uz * vy, cy = uz * vx - ux * vz, cz = ux * vy - uy * vx;
    if (cx * cx + cy * cy + cz * cz <= 1e-24 * diag ** 4) continue; // zero-area
    idx.push(a, c, d);
  }
  const used = new Int32Array(pos.length / 3).fill(-1), outPos: number[] = [];
  const outIdx = new Uint32Array(idx.length);
  for (let i = 0; i < idx.length; i++) {
    const v = idx[i]!; let u = used[v]!;
    if (u < 0) { u = outPos.length / 3; used[v] = u; outPos.push(pos[v * 3]!, pos[v * 3 + 1]!, pos[v * 3 + 2]!); }
    outIdx[i] = u;
  }
  return { positions: Float32Array.from(outPos), indices: outIdx };
}

export function signedVolume(m: Mesh): number {
  let v = 0; const p = m.positions;
  for (let t = 0; t < m.indices.length; t += 3) {
    const a = m.indices[t]! * 3, b = m.indices[t + 1]! * 3, c = m.indices[t + 2]! * 3;
    v += p[a]! * (p[b + 1]! * p[c + 2]! - p[b + 2]! * p[c + 1]!) - p[a + 1]! * (p[b]! * p[c + 2]! - p[b + 2]! * p[c]!) + p[a + 2]! * (p[b]! * p[c + 1]! - p[b + 1]! * p[c]!);
  }
  return v / 6;
}
export function flipFaces(m: Mesh) { for (let t = 0; t < m.indices.length; t += 3) { const x = m.indices[t + 1]!; m.indices[t + 1] = m.indices[t + 2]!; m.indices[t + 2] = x; } }

/** open edges: used once. non-manifold edges: used by more than 2 faces. */
export function edgeStats(m: Mesh) {
  const cnt = new Map<string, number>();
  for (let t = 0; t < m.indices.length; t += 3) for (let k = 0; k < 3; k++) {
    const a = m.indices[t + k]!, b = m.indices[t + (k + 1) % 3]!, key = a < b ? `${a}_${b}` : `${b}_${a}`;
    cnt.set(key, (cnt.get(key) ?? 0) + 1);
  }
  let open = 0, nonManifold = 0;
  for (const c of cnt.values()) { if (c === 1) open++; else if (c > 2) nonManifold++; }
  return { openEdges: open, nonManifoldEdges: nonManifold };
}

/** XY bbox centre -> origin, min Z -> 0. In place. */
export function normalize(m: Mesh) {
  const b = bboxOf(m.positions), cx = (b.min[0] + b.max[0]) / 2, cy = (b.min[1] + b.max[1]) / 2, z0 = b.min[2];
  for (let i = 0; i < m.positions.length; i += 3) { m.positions[i]! -= cx; m.positions[i + 1]! -= cy; m.positions[i + 2]! -= z0; }
}
