/** Demo meshes (same geometry as Python v3.4). Dimensions in mm. Outward CCW. */
export interface DemoMesh { positions: Float32Array; indices: Uint32Array; name: string; label: string; }

/** Revolve a (r,z) profile around Z. Profile must start and end on the axis (r = 0). */
function revolve(profile: [number, number][], seg: number): { positions: Float32Array; indices: Uint32Array } {
  const pos: number[] = [], idx: number[] = [];
  const first = profile[0]!, last = profile[profile.length - 1]!;
  pos.push(0, 0, first[1]);                                   // bottom pole
  const rings = profile.slice(1, -1);
  for (const [r, z] of rings) for (let s = 0; s < seg; s++) { const a = (2 * Math.PI * s) / seg; pos.push(r * Math.cos(a), r * Math.sin(a), z); }
  const top = pos.length / 3; pos.push(0, 0, last[1]);       // top pole
  const ring = (k: number, s: number) => 1 + k * seg + (s % seg);
  for (let s = 0; s < seg; s++) idx.push(0, ring(0, s + 1), ring(0, s));
  for (let k = 0; k + 1 < rings.length; k++) for (let s = 0; s < seg; s++) {
    idx.push(ring(k, s), ring(k, s + 1), ring(k + 1, s + 1), ring(k, s), ring(k + 1, s + 1), ring(k + 1, s));
  }
  const kl = rings.length - 1;
  for (let s = 0; s < seg; s++) idx.push(ring(kl, s), ring(kl, s + 1), top);
  return { positions: Float32Array.from(pos), indices: Uint32Array.from(idx) };
}

/** capsule r=20, cylinder 260, sliced at z=-130 with cap, shifted +130 => 40 x 40 x 280 (flat bottom, hemispherical top). */
export function demoCylinderHemisphere(): DemoMesh {
  const R = 20, L = 260, seg = 64, arc = 16;
  const prof: [number, number][] = [[0, 0], [R, 0], [R, L]];
  for (let i = 1; i < arc; i++) { const a = (Math.PI / 2) * (i / arc); prof.push([R * Math.cos(a), L + R * Math.sin(a)]); }
  prof.push([0, L + R]);
  return { ...revolve(prof, seg), name: "圓柱半球 28cm", label: "圓柱半球 28cm" };
}

export function demoBox(): DemoMesh {
  const x = 20, y = 20, h = 200;
  const p = [-x, -y, 0, x, -y, 0, x, y, 0, -x, y, 0, -x, -y, h, x, -y, h, x, y, h, -x, y, h];
  const f = [0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7, 0, 1, 5, 0, 5, 4, 1, 2, 6, 1, 6, 5, 2, 3, 7, 2, 7, 6, 3, 0, 4, 3, 4, 7];
  return { positions: Float32Array.from(p), indices: Uint32Array.from(f), name: "長方柱 20cm", label: "長方柱 20cm" };
}

export function demoFrustum(): DemoMesh {
  const p = [-50, -50, 0, 50, -50, 0, 50, 50, 0, -50, 50, 0, -20, -20, 80, 20, -20, 80, 20, 20, 80, -20, 20, 80];
  const f = [0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7, 0, 1, 5, 0, 5, 4, 1, 2, 6, 1, 6, 5, 2, 3, 7, 2, 7, 6, 3, 0, 4, 3, 4, 7];
  return { positions: Float32Array.from(p), indices: Uint32Array.from(f), name: "梯形台 8cm", label: "梯形台 8cm" };
}

/** High-poly UV sphere (bench / tests). Radius R, nu x nv segments, outward CCW. */
export function demoSphere(R: number, nu: number, nv: number): DemoMesh {
  const prof: [number, number][] = [[0, -R]];
  for (let k = 1; k < nv; k++) { const a = (Math.PI * k) / nv; prof.push([R * Math.sin(a), -R * Math.cos(a)]); }
  prof.push([0, R]);
  const m = revolve(prof, nu);
  for (let i = 2; i < m.positions.length; i += 3) m.positions[i]! += R; // sit on z = 0
  return { ...m, name: `球體 ${nu}x${nv}`, label: "sphere" };
}
