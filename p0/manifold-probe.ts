import Module from "manifold-3d";
const wasm = await Module(); wasm.setup();
const { Manifold, CrossSection } = wasm;

// --- API presence ---
const api = {
  splitByPlane: typeof Manifold.prototype.splitByPlane,
  trimByPlane: typeof Manifold.prototype.trimByPlane,
  slice: typeof Manifold.prototype.slice,
  extrude: typeof CrossSection.prototype.extrude,
  ofPolygons: typeof CrossSection.ofPolygons,
};
console.log("API", JSON.stringify(api));

// --- fill rule: self-overlapping figure-8-like + overlapping squares (opposite windings) ---
const sq = (x:number,y:number,s:number,ccw=true)=>{const p:[number,number][]=[[x,y],[x+s,y],[x+s,y+s],[x,y+s]];return ccw?p:p.reverse();};
const overlap = [sq(0,0,10), sq(5,5,10)];
const rev = [sq(0,0,10), sq(2,2,6,false)]; // hole
for (const fr of ["Positive","NonZero","EvenOdd","Negative"] as const)
  console.log("fillRule", fr, "overlap area", CrossSection.ofPolygons(overlap, fr).area().toFixed(2),
    "hole area", CrossSection.ofPolygons(rev, fr).area().toFixed(2));

// --- model: ~sphere-ish capsule-like solid, elongated in Z ---
function model(seg:number){
  const cyl = Manifold.cylinder(260, 20, 20, seg);                 // z 0..260
  const cap = Manifold.sphere(20, seg).translate([0,0,260]);
  return Manifold.union([cyl, cap]);
}
const M = model(128);
console.log("model tris", M.numTri(), "volume", M.volume().toFixed(1), "bbox z", M.boundingBox().max[2]);

// recursive bisect: slab [lo,hi) layers, m is the part already trimmed to the slab
function bisect(m: any, lo: number, hi: number, sh: number, out: any[], z0: number){
  if (hi - lo === 1){ out[lo] = m; return; }
  const mid = (lo + hi) >> 1, z = z0 + mid * sh;
  const [top, bot] = m.splitByPlane([0,0,1], z);   // [direction of normal (above), below]
  bisect(bot, lo, mid, sh, out, z0);
  bisect(top, mid, hi, sh, out, z0);
}
const H = 280;
for (const N of [100, 1000, 5000]) {
  const sh = H / N;
  let t = performance.now();
  const out: any[] = new Array(N);
  bisect(M, 0, N, sh, out, 0);
  const t3d = performance.now() - t;
  let vol = 0, nonMan = 0, tris = 0;
  for (const l of out){ vol += l.volume(); if (l.status() !== "NoError") nonMan++; tris += l.numTri(); }

  t = performance.now();
  let ok = 0;
  for (let i = 0; i < N; i++){
    const cs = M.slice(sh * 0.5 + i * ((H - sh) / Math.max(1, N - 1)));
    if (!cs.isEmpty()){ cs.extrude(sh); ok++; }
  }
  const t25 = performance.now() - t;
  console.log(`N=${N} solid3d(bisect) ${t3d.toFixed(0)}ms  vol sum ${vol.toFixed(1)} (orig ${M.volume().toFixed(1)}) nonManifold ${nonMan} tris ${tris} | contour25d ${t25.toFixed(0)}ms ok ${ok}`);
}
