import { describe, it, expect } from "vitest";
import { computeDims } from "../src/core/dims";
import { convexHullXY } from "../src/core/hull";
import { computeLayerTransforms, type Rule } from "../src/core/transforms";
import { ticks, niceStep } from "../src/core/ticks";

function rng(seed: number) { let s = seed; return () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296; }
const R = (o: Partial<Rule>): Rule => ({ start: 1, end: 10, dxMm: 0, dyMm: 0, spiralCxMm: 0, spiralCyMm: 0, spiralDthDeg: 0, keepOrientation: true, selfDthDeg: 0, ...o });

function check(rules: Rule[], carry: boolean, N: number) {
  const rand = rng(7);
  const layers = [] as { ok: boolean; zMin: number; zMax: number; hullXY: Float32Array; pts: Float32Array }[];
  for (let i = 0; i < N; i++) {
    const n = 200, pts = new Float32Array(n * 2);
    for (let k = 0; k < n; k++) { pts[k * 2] = (rand() - 0.5) * 80; pts[k * 2 + 1] = (rand() - 0.5) * 50 + 10; }
    layers.push({ ok: i % 7 !== 3, zMin: i * 3, zMax: i * 3 + 3.1, hullXY: convexHullXY(pts), pts });
  }
  const { offsets, anglesDeg } = computeLayerTransforms(rules, carry, N);
  const d = computeDims(layers, offsets, anglesDeg)!;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  layers.forEach((L, i) => {
    if (!L.ok) return;
    const t = anglesDeg[i]! * Math.PI / 180, c = Math.cos(t), s = Math.sin(t);
    for (let k = 0; k < L.pts.length; k += 2) {
      const x = L.pts[k]! * c - L.pts[k + 1]! * s + offsets[i * 2]!, y = L.pts[k]! * s + L.pts[k + 1]! * c + offsets[i * 2 + 1]!;
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
    }
    z0 = Math.min(z0, L.zMin); z1 = Math.max(z1, L.zMax);
  });
  for (const [a, b] of [[d.min[0], x0], [d.max[0], x1], [d.min[1], y0], [d.max[1], y1], [d.min[2], z0], [d.max[2], z1]] as const)
    expect(Math.abs(a - b)).toBeLessThan(1e-6);
}

describe("dims: hull method == brute force", () => {
  it("no rules", () => check([], true, 12));
  it("0 deg linear", () => check([R({ dxMm: 3, dyMm: -2 })], true, 12));
  it("45 deg spin", () => check([R({ selfDthDeg: 45 })], true, 12));
  it("spiral follow", () => check([R({ spiralCyMm: 20, spiralDthDeg: 5, keepOrientation: false })], true, 30));
  it("multi-rule overlap", () => check([R({ spiralCyMm: 20, spiralDthDeg: 5, keepOrientation: false }), R({ start: 4, end: 9, dxMm: 2, spiralCxMm: 15, spiralDthDeg: -8, keepOrientation: false, selfDthDeg: 3 })], true, 30));
  it("carry off", () => check([R({ start: 2, end: 6, dxMm: 4, spiralCxMm: 10, spiralCyMm: -5, spiralDthDeg: 7, keepOrientation: false })], false, 20));
});

describe("ticks", () => {
  it("start at 0, 5-10 major ticks, 1-2-5 step", () => {
    for (const max of [7, 40, 124.6, 280, 1000]) {
      const t = ticks(max); expect(t[0]).toBe(0);
      expect(t.length).toBeGreaterThanOrEqual(4); expect(t.length).toBeLessThanOrEqual(11);
      const s = niceStep(max); expect([1, 2, 5]).toContain(+(s / Math.pow(10, Math.floor(Math.log10(s)))).toFixed(6));
      expect(t[t.length - 1]!).toBeLessThan(max);
    }
  });
});
