import type { ParsedMesh } from "./threemf";

/** OBJ geometry only (v / f). Polygons are fan-triangulated; negative indices supported; all objects flattened. */
export function parseOBJ(data: Uint8Array): ParsedMesh {
  const text = new TextDecoder().decode(data), pos: number[] = [], idx: number[] = [];
  for (const raw of text.split(/\r?\n/)) {
    if (raw.charCodeAt(0) === 118 && raw.charCodeAt(1) === 32) { // "v "
      const p = raw.trim().split(/\s+/); pos.push(+p[1]!, +p[2]!, +p[3]!);
    } else if (raw.charCodeAt(0) === 102 && raw.charCodeAt(1) === 32) { // "f "
      const t = raw.trim().split(/\s+/).slice(1).map(s => { const v = parseInt(s.split("/")[0]!, 10); return v < 0 ? pos.length / 3 + v : v - 1; });
      for (let k = 1; k + 1 < t.length; k++) idx.push(t[0]!, t[k]!, t[k + 1]!);
    }
  }
  const nv = pos.length / 3;
  if (!idx.length || idx.some(i => !(i >= 0 && i < nv))) throw new Error("OBJ: no valid faces");
  return { positions: Float32Array.from(pos), indices: Uint32Array.from(idx), unit: "millimeter", objectCount: 1 };
}
