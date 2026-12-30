/** Demo meshes (dimensions in mm, outward CCW, strictly watertight manifold). */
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

/**
 * Plan A: Pole-free concentric quad-cap hemisphere on a 96-segment cylinder (40 x 40 x 280 mm).
 * - Eliminates the valence-64 UV pole fan at the dome apex using a 24x24 Shirley-Chiu concentric quad grid
 *   covering polar angles 0..45° (valence 4 at apex, zero pinching, 3.75° uniform meridian/radial steps).
 * - Connects seamlessly (sharing exact boundary vertex indices) to a 12-ring lower dome belt (45..90°),
 *   a 96-quad cylinder wall (z = 0..260), and a flat bottom cap at z = 0.
 */
export function demoCylinderHemisphere(): DemoMesh {
  const R = 20, L = 260;
  const M = 12;              // half-grid size -> 24x24 polar quad cap -> 8*M = 96 boundary verts
  const N = 2 * M;           // 24
  const seg = 8 * M;         // 96 circumference segments (3.75° per step)
  const capPhi = Math.PI / 4; // 45° polar cap boundary
  const beltRings = 12;      // 45°..90° in 12 steps (3.75° per ring)

  const pos: number[] = [];
  const idx: number[] = [];

  // 1. Polar quad cap (25 x 25 vertices, exact Shirley-Chiu concentric square -> spherical cap)
  const gridId = (ix: number, iy: number) => iy * (N + 1) + ix;
  for (let iy = 0; iy <= N; iy++) {
    const v = (iy - M) / M;
    for (let ix = 0; ix <= N; ix++) {
      const u = (ix - M) / M;
      let rNorm = 0;
      let theta = 0;
      if (u !== 0 || v !== 0) {
        if (Math.abs(u) >= Math.abs(v)) {
          if (u > 0) { rNorm = u; theta = (Math.PI / 4) * (v / u); }
          else { rNorm = -u; theta = Math.PI + (Math.PI / 4) * (v / u); }
        } else {
          if (v > 0) { rNorm = v; theta = Math.PI / 2 - (Math.PI / 4) * (u / v); }
          else { rNorm = -v; theta = (3 * Math.PI) / 2 - (Math.PI / 4) * (u / v); }
        }
      }
      const phi = rNorm * capPhi;
      const sinP = Math.sin(phi);
      pos.push(R * sinP * Math.cos(theta), R * sinP * Math.sin(theta), L + R * Math.cos(phi));
    }
  }

  // Symmetric CCW quad triangulation for the polar cap (outward normal = +Z)
  for (let iy = 0; iy < N; iy++) {
    for (let ix = 0; ix < N; ix++) {
      const a = gridId(ix, iy);
      const b = gridId(ix + 1, iy);
      const c = gridId(ix + 1, iy + 1);
      const d = gridId(ix, iy + 1);
      // Split symmetrically around the apex (M, M)
      const diagAC = (ix < M) === (iy < M);
      if (diagAC) {
        idx.push(a, b, c, a, c, d);
      } else {
        idx.push(a, b, d, b, c, d);
      }
    }
  }

  // Ordered 96-vertex boundary loop of the polar cap (CCW from above, starting at theta = -pi/4 -> +7pi/4)
  const capBoundary: number[] = [];
  for (let iy = 0; iy < N; iy++) capBoundary.push(gridId(N, iy));       // right edge: -pi/4 -> +pi/4
  for (let ix = N; ix > 0; ix--) capBoundary.push(gridId(ix, N));       // top edge:   +pi/4 -> 3pi/4
  for (let iy = N; iy > 0; iy--) capBoundary.push(gridId(0, iy));       // left edge:  3pi/4 -> 5pi/4
  for (let ix = 0; ix < N; ix++) capBoundary.push(gridId(ix, 0));       // bottom edge:5pi/4 -> 7pi/4

  // Helper to emit a 96-vertex latitude ring matching capBoundary's exact angle sequence
  const addRing = (radius: number, z: number): number[] => {
    const startId = pos.length / 3;
    const ring: number[] = new Array(seg);
    for (let s = 0; s < seg; s++) {
      const theta = -Math.PI / 4 + (2 * Math.PI * s) / seg;
      pos.push(radius * Math.cos(theta), radius * Math.sin(theta), z);
      ring[s] = startId + s;
    }
    return ring;
  };

  // Stitch two rings (upper -> lower) with outward CCW quads
  const stitchRings = (upper: number[], lower: number[]) => {
    for (let s = 0; s < seg; s++) {
      const sn = (s + 1) % seg;
      const u0 = upper[s]!, u1 = upper[sn]!;
      const l0 = lower[s]!, l1 = lower[sn]!;
      idx.push(l0, l1, u1, l0, u1, u0);
    }
  };

  // 2. Lower hemisphere belt (45° -> 90° equator at z = L)
  let prevRing = capBoundary;
  for (let k = 1; k <= beltRings; k++) {
    const phi = capPhi + ((Math.PI / 2 - capPhi) * k) / beltRings;
    const curRing = addRing(R * Math.sin(phi), L + R * Math.cos(phi));
    stitchRings(prevRing, curRing);
    prevRing = curRing;
  }

  // 3. Cylinder straight wall (z = L -> z = 0)
  const bottomRing = addRing(R, 0);
  stitchRings(prevRing, bottomRing);

  // 4. Flat bottom cap at z = 0 (outward normal = -Z)
  const bottomCenter = pos.length / 3;
  pos.push(0, 0, 0);
  for (let s = 0; s < seg; s++) {
    const sn = (s + 1) % seg;
    idx.push(bottomCenter, bottomRing[sn]!, bottomRing[s]!);
  }

  return {
    positions: Float32Array.from(pos),
    indices: Uint32Array.from(idx),
    name: "圓柱半球 28cm",
    label: "圓柱半球 28cm",
  };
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
