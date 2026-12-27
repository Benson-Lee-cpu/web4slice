// Worker-safe 3MF parser (no DOMParser). Geometry only; ignores materials/colors/thumbnails.
// Supports: ZIP, root + p:path referenced models, <build><item> and <components> transforms, unit.
import { unzipSync, strFromU8 } from "fflate";
import { MAX_TRIANGLES } from "./limits";

const MAX_ENTRY_BYTES = 512 * 1024 * 1024, MAX_TOTAL_BYTES = 1024 * 1024 * 1024, MAX_EMITS = 1_000_000;
/** Zip filter: only decompress .rels/.model entries, enforcing declared-size caps (zip-bomb guard). */
export function makeZipFilter(maxEntry = MAX_ENTRY_BYTES, maxTotal = MAX_TOTAL_BYTES) {
  let total = 0;
  return (f: { name: string; originalSize: number }) => {
    if (!/\.(rels|model)$/i.test(f.name)) return false;
    if (f.originalSize > maxEntry) throw new Error(`3MF: entry ${f.name} too large`);
    total += f.originalSize; if (total > maxTotal) throw new Error("3MF: archive too large");
    return true;
  };
}

export interface ParsedMesh { positions: Float32Array; indices: Uint32Array; unit: string; objectCount: number; }

type M = number[]; // 3MF 12-number affine, row-vector convention: p' = p*R + t
const ID: M = [1,0,0, 0,1,0, 0,0,1, 0,0,0];
const mul = (a: M, b: M): M => { // apply a first, then b
  const r: M = new Array(12);
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++)
    r[i*3+j] = a[i*3]!*b[j]! + a[i*3+1]!*b[3+j]! + a[i*3+2]!*b[6+j]!;
  for (let j = 0; j < 3; j++) r[9+j] = a[9]!*b[j]! + a[10]!*b[3+j]! + a[11]!*b[6+j]! + b[9+j]!;
  return r;
};
const parseM = (s: string | undefined): M => {
  if (!s) return ID;
  const v = s.trim().split(/\s+/).map(Number);
  return v.length === 12 && v.every(Number.isFinite) ? v : ID;
};
const attrs = (tag: string): Record<string, string> => {
  const o: Record<string, string> = {};
  for (const m of tag.matchAll(/([\w:.-]+)\s*=\s*"([^"]*)"/g)) o[m[1]!] = m[2]!;
  return o;
};
const norm = (p: string) => p.replace(/^\/+/, "");

interface Obj { verts?: Float32Array; tris?: Uint32Array; comps: { path?: string; id: string; m: M }[]; }

function parseModel(xml: string) {
  const unit = attrs(xml.match(/<model\b[^>]*>/)?.[0] ?? "")["unit"] ?? "millimeter";
  const objs = new Map<string, Obj>();
  for (let pos = 0; ;) {
    const st = xml.indexOf("<object", pos); if (st < 0) break;
    const c = xml.charCodeAt(st + 7);
    if (!(c === 62 || c === 47 || c === 32 || c === 9 || c === 10 || c === 13)) { pos = st + 7; continue; }
    const gt = xml.indexOf(">", st); if (gt < 0) throw new Error("3MF: malformed model (unclosed <object>)");
    const empty = xml.charCodeAt(gt - 1) === 47;
    let body = "", end = gt + 1;
    if (!empty) { const cl = xml.indexOf("</object>", gt); if (cl < 0) throw new Error("3MF: malformed model (unclosed <object>)"); body = xml.slice(gt + 1, cl); end = cl + 9; }
    const head = xml.slice(st + 7, empty ? gt - 1 : gt); pos = end;
    const id = attrs(head)["id"]; if (!id) continue;
    const o: Obj = { comps: [] };
    const vb = body.match(/<vertices>([\s\S]*?)<\/vertices>/)?.[1];
    if (vb) {
      const arr: number[] = [];
      for (const vm of vb.matchAll(/<vertex\b([^>]*?)\/?>/g)) { const a = attrs(vm[1]!); arr.push(+a["x"]!, +a["y"]!, +a["z"]!); }
      o.verts = Float32Array.from(arr);
    }
    const tb = body.match(/<triangles>([\s\S]*?)<\/triangles>/)?.[1];
    if (tb) {
      const arr: number[] = [];
      for (const tm of tb.matchAll(/<triangle\b([^>]*?)\/?>/g)) { const a = attrs(tm[1]!); arr.push(+a["v1"]!, +a["v2"]!, +a["v3"]!); }
      const nv = (o.verts?.length ?? 0) / 3;
      for (let i = 0; i < arr.length; i++) { const t = arr[i]!; if (!(Number.isInteger(t) && t >= 0 && t < nv)) throw new Error(`3MF: triangle index out of range in object ${id}`); }
      o.tris = Uint32Array.from(arr);
    }
    for (const cm of body.matchAll(/<component\b([^>]*?)\/?>/g)) {
      const a = attrs(cm[1]!);
      o.comps.push({ path: a["p:path"] ? norm(a["p:path"]) : undefined, id: a["objectid"]!, m: parseM(a["transform"]) });
    }
    objs.set(id, o);
  }
  const items = [...xml.matchAll(/<item\b([^>]*?)\/?>/g)].map(m => attrs(m[1]!))
    .map(a => ({ id: a["objectid"]!, m: parseM(a["transform"]) }));
  return { unit, objs, items };
}

export function parse3MF(data: Uint8Array): ParsedMesh {
  const files = unzipSync(data, { filter: makeZipFilter() });
  const get = (p: string) => { const f = files[norm(p)]; if (!f) throw new Error(`3MF: missing part ${p}`); return strFromU8(f); };
  let rootPath = "3D/3dmodel.model";
  if (!files[rootPath]) {
    const rels = Object.keys(files).find(k => /_rels\/\.rels$/i.test(k));
    const t = rels && strFromU8(files[rels]!).match(/Target="([^"]+\.model)"[^>]*Type="[^"]*3dmodel"|Type="[^"]*3dmodel"[^>]*Target="([^"]+\.model)"/i);
    const found = t && (t[1] ?? t[2]); if (!found) throw new Error("3MF: no root model");
    rootPath = norm(found);
  }
  const cache = new Map<string, ReturnType<typeof parseModel>>();
  const model = (p: string) => { p = norm(p); let m = cache.get(p); if (!m) { m = parseModel(get(p)); cache.set(p, m); } return m; };
  const root = model(rootPath);

  const pos: number[] = [], idx: number[] = [];
  let count = 0, emits = 0, tris = 0;
  const emit = (modelPath: string, id: string, m: M, depth: number) => {
    if (++emits > MAX_EMITS) throw new Error("3MF: too many component references");
    if (depth > 16) throw new Error("3MF: component nesting too deep");
    const o = model(modelPath).objs.get(id);
    if (!o) throw new Error(`3MF: object ${id} not found in ${modelPath}`);
    if (o.verts && o.tris) {
      tris += o.tris.length / 3; if (tris > MAX_TRIANGLES) throw new Error(`3MF: model too large (more than ${MAX_TRIANGLES} triangles after expanding components)`);
      const base = pos.length / 3, v = o.verts;
      for (let i = 0; i < v.length; i += 3) {
        const x = v[i]!, y = v[i+1]!, z = v[i+2]!;
        pos.push(x*m[0]! + y*m[3]! + z*m[6]! + m[9]!, x*m[1]! + y*m[4]! + z*m[7]! + m[10]!, x*m[2]! + y*m[5]! + z*m[8]! + m[11]!);
      }
      for (let i = 0; i < o.tris.length; i++) idx.push(base + o.tris[i]!);
      count++;
    }
    for (const c of o.comps) emit(c.path ?? modelPath, c.id, mul(c.m, m), depth + 1);
  };
  const items = root.items.length ? root.items : [...root.objs.keys()].map(id => ({ id, m: ID }));
  for (const it of items) emit(rootPath, it.id, it.m, 0);
  if (!idx.length) throw new Error("3MF: no triangles found");
  return { positions: Float32Array.from(pos), indices: Uint32Array.from(idx), unit: root.unit, objectCount: count };
}
