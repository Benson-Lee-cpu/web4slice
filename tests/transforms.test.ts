import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { computeLayerTransforms, type Rule } from "../src/core/transforms";

const cases = JSON.parse(readFileSync(new URL("./golden/cases.json", import.meta.url), "utf8"));
describe("transforms vs Python golden", () => {
  for (const c of cases) it(c.name, () => {
    const rules: Rule[] = c.rules.map((r: any) => ({
      start: r.start, end: r.end, dxMm: r.dx, dyMm: r.dy,
      spiralCxMm: r.spiral_cx, spiralCyMm: r.spiral_cy, spiralDthDeg: r.spiral_dth,
      keepOrientation: r.keep_ori, selfDthDeg: r.mesh_dth }));
    const { offsets, anglesDeg } = computeLayerTransforms(rules, c.carry, c.n);
    let maxErr = 0;
    for (let i = 0; i < c.n; i++) {
      maxErr = Math.max(maxErr, Math.abs(offsets[i*2]! - c.offsets[i][0]),
        Math.abs(offsets[i*2+1]! - c.offsets[i][1]), Math.abs(anglesDeg[i]! - c.angles[i]));
    }
    expect(maxErr).toBeLessThan(1e-9);
  });
});
