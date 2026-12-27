/** 2D convex hull (Andrew monotone chain). Input: interleaved XY. Output: interleaved XY, CCW, no repeated end point. */
export function convexHullXY(xy: ArrayLike<number>): Float32Array {
  const n = xy.length >> 1;
  const idx = Array.from({ length: n }, (_, i) => i).sort((a, b) => xy[a * 2]! - xy[b * 2]! || xy[a * 2 + 1]! - xy[b * 2 + 1]!);
  const cross = (o: number, a: number, b: number) =>
    (xy[a * 2]! - xy[o * 2]!) * (xy[b * 2 + 1]! - xy[o * 2 + 1]!) - (xy[a * 2 + 1]! - xy[o * 2 + 1]!) * (xy[b * 2]! - xy[o * 2]!);
  const h: number[] = [];
  for (const i of idx) { while (h.length >= 2 && cross(h[h.length - 2]!, h[h.length - 1]!, i) <= 0) h.pop(); h.push(i); }
  const lo = h.length + 1;
  for (let k = idx.length - 2; k >= 0; k--) { const i = idx[k]!; while (h.length >= lo && cross(h[h.length - 2]!, h[h.length - 1]!, i) <= 0) h.pop(); h.push(i); }
  h.pop();
  const out = new Float32Array(h.length * 2);
  h.forEach((i, k) => { out[k * 2] = xy[i * 2]!; out[k * 2 + 1] = xy[i * 2 + 1]!; });
  return out;
}
