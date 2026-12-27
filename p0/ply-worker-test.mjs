import { Worker, isMainThread, parentPort } from "node:worker_threads";
import { fileURLToPath } from "node:url";
if (isMainThread) {
  const w = new Worker(fileURLToPath(import.meta.url));
  w.on("message", m => { console.log(m); process.exit(m.ok ? 0 : 1); });
  w.on("error", e => { console.log({ ok: false, err: String(e) }); process.exit(1); });
} else {
  const { PLYLoader } = await import("three/examples/jsm/loaders/PLYLoader.js");
  const hasDom = typeof document !== "undefined" || typeof window !== "undefined";
  const ascii = "ply\nformat ascii 1.0\nelement vertex 4\nproperty float x\nproperty float y\nproperty float z\nelement face 2\nproperty list uchar int vertex_indices\nend_header\n0 0 0\n1 0 0\n1 1 0\n0 1 0\n3 0 1 2\n3 0 2 3\n";
  const head = "ply\nformat binary_little_endian 1.0\nelement vertex 3\nproperty float x\nproperty float y\nproperty float z\nelement face 1\nproperty list uchar int vertex_indices\nend_header\n";
  const hb = new TextEncoder().encode(head), body = new ArrayBuffer(36 + 1 + 12), dv = new DataView(body);
  [0,0,0, 1,0,0, 0,1,0].forEach((v,i)=>dv.setFloat32(i*4, v, true)); dv.setUint8(36, 3); [0,1,2].forEach((v,i)=>dv.setInt32(37+i*4, v, true));
  const bin = new Uint8Array(hb.length + body.byteLength); bin.set(hb); bin.set(new Uint8Array(body), hb.length);
  const l = new PLYLoader();
  const a = l.parse(new TextEncoder().encode(ascii).buffer), b = l.parse(bin.buffer);
  parentPort.postMessage({ ok: true, hasDom, asciiVerts: a.attributes.position.count, asciiTris: a.index.count/3, binVerts: b.attributes.position.count, binTris: b.index.count/3 });
}
