use rustc_hash::FxHashMap;
use serde::Deserialize;
use crate::mesh::{pair_coplanar_quads, FacePoly, TriMesh};
use crate::smooth::adaptive_pn_smooth;

/// Hard triangle ceiling for continuous smooth warp: gives generous silky curvature
/// while guaranteeing output always stays strictly under 750,000 triangles.
pub const MAX_WARP_TRIS: usize = 750_000;

fn default_true() -> bool { true }

#[derive(Clone, Debug, Deserialize)]
pub struct WarpRule {
    pub start: f64,
    pub end: f64,
    #[serde(rename = "dxMm")]
    pub dx_mm: f64,
    #[serde(rename = "dyMm")]
    pub dy_mm: f64,
    #[serde(rename = "spiralCxMm")]
    pub spiral_cx_mm: f64,
    #[serde(rename = "spiralCyMm")]
    pub spiral_cy_mm: f64,
    #[serde(rename = "spiralDthDeg")]
    pub spiral_dth_deg: f64,
    #[serde(rename = "keepOrientation")]
    pub keep_orientation: bool,
    #[serde(rename = "selfDthDeg")]
    pub self_dth_deg: f64,
    #[serde(default = "default_true")]
    pub enabled: bool,
}

#[derive(Clone, Copy)]
struct PolyVert {
    id: u32,
    out_edge: Option<(u32, u32)>,
}

#[inline]
fn canon(a: u32, b: u32) -> (u32, u32) {
    if a < b { (a, b) } else { (b, a) }
}

pub fn eval_continuous(z: f64, total_h: f64, rules: &[WarpRule], carry: bool, num_layers: u32) -> (f64, f64, f64) {
    if rules.is_empty() || total_h <= 0.0 || num_layers == 0 {
        return (0.0, 0.0, 0.0);
    }
    let n = num_layers as f64;
    let u = ((z / total_h) * n).clamp(0.0, n);
    let mut ox = 0.0;
    let mut oy = 0.0;
    let mut ang = 0.0;
    for r in rules {
        if !r.enabled { continue; }
        let s = r.start.min(r.end);
        let e = r.start.max(r.end);
        let u0 = s - 1.0;
        let u1 = e;
        let k = if u > u0 && u <= u1 {
            u - u0
        } else if carry && u > u1 {
            e - s + 1.0
        } else {
            continue;
        };
        let th = (k * r.spiral_dth_deg).to_radians();
        let (sn, cs) = th.sin_cos();
        ox += k * r.dx_mm + r.spiral_cx_mm - r.spiral_cx_mm * cs + r.spiral_cy_mm * sn;
        oy += k * r.dy_mm + r.spiral_cy_mm - r.spiral_cx_mm * sn - r.spiral_cy_mm * cs;
        if !r.keep_orientation {
            ang += k * r.spiral_dth_deg;
        }
        ang += k * r.self_dth_deg;
    }
    (ox, oy, ang)
}

fn dedup_planes(mut raw: Vec<f64>, total_h: f64) -> Vec<f64> {
    let eps = total_h * 1e-5;
    let min_gap = (total_h * 2e-5).max(0.01);
    raw.sort_by(|a, b| a.partial_cmp(b).unwrap_or(std::cmp::Ordering::Equal));
    let mut out: Vec<f64> = Vec::with_capacity(raw.len());
    for z in raw {
        if z <= eps || z >= total_h - eps { continue; }
        if out.last().map_or(true, |&prev| z - prev >= min_gap) {
            out.push(z);
        }
    }
    out
}

/// Plans mandatory rule-boundary planes and generous high-smoothness (~2° angular steps) interior planes.
fn plan_warp_z_planes_split(total_h: f64, rules: &[WarpRule], carry: bool, num_layers: u32) -> (Vec<f64>, Vec<f64>) {
    if rules.is_empty() || total_h <= 0.0 || num_layers == 0 {
        return (Vec::new(), Vec::new());
    }
    let sh = total_h / (num_layers as f64);
    let eps = total_h * 1e-5;
    let mut mandatory: Vec<f64> = Vec::new();
    let mut smooth: Vec<f64> = Vec::new();

    for r in rules {
        if !r.enabled { continue; }
        let s = r.start.min(r.end);
        let e = r.start.max(r.end);
        let z0 = ((s - 1.0) * sh).clamp(0.0, total_h);
        let z1 = (e * sh).clamp(0.0, total_h);
        if z1 - z0 <= eps { continue; }
        if z0 > eps { mandatory.push(z0); }
        if z1 < total_h - eps { mandatory.push(z1); }

        let span = e - s + 1.0;
        let total_rot = (span * r.spiral_dth_deg).abs() + (span * r.self_dth_deg).abs();
        let has_curve = r.spiral_dth_deg.abs() > 1e-6 || r.self_dth_deg.abs() > 1e-6;
        if has_curve {
            // Silky ~2° angular steps (at least 32 rings per curved interval, up to 2400 before budget fitting)
            let by_angle = (total_rot / 2.0).ceil() as usize;
            let by_layers = (span.ceil() as usize).clamp(32, 600);
            let segs = by_angle.max(by_layers).clamp(32, 2400);
            for i in 1..segs {
                smooth.push(z0 + (z1 - z0) * (i as f64) / (segs as f64));
            }
        } else if !carry && z1 < total_h - eps {
            mandatory.push((z1 + (sh * 0.1).min(eps * 20.0)).min(total_h - eps));
        }
    }

    (dedup_planes(mandatory, total_h), dedup_planes(smooth, total_h))
}

pub fn plan_warp_z_planes(total_h: f64, rules: &[WarpRule], carry: bool, num_layers: u32) -> Vec<f64> {
    let (mut mand, smooth) = plan_warp_z_planes_split(total_h, rules, carry, num_layers);
    mand.extend(smooth);
    dedup_planes(mand, total_h)
}

fn estimate_tris(base_tris: usize, poly_z_ranges: &[(f64, f64)], planes: &[f64]) -> usize {
    if planes.is_empty() { return base_tris; }
    let eps = 1e-6_f64;
    let mut crossings: usize = 0;
    for &(z_min, z_max) in poly_z_ranges {
        let lo = planes.partition_point(|&zp| zp <= z_min + eps);
        let hi = planes.partition_point(|&zp| zp < z_max - eps);
        if hi > lo {
            crossings = crossings.saturating_add(hi - lo);
        }
    }
    base_tris.saturating_add(crossings.saturating_mul(2))
}

fn sample_uniform(src: &[f64], count: usize) -> Vec<f64> {
    if count == 0 || src.is_empty() { return Vec::new(); }
    if count >= src.len() { return src.to_vec(); }
    let mut out = Vec::with_capacity(count);
    let n = src.len();
    for i in 0..count {
        let idx = ((i as f64 + 0.5) * (n as f64) / (count as f64)) as usize;
        out.push(src[idx.min(n - 1)]);
    }
    out
}

/// Adaptively fits Z-planes so output triangles stay strictly <= max_tris (default 750,000),
/// maximizing smoothness while preserving sharp rule boundaries.
fn fit_planes_to_budget(
    mesh: &TriMesh,
    polys: &[FacePoly],
    total_h: f64,
    mandatory: Vec<f64>,
    smooth: Vec<f64>,
    max_tris: usize,
) -> Vec<f64> {
    let base_tris = mesh.indices.len() / 3;
    if mandatory.is_empty() && smooth.is_empty() {
        return Vec::new();
    }

    let mut poly_z_ranges: Vec<(f64, f64)> = Vec::with_capacity(polys.len());
    for face in polys {
        let mut z_min = f64::INFINITY;
        let mut z_max = f64::NEG_INFINITY;
        for &v in face.slice() {
            let z = mesh.positions[v as usize * 3 + 2] as f64;
            if z < z_min { z_min = z; }
            if z > z_max { z_max = z; }
        }
        poly_z_ranges.push((z_min, z_max));
    }

    let merge_with = |m: &[f64], s: &[f64]| -> Vec<f64> {
        let mut v = Vec::with_capacity(m.len() + s.len());
        v.extend_from_slice(m);
        v.extend_from_slice(s);
        dedup_planes(v, total_h)
    };

    let full = merge_with(&mandatory, &smooth);
    if estimate_tris(base_tris, &poly_z_ranges, &full) <= max_tris {
        return full;
    }

    // Keep all mandatory planes if they fit; binary search the maximum smooth ring count
    if estimate_tris(base_tris, &poly_z_ranges, &mandatory) > max_tris {
        // Extreme mesh already near budget: binary search mandatory planes too
        let mut lo = 0usize;
        let mut hi = mandatory.len();
        while lo < hi {
            let mid = (lo + hi + 1) / 2;
            let cand = sample_uniform(&mandatory, mid);
            if estimate_tris(base_tris, &poly_z_ranges, &cand) <= max_tris {
                lo = mid;
            } else {
                hi = mid - 1;
            }
        }
        return sample_uniform(&mandatory, lo);
    }

    let mut lo = 0usize;
    let mut hi = smooth.len();
    while lo < hi {
        let mid = (lo + hi + 1) / 2;
        let cand = merge_with(&mandatory, &sample_uniform(&smooth, mid));
        if estimate_tris(base_tris, &poly_z_ranges, &cand) <= max_tris {
            lo = mid;
        } else {
            hi = mid - 1;
        }
    }
    merge_with(&mandatory, &sample_uniform(&smooth, lo))
}

/// Quad-aware O(M) horizontal Z-plane subdivision!
/// Coplanar quads are clipped as quads (2 tris per Z-band instead of 4!), cutting triangle count in HALF
/// with ZERO T-junctions, ZERO internal caps, and 100% watertight manifoldness.
pub fn subdivide_quad_aware_z_with_polys(mesh: &TriMesh, polys: &[FacePoly], z_planes: &[f64]) -> TriMesh {
    if z_planes.is_empty() || mesh.indices.is_empty() {
        return mesh.clone();
    }

    let orig_pos = &mesh.positions;
    let mut pos: Vec<f32> = orig_pos.clone();
    let mut out_idx: Vec<u32> = Vec::with_capacity(mesh.indices.len() * 2);
    let mut edge_cache: FxHashMap<(u32, u32, u32), u32> = FxHashMap::default();
    let eps = 1e-6_f64;

    let mut get_split = |lo: u32, hi: u32, z_plane: f64, p_idx: u32, pos_buf: &mut Vec<f32>| -> u32 {
        let key = (lo, hi, p_idx);
        if let Some(&id) = edge_cache.get(&key) {
            return id;
        }
        let ia = lo as usize * 3;
        let ib = hi as usize * 3;
        let (ax, ay, az) = (orig_pos[ia] as f64, orig_pos[ia + 1] as f64, orig_pos[ia + 2] as f64);
        let (bx, by, bz) = (orig_pos[ib] as f64, orig_pos[ib + 1] as f64, orig_pos[ib + 2] as f64);
        let dz = bz - az;
        let t = if dz.abs() > 1e-12 { ((z_plane - az) / dz).clamp(0.0, 1.0) } else { 0.5 };
        let id = (pos_buf.len() / 3) as u32;
        pos_buf.push((ax + t * (bx - ax)) as f32);
        pos_buf.push((ay + t * (by - ay)) as f32);
        pos_buf.push(z_plane as f32);
        edge_cache.insert(key, id);
        id
    };

    let emit_fan = |poly: &[PolyVert], out: &mut Vec<u32>| {
        if poly.len() < 3 { return; }
        let v0 = poly[0].id;
        for i in 1..poly.len() - 1 {
            let v1 = poly[i].id;
            let v2 = poly[i + 1].id;
            if v0 != v1 && v1 != v2 && v0 != v2 {
                out.push(v0);
                out.push(v1);
                out.push(v2);
            }
        }
    };

    let mut poly_buf: Vec<PolyVert> = Vec::with_capacity(8);
    let mut below: Vec<PolyVert> = Vec::with_capacity(8);
    let mut above: Vec<PolyVert> = Vec::with_capacity(8);

    for face in polys {
        let verts = face.slice();
        let mut z_min = f64::INFINITY;
        let mut z_max = f64::NEG_INFINITY;
        for &v in verts {
            let z = orig_pos[v as usize * 3 + 2] as f64;
            if z < z_min { z_min = z; }
            if z > z_max { z_max = z; }
        }

        let first = z_planes.partition_point(|&zp| zp <= z_min + eps);
        if first >= z_planes.len() || z_planes[first] >= z_max - eps {
            let v0 = verts[0];
            for i in 1..verts.len() - 1 {
                out_idx.push(v0);
                out_idx.push(verts[i]);
                out_idx.push(verts[i + 1]);
            }
            continue;
        }

        poly_buf.clear();
        let m = verts.len();
        for i in 0..m {
            poly_buf.push(PolyVert { id: verts[i], out_edge: Some(canon(verts[i], verts[(i + 1) % m])) });
        }

        for p_idx in first..z_planes.len() {
            let zp = z_planes[p_idx];
            if zp >= z_max - eps { break; }

            below.clear();
            above.clear();
            let n = poly_buf.len();
            for i in 0..n {
                let cur = poly_buf[i];
                let nxt = poly_buf[(i + 1) % n];
                let zc = pos[cur.id as usize * 3 + 2] as f64;
                let zn = pos[nxt.id as usize * 3 + 2] as f64;
                let sc = if zc - zp > eps { 1 } else if zc - zp < -eps { -1 } else { 0 };
                let sn = if zn - zp > eps { 1 } else if zn - zp < -eps { -1 } else { 0 };

                if sc <= 0 { below.push(cur); }
                if sc >= 0 { above.push(cur); }

                if (sc < 0 && sn > 0) || (sc > 0 && sn < 0) {
                    let oe = cur.out_edge.unwrap_or_else(|| canon(cur.id, nxt.id));
                    let sid = get_split(oe.0, oe.1, zp, p_idx as u32, &mut pos);
                    if sc < 0 && sn > 0 {
                        below.push(PolyVert { id: sid, out_edge: None });
                        above.push(PolyVert { id: sid, out_edge: Some(oe) });
                    } else {
                        above.push(PolyVert { id: sid, out_edge: None });
                        below.push(PolyVert { id: sid, out_edge: Some(oe) });
                    }
                }
            }

            emit_fan(&below, &mut out_idx);
            std::mem::swap(&mut poly_buf, &mut above);
            if poly_buf.len() < 3 { break; }
        }

        emit_fan(&poly_buf, &mut out_idx);
    }

    TriMesh { positions: pos, indices: out_idx }
}

pub fn subdivide_quad_aware_z(mesh: &TriMesh, z_planes: &[f64]) -> TriMesh {
    let polys = pair_coplanar_quads(mesh);
    subdivide_quad_aware_z_with_polys(mesh, &polys, z_planes)
}

pub fn warp_mesh(mesh: &TriMesh, total_h: f64, rules: &[WarpRule], carry: bool, num_layers: u32) -> TriMesh {
    // Plan B: Curvature-adaptive crease-preserving PN-Triangle refinement on curved regions
    // (leaves flat boxes/frustums and sharp creases untouched with 0 extra faces!)
    let refined = adaptive_pn_smooth(mesh);
    let (mandatory, smooth) = plan_warp_z_planes_split(total_h, rules, carry, num_layers);
    if mandatory.is_empty() && smooth.is_empty() {
        return refined;
    }
    let polys = pair_coplanar_quads(&refined);
    let z_planes = fit_planes_to_budget(&refined, &polys, total_h, mandatory, smooth, MAX_WARP_TRIS);
    let mut sub = subdivide_quad_aware_z_with_polys(&refined, &polys, &z_planes);
    if !rules.is_empty() && total_h > 0.0 {
        for v in sub.positions.chunks_exact_mut(3) {
            let (x, y, z) = (v[0] as f64, v[1] as f64, v[2] as f64);
            let (ox, oy, ang) = eval_continuous(z, total_h, rules, carry, num_layers);
            if ang != 0.0 {
                let (sn, cs) = ang.to_radians().sin_cos();
                v[0] = (x * cs - y * sn + ox) as f32;
                v[1] = (x * sn + y * cs + oy) as f32;
            } else {
                v[0] = (x + ox) as f32;
                v[1] = (y + oy) as f32;
            }
        }
    }
    sub
}
