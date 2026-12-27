use rustc_hash::FxHashMap;

#[derive(Clone, Debug)]
pub struct TriMesh {
    pub positions: Vec<f32>,
    pub indices: Vec<u32>,
}

#[derive(Clone, Debug)]
pub enum FacePoly {
    Tri([u32; 3]),
    Quad([u32; 4]),
}

impl FacePoly {
    #[inline]
    pub fn slice(&self) -> &[u32] {
        match self {
            FacePoly::Tri(v) => v,
            FacePoly::Quad(v) => v,
        }
    }
}

pub fn bbox_of(pos: &[f32]) -> ([f32; 3], [f32; 3]) {
    let mut mn = [f32::INFINITY; 3];
    let mut mx = [f32::NEG_INFINITY; 3];
    for c in pos.chunks_exact(3) {
        for k in 0..3 {
            if c[k] < mn[k] { mn[k] = c[k]; }
            if c[k] > mx[k] { mx[k] = c[k]; }
        }
    }
    (mn, mx)
}

pub fn signed_volume(m: &TriMesh) -> f64 {
    let p = &m.positions;
    let mut vol = 0.0_f64;
    for tri in m.indices.chunks_exact(3) {
        let a = tri[0] as usize * 3;
        let b = tri[1] as usize * 3;
        let c = tri[2] as usize * 3;
        let (ax, ay, az) = (p[a] as f64, p[a + 1] as f64, p[a + 2] as f64);
        let (bx, by, bz) = (p[b] as f64, p[b + 1] as f64, p[b + 2] as f64);
        let (cx, cy, cz) = (p[c] as f64, p[c + 1] as f64, p[c + 2] as f64);
        vol += ax * (by * cz - bz * cy) - ay * (bx * cz - bz * cx) + az * (bx * cy - by * cx);
    }
    vol / 6.0
}

pub fn edge_stats(m: &TriMesh) -> (u32, u32) {
    let mut cnt: FxHashMap<(u32, u32), u32> = FxHashMap::default();
    cnt.reserve(m.indices.len() / 2);
    for tri in m.indices.chunks_exact(3) {
        for k in 0..3 {
            let a = tri[k];
            let b = tri[(k + 1) % 3];
            let key = if a < b { (a, b) } else { (b, a) };
            *cnt.entry(key).or_insert(0) += 1;
        }
    }
    let mut open = 0u32;
    let mut non_manifold = 0u32;
    for &c in cnt.values() {
        if c == 1 { open += 1; }
        else if c > 2 { non_manifold += 1; }
    }
    (open, non_manifold)
}

/// 27-neighbor spatial hash vertex weld + degenerate face removal + vertex compaction.
pub fn weld_and_clean(positions: &[f32], indices: &[u32], tol_override: Option<f32>) -> TriMesh {
    if positions.is_empty() || indices.is_empty() {
        return TriMesh { positions: Vec::new(), indices: Vec::new() };
    }
    let (mn, mx) = bbox_of(positions);
    let diag = ((mx[0] - mn[0]).powi(2) + (mx[1] - mn[1]).powi(2) + (mx[2] - mn[2]).powi(2)).sqrt().max(1e-6);
    let tol = tol_override.unwrap_or(diag * 1e-6).max(1e-7);
    let tol2 = (tol as f64) * (tol as f64);
    let inv_tol = 1.0 / (tol as f64);

    let nv = positions.len() / 3;
    let mut buckets: FxHashMap<(i64, i64, i64), Vec<u32>> = FxHashMap::default();
    buckets.reserve(nv);
    let mut remap = vec![0u32; nv];
    let mut pos: Vec<f32> = Vec::with_capacity(positions.len());

    for i in 0..nv {
        let x = positions[i * 3] as f64;
        let y = positions[i * 3 + 1] as f64;
        let z = positions[i * 3 + 2] as f64;
        let gx = (x * inv_tol).floor() as i64;
        let gy = (y * inv_tol).floor() as i64;
        let gz = (z * inv_tol).floor() as i64;

        let mut found = u32::MAX;
        'search: for dx in -1..=1 {
            for dy in -1..=1 {
                for dz in -1..=1 {
                    if let Some(list) = buckets.get(&(gx + dx, gy + dy, gz + dz)) {
                        for &id in list {
                            let idx = id as usize * 3;
                            let px = pos[idx] as f64 - x;
                            let py = pos[idx + 1] as f64 - y;
                            let pz = pos[idx + 2] as f64 - z;
                            if px * px + py * py + pz * pz <= tol2 {
                                found = id;
                                break 'search;
                            }
                        }
                    }
                }
            }
        }
        if found == u32::MAX {
            found = (pos.len() / 3) as u32;
            pos.push(positions[i * 3]);
            pos.push(positions[i * 3 + 1]);
            pos.push(positions[i * 3 + 2]);
            buckets.entry((gx, gy, gz)).or_default().push(found);
        }
        remap[i] = found;
    }

    let area2_eps = 1e-22 * (diag as f64).powi(4);
    let mut clean_idx: Vec<u32> = Vec::with_capacity(indices.len());
    for tri in indices.chunks_exact(3) {
        let a = remap[tri[0] as usize];
        let b = remap[tri[1] as usize];
        let c = remap[tri[2] as usize];
        if a == b || b == c || a == c { continue; }
        let (ai, bi, ci) = (a as usize * 3, b as usize * 3, c as usize * 3);
        let ux = pos[bi] as f64 - pos[ai] as f64;
        let uy = pos[bi + 1] as f64 - pos[ai + 1] as f64;
        let uz = pos[bi + 2] as f64 - pos[ai + 2] as f64;
        let vx = pos[ci] as f64 - pos[ai] as f64;
        let vy = pos[ci + 1] as f64 - pos[ai + 1] as f64;
        let vz = pos[ci + 2] as f64 - pos[ai + 2] as f64;
        let cx = uy * vz - uz * vy;
        let cy = uz * vx - ux * vz;
        let cz = ux * vy - uy * vx;
        if cx * cx + cy * cy + cz * cz <= area2_eps { continue; }
        clean_idx.push(a);
        clean_idx.push(b);
        clean_idx.push(c);
    }

    // Compact unused vertices
    let mut used = vec![u32::MAX; pos.len() / 3];
    let mut out_pos: Vec<f32> = Vec::with_capacity(pos.len());
    let mut out_idx: Vec<u32> = Vec::with_capacity(clean_idx.len());
    for v in clean_idx {
        let vi = v as usize;
        let u = if used[vi] != u32::MAX {
            used[vi]
        } else {
            let nu = (out_pos.len() / 3) as u32;
            used[vi] = nu;
            out_pos.push(pos[vi * 3]);
            out_pos.push(pos[vi * 3 + 1]);
            out_pos.push(pos[vi * 3 + 2]);
            nu
        };
        out_idx.push(u);
    }

    TriMesh { positions: out_pos, indices: out_idx }
}

/// Pairs coplanar adjacent triangles sharing an interior diagonal into exact convex quads.
/// Eliminates the 2x triangle blowup caused by horizontal planes intersecting diagonal quad edges!
pub fn pair_coplanar_quads(m: &TriMesh) -> Vec<FacePoly> {
    let nt = m.indices.len() / 3;
    let p = &m.positions;
    if nt == 0 { return Vec::new(); }

    let mut normals: Vec<[f64; 3]> = Vec::with_capacity(nt);
    // Map undirected edge (lo, hi) -> list of (tri_idx, opposite_vertex, directed_lo_to_hi)
    let mut edge_adj: FxHashMap<(u32, u32), Vec<(usize, u32)>> = FxHashMap::default();
    edge_adj.reserve(nt * 2);

    for t in 0..nt {
        let v0 = m.indices[t * 3];
        let v1 = m.indices[t * 3 + 1];
        let v2 = m.indices[t * 3 + 2];
        let (a, b, c) = (v0 as usize * 3, v1 as usize * 3, v2 as usize * 3);
        let ux = p[b] as f64 - p[a] as f64;
        let uy = p[b + 1] as f64 - p[a + 1] as f64;
        let uz = p[b + 2] as f64 - p[a + 2] as f64;
        let vx = p[c] as f64 - p[a] as f64;
        let vy = p[c + 1] as f64 - p[a + 1] as f64;
        let vz = p[c + 2] as f64 - p[a + 2] as f64;
        let mut nx = uy * vz - uz * vy;
        let mut ny = uz * vx - ux * vz;
        let mut nz = ux * vy - uy * vx;
        let len = (nx * nx + ny * ny + nz * nz).sqrt();
        if len > 1e-18 { nx /= len; ny /= len; nz /= len; }
        normals.push([nx, ny, nz]);

        let verts = [v0, v1, v2];
        for k in 0..3 {
            let ea = verts[k];
            let eb = verts[(k + 1) % 3];
            let opp = verts[(k + 2) % 3];
            let key = if ea < eb { (ea, eb) } else { (eb, ea) };
            edge_adj.entry(key).or_default().push((t, opp));
        }
    }

    // Score candidate diagonal pairs: prefer longest/diagonal edges (especially vertical-spanning diagonals!)
    let mut candidates: Vec<(f64, usize, usize, [u32; 4])> = Vec::new();
    for (&(ea, eb), adj) in &edge_adj {
        if adj.len() != 2 { continue; }
        let (t0, opp0) = adj[0];
        let (t1, opp1) = adj[1];
        if t0 == t1 || opp0 == opp1 { continue; }

        let n0 = normals[t0];
        let n1 = normals[t1];
        let dot = n0[0] * n1[0] + n0[1] * n1[1] + n0[2] * n1[2];
        if dot < 0.99999 { continue; } // must be strictly coplanar!

        // Determine CCW quad ordering from t0's winding
        let tri0 = [m.indices[t0 * 3], m.indices[t0 * 3 + 1], m.indices[t0 * 3 + 2]];
        // Find which directed edge in t0 matches (ea, eb)
        let mut q = [0u32; 4];
        let mut matched = false;
        for k in 0..3 {
            let u = tri0[k];
            let v = tri0[(k + 1) % 3];
            if (u == ea && v == eb) || (u == eb && v == ea) {
                // t0 is (u, v, opp0); shared edge is u->v in t0, so v->u in t1; opp1 lies across u->v
                q = [u, opp1, v, opp0];
                matched = true;
                break;
            }
        }
        if !matched { continue; }

        // Verify strict convexity of quad q in plane of n0
        let mut convex = true;
        for k in 0..4 {
            let i0 = q[k] as usize * 3;
            let i1 = q[(k + 1) % 4] as usize * 3;
            let i2 = q[(k + 2) % 4] as usize * 3;
            let ax = p[i1] as f64 - p[i0] as f64;
            let ay = p[i1 + 1] as f64 - p[i0 + 1] as f64;
            let az = p[i1 + 2] as f64 - p[i0 + 2] as f64;
            let bx = p[i2] as f64 - p[i1] as f64;
            let by = p[i2 + 1] as f64 - p[i1 + 1] as f64;
            let bz = p[i2 + 2] as f64 - p[i1 + 2] as f64;
            let cx = ay * bz - az * by;
            let cy = az * bx - ax * bz;
            let cz = ax * by - ay * bx;
            let s = cx * n0[0] + cy * n0[1] + cz * n0[2];
            if s <= 1e-12 {
                convex = false;
                break;
            }
        }
        if !convex { continue; }

        // Prefer pairing along the longer diagonal edge (and edges with large dz!)
        let ia = ea as usize * 3;
        let ib = eb as usize * 3;
        let dx = p[ib] as f64 - p[ia] as f64;
        let dy = p[ib + 1] as f64 - p[ia + 1] as f64;
        let dz = p[ib + 2] as f64 - p[ia + 2] as f64;
        let score = dx * dx + dy * dy + dz * dz * 2.0;
        candidates.push((score, t0, t1, q));
    }

    candidates.sort_by(|a, b| b.0.partial_cmp(&a.0).unwrap_or(std::cmp::Ordering::Equal));

    let mut paired = vec![false; nt];
    let mut polys: Vec<FacePoly> = Vec::with_capacity(nt);
    for (_, t0, t1, q) in candidates {
        if paired[t0] || paired[t1] { continue; }
        paired[t0] = true;
        paired[t1] = true;
        polys.push(FacePoly::Quad(q));
    }
    for t in 0..nt {
        if !paired[t] {
            polys.push(FacePoly::Tri([m.indices[t * 3], m.indices[t * 3 + 1], m.indices[t * 3 + 2]]));
        }
    }
    polys
}
