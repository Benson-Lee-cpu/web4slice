import { readFileSync } from "node:fs";
import { parse3MF } from "../src/io/parsers/threemf";
const r = parse3MF(new Uint8Array(readFileSync(process.argv[2]!)));
const p = r.positions, mn=[1e9,1e9,1e9], mx=[-1e9,-1e9,-1e9];
for (let i=0;i<p.length;i+=3) for (let k=0;k<3;k++){ mn[k]=Math.min(mn[k]!,p[i+k]!); mx[k]=Math.max(mx[k]!,p[i+k]!); }
const bad = r.indices.some(i => i >= p.length/3);
console.log({ unit: r.unit, objects: r.objectCount, verts: p.length/3, tris: r.indices.length/3, badIndex: bad,
  bbox: mx.map((v,k)=>+(v-mn[k]!).toFixed(3)), min: mn.map(v=>+v.toFixed(2)), max: mx.map(v=>+v.toFixed(2)) });
