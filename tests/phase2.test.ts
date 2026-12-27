import { describe, it, expect } from "vitest";
import { rotationAligningToMinusZ } from "../src/core/rotation";
import { evaluateEnv, type Caps } from "../src/core/env";
import { needsUnitHint } from "../src/core/units";

const apply = (R: number[], v: number[]) => [0, 1, 2].map(i => R[i * 3]! * v[0]! + R[i * 3 + 1]! * v[1]! + R[i * 3 + 2]! * v[2]!);
describe("place-on-face rotation", () => {
  it("maps any unit normal to -Z and is a proper rotation", () => {
    for (const n of [[1, 0, 0], [0, 1, 0], [0.3, -0.5, 0.8], [-1, -1, -1], [0, 0, 1], [0, 0, -1], [1e-9, 0, 1]] as [number, number, number][]) {
      const R = rotationAligningToMinusZ(n), len = Math.hypot(...n), out = apply(R, n.map(x => x / len));
      expect(out[0]!).toBeCloseTo(0, 6); expect(out[1]!).toBeCloseTo(0, 6); expect(out[2]!).toBeCloseTo(-1, 6);
      const det = R[0]! * (R[4]! * R[8]! - R[5]! * R[7]!) - R[1]! * (R[3]! * R[8]! - R[5]! * R[6]!) + R[2]! * (R[3]! * R[7]! - R[4]! * R[6]!);
      expect(det).toBeCloseTo(1, 9);
    }
  });
});
describe("env check", () => {
  const ok: Caps = { webAssembly: true, worker: true, webgl2: true, multiDraw: true, webgpu: true };
  it("no issues when everything exists", () => expect(evaluateEnv(ok)).toEqual([]));
  it("WebGL2 only -> one warning", () => { const r = evaluateEnv({ ...ok, webgpu: false }); expect(r.map(x => x.level)).toEqual(["warn"]); });
  it("no multi_draw on WebGL2 -> warning", () => expect(evaluateEnv({ ...ok, webgpu: false, multiDraw: false }).length).toBe(2));
  it("no WebAssembly / no 3D -> errors", () => {
    expect(evaluateEnv({ ...ok, webAssembly: false })[0]!.level).toBe("error");
    expect(evaluateEnv({ ...ok, webgl2: false, webgpu: false }).some(x => x.level === "error")).toBe(true);
  });
});
describe("unit hint", () => {
  it("triggers below 5 mm longest edge only", () => {
    expect(needsUnitHint([0, 0, 0], [3, 2, 1])).toBe(true); expect(needsUnitHint([0, 0, 0], [5, 1, 1])).toBe(false); expect(needsUnitHint([0, 0, 0], [40, 40, 280])).toBe(false);
  });
});
