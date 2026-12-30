import { BufferGeometry, Color, Group, LineBasicMaterial, LineSegments, Float32BufferAttribute } from "three";
import { CSS2DObject } from "three/examples/jsm/renderers/CSS2DRenderer.js";
import { ticks } from "../core/ticks";
import type { Dims } from "../core/dims";

const fmt = (v: number) => (Math.abs(v) >= 100 || Number.isInteger(v) ? String(+v.toFixed(1)) : v.toFixed(1));

/**
 * Architectural build-plate grid and calibrated dimension axes (Z-up, mm).
 * Rule origin (model XY center) is marked with the signature copper crosshair.
 */
export function buildAxes(d: Dims, gridColor: string): Group {
  const g = new Group();
  const [ox, oy, oz] = d.min;
  const [W, D, H] = d.size;

  const label = (text: string, x: number, y: number, z: number, cls = "") => {
    const el = document.createElement("div");
    el.className = "axis-label " + cls;
    el.textContent = text;
    const o = new CSS2DObject(el);
    o.position.set(x, y, z);
    g.add(o);
  };

  const seg = (pts: number[], color: string | Color, opacity = 1) => {
    const geo = new BufferGeometry();
    geo.setAttribute("position", new Float32BufferAttribute(pts, 3));
    g.add(new LineSegments(geo, new LineBasicMaterial({ color, transparent: opacity < 1, opacity })));
  };

  const tx = ticks(W);
  const ty = ticks(D);
  const tz = ticks(H);

  // Thin out intermediate tick labels so numbers never collide at any aspect ratio
  const thinLabels = (arr: number[], maxVal: number) => {
    const stride = arr.length > 5 ? Math.ceil(arr.length / 4) : 1;
    return arr.filter((v, idx) => idx % stride === 0 && maxVal - v > maxVal * 0.22);
  };
  const lx = thinLabels(tx, W);
  const ly = thinLabels(ty, D);
  const lz = thinLabels(tz, H);

  // Subtle calibrated build-plate grid on the XY floor
  const grid: number[] = [];
  for (const v of [...tx, W]) grid.push(ox + v, oy, oz, ox + v, oy + D, oz);
  for (const v of [...ty, D]) grid.push(ox, oy + v, oz, ox + W, oy + v, oz);
  seg(grid, gridColor, 0.85);

  // Outer perimeter hairline frame slightly deeper than interior grid for crisp grounding
  const frameCol = new Color(gridColor).offsetHSL(0, 0, -0.10);
  seg(
    [
      ox, oy, oz, ox + W, oy, oz,
      ox + W, oy, oz, ox + W, oy + D, oz,
      ox + W, oy + D, oz, ox, oy + D, oz,
      ox, oy + D, oz, ox, oy, oz,
    ],
    frameCol,
    0.9
  );

  // Harmonized warm Morandi axis lines
  seg([ox, oy, oz, ox + W, oy, oz], "#B86F63");
  seg([ox, oy, oz, ox, oy + D, oz], "#6D8A70");
  seg([ox, oy, oz, ox, oy, oz + H], "#6A849E");

  const m = Math.max(W, D, H) * 0.018 + 0.6;
  const tk: number[] = [];
  for (const v of tx) tk.push(ox + v, oy, oz, ox + v, oy - m, oz);
  for (const v of ty) tk.push(ox, oy + v, oz, ox - m, oy + v, oz);
  for (const v of tz) tk.push(ox, oy, oz + v, ox - m, oy - m, oz + v);
  for (const v of lx) label(fmt(v), ox + v, oy - m * 2.2, oz);
  for (const v of ly) if (v > 0) label(fmt(v), ox - m * 2.2, oy + v, oz);
  for (const v of lz) if (v > 0) label(fmt(v), ox - m * 2.2, oy - m * 2.2, oz + v);
  seg(tk, "#8E8479", 0.85);

  // Endpoint dimension callouts
  label(fmt(W), ox + W, oy - m * 2.2, oz, "end");
  label(fmt(D), ox - m * 2.2, oy + D, oz, "end");
  label(fmt(H), ox - m * 2.2, oy - m * 2.2, oz + H, "end");
  label("X", ox + W + m * 3.8, oy, oz, "title x");
  label("Y", ox, oy + D + m * 3.8, oz, "title y");
  label("Z", ox, oy, oz + H + m * 3.8, "title z");

  // Signature muted terracotta crosshair at rule origin (model XY center)
  const c = Math.max(W, D) * 0.045 + 1.2;
  seg([-c, 0, oz + 0.05, c, 0, oz + 0.05, 0, -c, oz + 0.05, 0, c, oz + 0.05], "#9A6852");
  return g;
}

export function disposeGroup(g: Group) {
  g.traverse(o => {
    const anyO = o as unknown as { geometry?: BufferGeometry; material?: { dispose(): void }; element?: HTMLElement };
    anyO.geometry?.dispose();
    anyO.material?.dispose();
    if (anyO.element) anyO.element.remove();
  });
  g.clear();
}
