export interface Rule {
  start: number; end: number;
  dxMm: number; dyMm: number;
  spiralCxMm: number; spiralCyMm: number; spiralDthDeg: number;
  keepOrientation: boolean; selfDthDeg: number;
  /** Default true when omitted. */
  enabled?: boolean;
}

export interface ContinuousTransform {
  ox: number;
  oy: number;
  angleDeg: number;
}

export interface LayerRun {
  start: number; // 0-based inclusive
  end: number;   // 0-based exclusive
  ox: number;
  oy: number;
  angleDeg: number;
}

/**
 * Per-layer transform. Rules are summed INDEPENDENTLY (offsets and angles add).
 * With several overlapping rotating rules this is NOT a strict composition of
 * transforms. That is intentional and matches Python v3.4 -- do not "fix" it.
 * Rule origins are the XY-centred model origin.
 * Final transform per layer: p' = Rz(angle) * p + (ox, oy, 0).
 */
export function computeLayerTransforms(rules: readonly Rule[], carry: boolean, numLayers: number) {
  const offsets = new Float64Array(numLayers * 2); // [ox0, oy0, ox1, ...]
  const anglesDeg = new Float64Array(numLayers);
  for (const r of rules) {
    if (r.enabled === false) continue;
    const s = Math.min(r.start, r.end), e = Math.max(r.start, r.end);
    const cx = r.spiralCxMm, cy = r.spiralCyMm;
    for (let idx = 0; idx < numLayers; idx++) {
      const layer = idx + 1;
      let k: number;
      if (layer >= s && layer <= e) k = layer - s + 1;
      else if (carry && layer > e) k = e - s + 1;
      else continue;
      const th = (k * r.spiralDthDeg * Math.PI) / 180;
      const c = Math.cos(th), sn = Math.sin(th);
      offsets[idx * 2]! += k * r.dxMm + cx - cx * c + cy * sn;
      offsets[idx * 2 + 1]! += k * r.dyMm + cy - cx * sn - cy * c;
      if (!r.keepOrientation) anglesDeg[idx]! += k * r.spiralDthDeg;
      anglesDeg[idx]! += k * r.selfDthDeg;
    }
  }
  return { offsets, anglesDeg };
}

/**
 * Continuous spatial equivalent of computeLayerTransforms at height z in [0, totalH].
 * Matches the discrete layer rate: u = (z / totalH) * numLayers spans [0, numLayers],
 * so rule [s, e] smoothly ramps k from 0 at u = s - 1 to (e - s + 1) at u = e.
 * Preserves exact 3D volume (det Jacobian === 1 everywhere) with zero slicing caps.
 */
export function evaluateContinuousTransform(
  z: number,
  totalH: number,
  rules: readonly Rule[],
  carry: boolean,
  numLayers: number
): ContinuousTransform {
  if (!rules.length || totalH <= 0 || numLayers <= 0) return { ox: 0, oy: 0, angleDeg: 0 };
  const u = Math.max(0, Math.min(numLayers, (z / totalH) * numLayers));
  let ox = 0, oy = 0, angleDeg = 0;
  for (const r of rules) {
    if (r.enabled === false) continue;
    const s = Math.min(r.start, r.end), e = Math.max(r.start, r.end);
    const u0 = s - 1, u1 = e;
    let k = 0;
    if (u > u0 && u <= u1) k = u - u0;
    else if (carry && u > u1) k = e - s + 1;
    else continue;
    const cx = r.spiralCxMm, cy = r.spiralCyMm;
    const th = (k * r.spiralDthDeg * Math.PI) / 180;
    const c = Math.cos(th), sn = Math.sin(th);
    ox += k * r.dxMm + cx - cx * c + cy * sn;
    oy += k * r.dyMm + cy - cx * sn - cy * c;
    if (!r.keepOrientation) angleDeg += k * r.spiralDthDeg;
    angleDeg += k * r.selfDthDeg;
  }
  return { ox, oy, angleDeg };
}

/**
 * Computes the minimal set of horizontal Z split planes needed so continuous warp
 * renders smooth curves without exploding triangles:
 * - Zero planes when there are no active rules.
 * - Only rule start/end Z boundaries for pure linear shifts (straight lines stay straight).
 * - Adaptive ~10° angular steps (clamped to [6, 48] per curved interval) when spiral or self-rotation is active.
 */
export function planWarpZPlanes(
  totalH: number,
  rules: readonly Rule[],
  carry: boolean,
  numLayers: number
): number[] {
  if (!rules.length || totalH <= 0 || numLayers <= 0) return [];
  const sh = totalH / numLayers;
  const eps = totalH * 1e-4;
  const raw: number[] = [];

  for (const r of rules) {
    if (r.enabled === false) continue;
    const s = Math.min(r.start, r.end), e = Math.max(r.start, r.end);
    const z0 = Math.max(0, Math.min(totalH, (s - 1) * sh));
    const z1 = Math.max(0, Math.min(totalH, e * sh));
    if (z1 - z0 <= eps) continue;
    if (z0 > eps) raw.push(z0);
    if (z1 < totalH - eps) raw.push(z1);

    const span = e - s + 1;
    const totalRotDeg = Math.abs(span * r.spiralDthDeg) + Math.abs(span * r.selfDthDeg);
    const hasCurve = Math.abs(r.spiralDthDeg) > 1e-6 || Math.abs(r.selfDthDeg) > 1e-6;
    if (hasCurve) {
      // Silky ~2° angular steps (at least 32 rings per curved interval)
      const byAngle = Math.ceil(totalRotDeg / 2);
      const byLayers = Math.max(32, Math.min(600, Math.ceil(span)));
      const segs = Math.max(32, Math.min(1200, Math.max(byAngle, byLayers)));
      for (let i = 1; i < segs; i++) raw.push(z0 + ((z1 - z0) * i) / segs);
    } else if (!carry && z1 < totalH - eps) {
      // Sharp non-carry drop needs a narrow transition ring right after z1
      raw.push(Math.min(totalH - eps, z1 + Math.min(sh * 0.1, eps * 5)));
    }
  }

  raw.sort((a, b) => a - b);
  // Deduplicate planes closer than 0.25% of total height (or 0.05 mm)
  const minGap = Math.max(0.05, totalH * 1e-3);
  const out: number[] = [];
  for (const z of raw) {
    if (z <= eps || z >= totalH - eps) continue;
    if (!out.length || z - out[out.length - 1]! >= minGap) out.push(z);
  }
  return out;
}

/**
 * Merges consecutive included layers that share the exact same transform (ox, oy, angleDeg).
 * For example, un-ruled bottom layers or carried top layers with zero relative shift collapse
 * into a single slab instead of dozens of redundant slices.
 */
export function groupIdenticalLayerRuns(
  offsets: ArrayLike<number>,
  anglesDeg: ArrayLike<number>,
  include: ArrayLike<number>,
  tol = 1e-4
): LayerRun[] {
  const N = anglesDeg.length;
  const runs: LayerRun[] = [];
  let i = 0;
  while (i < N) {
    if (!include[i]) { i++; continue; }
    const ox = offsets[i * 2]!, oy = offsets[i * 2 + 1]!, angleDeg = anglesDeg[i]!;
    let j = i + 1;
    while (
      j < N &&
      include[j] &&
      Math.abs(offsets[j * 2]! - ox) <= tol &&
      Math.abs(offsets[j * 2 + 1]! - oy) <= tol &&
      Math.abs(anglesDeg[j]! - angleDeg) <= tol
    ) {
      j++;
    }
    runs.push({ start: i, end: j, ox, oy, angleDeg });
    i = j;
  }
  return runs;
}

const sgn = (v: number, d: number) => (v >= 0 ? "+" : "-") + Math.abs(v).toFixed(d);

/** Human-readable one-line summary of a rule (including self-rotation when non-zero). */
export function formatRule(r: Rule): string {
  const spiral =
    r.spiralCxMm !== 0 || r.spiralCyMm !== 0 || r.spiralDthDeg !== 0
      ? `螺旋(中心:${(r.spiralCxMm / 10).toFixed(1)},${(r.spiralCyMm / 10).toFixed(1)} | ${sgn(r.spiralDthDeg, 1)}°)`
      : "無螺旋";
  const selfSpin = r.selfDthDeg !== 0 ? ` | 自轉${sgn(r.selfDthDeg, 1)}°` : "";
  return `層 ${r.start}~${r.end} | ${spiral}[${r.keepOrientation ? "純平移" : "隨軌轉"}]${selfSpin} | X${sgn(r.dxMm / 10, 1)} Y${sgn(r.dyMm / 10, 1)}`;
}
