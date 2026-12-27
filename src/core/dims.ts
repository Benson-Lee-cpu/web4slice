export interface DimLayer { ok: boolean; zMin: number; zMax: number; hullXY: Float32Array; }
export interface Dims { min: [number, number, number]; max: [number, number, number]; size: [number, number, number]; }

/**
 * Post-transform AABB over all ok layers. XY: AABB of a rotated point set equals the AABB of its
 * rotated convex hull, so only hull points are transformed. Z is untouched by the transforms.
 */
export function computeDims(layers: readonly DimLayer[], offsets: ArrayLike<number>, anglesDeg: ArrayLike<number>): Dims | null {
  let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity, any = false;
  for (let i = 0; i < layers.length; i++) {
    const L = layers[i]!; if (!L.ok) continue; any = true;
    const t = (anglesDeg[i]! * Math.PI) / 180, c = Math.cos(t), s = Math.sin(t), ox = offsets[i * 2]!, oy = offsets[i * 2 + 1]!;
    const h = L.hullXY;
    for (let k = 0; k < h.length; k += 2) {
      const x = h[k]! * c - h[k + 1]! * s + ox, y = h[k]! * s + h[k + 1]! * c + oy;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
    }
    if (L.zMin < z0) z0 = L.zMin; if (L.zMax > z1) z1 = L.zMax;
  }
  if (!any) return null;
  return { min: [x0, y0, z0], max: [x1, y1, z1], size: [x1 - x0, y1 - y0, z1 - z0] };
}
