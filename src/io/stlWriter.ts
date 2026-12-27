export interface StlLayer { positions: Float32Array; indices: Uint32Array; }

/**
 * Binary STL: 80B header + u32 triangle count + 50B per triangle. Each ok layer is transformed by
 * p' = Rz(angle)*p + (ox,oy,0) (matrix is 4x4 column-major, as in three.js); normals are recomputed from the
 * transformed vertices. Layers are NOT unioned.
 */
export function writeBinaryStl(layers: readonly (StlLayer | null)[], matrices: Float64Array, include: Uint8Array, offset = 0) {
  let tris = 0;
  layers.forEach((l, k) => { if (l && include[k + offset]) tris += l.indices.length / 3; });
  const buf = new ArrayBuffer(84 + tris * 50), dv = new DataView(buf);
  new TextEncoder().encodeInto("stl_slice_shifter (web)", new Uint8Array(buf, 0, 80));
  dv.setUint32(80, tris, true);
  let o = 84; const v = new Float64Array(9);
  layers.forEach((l, k) => {
    const i = k + offset; // global layer index
    if (!l || !include[i]) return;
    const m = matrices.subarray(i * 16, i * 16 + 16);
    for (let t = 0; t < l.indices.length; t += 3) {
      for (let k = 0; k < 3; k++) {
        const p = l.indices[t + k]! * 3, x = l.positions[p]!, y = l.positions[p + 1]!, z = l.positions[p + 2]!;
        v[k * 3] = m[0]! * x + m[4]! * y + m[8]! * z + m[12]!;
        v[k * 3 + 1] = m[1]! * x + m[5]! * y + m[9]! * z + m[13]!;
        v[k * 3 + 2] = m[2]! * x + m[6]! * y + m[10]! * z + m[14]!;
      }
      const ux = v[3]! - v[0]!, uy = v[4]! - v[1]!, uz = v[5]! - v[2]!, wx = v[6]! - v[0]!, wy = v[7]! - v[1]!, wz = v[8]! - v[2]!;
      let nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx;
      const len = Math.hypot(nx, ny, nz) || 1; nx /= len; ny /= len; nz /= len;
      dv.setFloat32(o, nx, true); dv.setFloat32(o + 4, ny, true); dv.setFloat32(o + 8, nz, true);
      for (let k = 0; k < 9; k++) dv.setFloat32(o + 12 + k * 4, v[k]!, true);
      dv.setUint16(o + 48, 0, true); o += 50;
    }
  });
  return { buffer: buf, triangles: tris };
}

/** 4x4 column-major matrix for Rz(angleDeg) + translation (ox, oy, 0). */
export function layerMatrix(out: Float64Array, off: number, angleDeg: number, ox: number, oy: number) {
  const t = (angleDeg * Math.PI) / 180, c = Math.cos(t), s = Math.sin(t);
  out.set([c, s, 0, 0, -s, c, 0, 0, 0, 0, 1, 0, ox, oy, 0, 1], off);
}
