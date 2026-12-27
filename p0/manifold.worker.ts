import Module from "manifold-3d";
import wasmUrl from "manifold-3d/manifold.wasm?url";
self.onmessage = async () => {
  try {
    const t0 = performance.now();
    const wasm = await Module({ locateFile: () => wasmUrl }); wasm.setup();
    const { Manifold } = wasm;
    const m = Manifold.union([Manifold.cylinder(260, 20, 20, 64), Manifold.sphere(20, 64).translate([0, 0, 260])]);
    const [top, bot] = m.splitByPlane([0, 0, 1], 100);
    const cs = m.slice(50);
    (self as any).postMessage({ ok: true, loadMs: Math.round(performance.now() - t0), tris: m.numTri(),
      volSplit: +(top.volume() + bot.volume()).toFixed(2), vol: +m.volume().toFixed(2), sliceArea: +cs.area().toFixed(2),
      hasDom: typeof document !== "undefined" });
  } catch (e) { (self as any).postMessage({ ok: false, err: String((e as Error).stack ?? e) }); }
};
