import { parse3MF, type ParsedMesh } from "./threemf";
import { parseSTL } from "./stl";
import { parseOBJ } from "./obj";
import { parsePLY } from "./ply";
import { MAX_TRIANGLES } from "./limits";
import { MM_PER_UNIT } from "../../core/units";

export type { ParsedMesh };
/** Parses by extension and converts to millimetres (3MF carries its own unit). */
export function parseModel(data: Uint8Array, ext: string): ParsedMesh {
  const e = ext.toLowerCase().replace(/^\./, "");
  const m = e === "3mf" ? parse3MF(data) : e === "obj" ? parseOBJ(data) : e === "ply" ? parsePLY(data) : e === "stl" ? parseSTL(data) : null;
  if (!m) throw new Error(`Unsupported format: .${e}`);
  const P = m.positions, I = m.indices, nv = P.length / 3;
  if (P.length % 3 || I.length % 3) throw new Error("模型資料長度無效");
  if (I.length / 3 > MAX_TRIANGLES) throw new Error(`模型面數過多（上限 ${MAX_TRIANGLES} 面）`);
  for (let i = 0; i < P.length; i++) if (!Number.isFinite(P[i]!)) throw new Error("模型含有無效的頂點座標 (NaN/Infinity)");
  for (let i = 0; i < I.length; i++) if (!(I[i]! < nv)) throw new Error("模型的面索引超出頂點範圍");
  const k = MM_PER_UNIT[m.unit] ?? 1;
  if (k !== 1) for (let i = 0; i < m.positions.length; i++) m.positions[i]! *= k;
  return m;
}
