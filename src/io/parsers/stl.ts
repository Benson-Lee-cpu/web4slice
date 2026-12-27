import type { ParsedMesh } from "./threemf";

/** Binary + ASCII STL. Output is a triangle soup (3 verts per face); welding happens in clean. */
export function parseSTL(data: Uint8Array): ParsedMesh {
  const dv = new DataView(data.buffer, data.byteOffset, data.byteLength);
  if (data.byteLength >= 84) {
    const n = dv.getUint32(80, true);
    if (84 + n * 50 === data.byteLength) {
      const pos = new Float32Array(n * 9);
      for (let i = 0; i < n; i++) { const o = 84 + i * 50 + 12; for (let k = 0; k < 9; k++) pos[i * 9 + k] = dv.getFloat32(o + k * 4, true); }
      return { positions: pos, indices: Uint32Array.from({ length: n * 3 }, (_, i) => i), unit: "millimeter", objectCount: 1 };
    }
  }
  const text = new TextDecoder().decode(data), pos: number[] = [];
  for (const m of text.matchAll(/vertex\s+(\S+)\s+(\S+)\s+(\S+)/gi)) pos.push(+m[1]!, +m[2]!, +m[3]!);
  if (!pos.length || pos.length % 9) throw new Error("STL: no valid triangles");
  return { positions: Float32Array.from(pos), indices: Uint32Array.from({ length: pos.length / 3 }, (_, i) => i), unit: "millimeter", objectCount: 1 };
}
