import { PLYLoader } from "three/examples/jsm/loaders/PLYLoader.js";
import type { ParsedMesh } from "./threemf";

export function parsePLY(data: Uint8Array): ParsedMesh {
  const ab = data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer;
  const g = new PLYLoader().parse(ab);
  const p = g.getAttribute("position"); if (!p) throw new Error("PLY: no vertices");
  const positions = Float32Array.from(p.array as ArrayLike<number>);
  if (!g.index || !g.index.count) throw new Error("PLY: no faces (point cloud?)"); // PLYLoader only indexes when faces exist
  const indices = Uint32Array.from(g.index.array as ArrayLike<number>);
  return { positions, indices, unit: "millimeter", objectCount: 1 };
}
