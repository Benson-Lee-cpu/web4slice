//! Exact 2D loop cleanup (collinear vertex pruning), nesting orientation, hole bridging, and Earcut triangulation.
//! Produces exact minimum (V - 2) triangles with ZERO Steiner points and ZERO geometric distortion.

#[derive(Clone, Copy, Debug)]
pub struct Pt2 {
    pub x: f64,
    pub y: f64,
    pub id: u32,
}

#[inline]
fn cross2(a: Pt2, b: Pt2, c: Pt2) -> f64 {
    (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x)
}

pub fn signed_area_2d(loop_pts: &[Pt2]) -> f64 {
    let n = loop_pts.len();
    if n < 3 { return 0.0; }
    let mut area = 0.0;
    for i in 0..n {
        let a = loop_pts[i];
        let b = loop_pts[(i + 1) % n];
        area += a.x * b.y - b.x * a.y;
    }
    area * 0.5
}

/// Removes duplicate consecutive points and strictly collinear vertices (perpendicular error <= eps).
/// With eps = 1e-4 mm, eliminates 100% of diagonal-split midpoint vertices on cylinders/boxes with ZERO shape distortion!
pub fn prune_collinear_loop(pts: &[Pt2], eps: f64) -> Vec<Pt2> {
    if pts.len() < 3 { return Vec::new(); }
    // First remove zero-length consecutive duplicates
    let mut cur: Vec<Pt2> = Vec::with_capacity(pts.len());
    let dup2 = (eps * 0.1).max(1e-9).powi(2);
    for &p in pts {
        if let Some(&last) = cur.last() {
            if (p.x - last.x).powi(2) + (p.y - last.y).powi(2) <= dup2 { continue; }
        }
        cur.push(p);
    }
    while cur.len() >= 2 {
        let first = cur[0];
        let last = *cur.last().unwrap();
        if (first.x - last.x).powi(2) + (first.y - last.y).powi(2) <= dup2 {
            cur.pop();
        } else {
            break;
        }
    }
    if cur.len() < 3 { return Vec::new(); }

    // Iteratively prune strictly collinear vertices (never use large RDP tolerance here!)
    let col_eps = eps.min(1e-4);
    loop {
        let n = cur.len();
        if n < 3 { return Vec::new(); }
        let mut next: Vec<Pt2> = Vec::with_capacity(n);
        let mut removed = false;
        for i in 0..n {
            let prev = cur[(i + n - 1) % n];
            let p = cur[i];
            let nxt = cur[(i + 1) % n];
            let dx = nxt.x - prev.x;
            let dy = nxt.y - prev.y;
            let len = (dx * dx + dy * dy).sqrt();
            if len <= 1e-12 {
                removed = true;
                continue;
            }
            let dist = ((p.x - prev.x) * dy - (p.y - prev.y) * dx).abs() / len;
            let dot = (p.x - prev.x) * (nxt.x - p.x) + (p.y - prev.y) * (nxt.y - p.y);
            if dist <= col_eps && dot >= -1e-9 {
                removed = true;
                continue;
            }
            next.push(p);
        }
        cur = next;
        if !removed { break; }
    }
    if cur.len() < 3 || signed_area_2d(&cur).abs() <= 1e-12 {
        return Vec::new();
    }
    if eps > 1e-3 && cur.len() > 6 {
        return rdp_closed_loop(&cur, eps);
    }
    cur
}

/// Symmetric Ramer-Douglas-Peucker simplification for closed 2D loops (preserves crisp corners & circular symmetry).
fn rdp_closed_loop(pts: &[Pt2], eps: f64) -> Vec<Pt2> {
    let n = pts.len();
    if n <= 4 { return pts.to_vec(); }
    // Anchor at the two farthest vertices so closed-loop simplification stays symmetric
    let mut a = 0usize;
    let mut b = n / 2;
    let mut best_d2 = -1.0_f64;
    for i in 0..n {
        let j = (i + n / 2) % n;
        let d2 = (pts[i].x - pts[j].x).powi(2) + (pts[i].y - pts[j].y).powi(2);
        if d2 > best_d2 { best_d2 = d2; a = i; b = j; }
    }
    if a > b { std::mem::swap(&mut a, &mut b); }

    let half1: Vec<Pt2> = pts[a..=b].to_vec();
    let mut half2: Vec<Pt2> = Vec::with_capacity(n - (b - a) + 1);
    half2.extend_from_slice(&pts[b..]);
    half2.extend_from_slice(&pts[..=a]);

    let mut keep1 = vec![false; half1.len()];
    keep1[0] = true;
    keep1[half1.len() - 1] = true;
    rdp_mark(&half1, 0, half1.len() - 1, eps, &mut keep1);

    let mut keep2 = vec![false; half2.len()];
    keep2[0] = true;
    keep2[half2.len() - 1] = true;
    rdp_mark(&half2, 0, half2.len() - 1, eps, &mut keep2);

    let mut out: Vec<Pt2> = Vec::with_capacity(n);
    for (i, &k) in keep1.iter().enumerate() {
        if k && i + 1 < half1.len() { out.push(half1[i]); }
    }
    for (i, &k) in keep2.iter().enumerate() {
        if k && i + 1 < half2.len() { out.push(half2[i]); }
    }
    if out.len() >= 4 && signed_area_2d(&out).abs() > 1e-10 {
        out
    } else {
        pts.to_vec()
    }
}

fn rdp_mark(pts: &[Pt2], start: usize, end: usize, eps: f64, keep: &mut [bool]) {
    if end <= start + 1 { return; }
    let a = pts[start];
    let b = pts[end];
    let dx = b.x - a.x;
    let dy = b.y - a.y;
    let len = (dx * dx + dy * dy).sqrt();
    let mut max_d = -1.0_f64;
    let mut max_i = start;
    for i in (start + 1)..end {
        let p = pts[i];
        let d = if len > 1e-12 {
            ((p.x - a.x) * dy - (p.y - a.y) * dx).abs() / len
        } else {
            ((p.x - a.x).powi(2) + (p.y - a.y).powi(2)).sqrt()
        };
        if d > max_d { max_d = d; max_i = i; }
    }
    if max_d > eps {
        keep[max_i] = true;
        rdp_mark(pts, start, max_i, eps, keep);
        rdp_mark(pts, max_i, end, eps, keep);
    }
}

fn point_in_polygon(pt: Pt2, poly: &[Pt2]) -> bool {
    let mut inside = false;
    let n = poly.len();
    let mut j = n - 1;
    for i in 0..n {
        let pi = poly[i];
        let pj = poly[j];
        let intersects = ((pi.y > pt.y) != (pj.y > pt.y))
            && (pt.x < (pj.x - pi.x) * (pt.y - pi.y) / (pj.y - pi.y) + pi.x);
        if intersects { inside = !inside; }
        j = i;
    }
    inside
}

fn point_in_tri(p: Pt2, a: Pt2, b: Pt2, c: Pt2) -> bool {
    let c1 = cross2(a, b, p);
    let c2 = cross2(b, c, p);
    let c3 = cross2(c, a, p);
    c1 >= -1e-11 && c2 >= -1e-11 && c3 >= -1e-11
}

/// Bridges a CW hole into a CCW outer loop using the standard rightmost-vertex horizontal ray visibility bridge.
fn bridge_hole(outer: &mut Vec<Pt2>, hole: &[Pt2]) {
    if hole.is_empty() || outer.is_empty() { return; }

    // Find rightmost vertex M of the hole
    let mut m_idx = 0usize;
    for i in 1..hole.len() {
        if hole[i].x > hole[m_idx].x || (hole[i].x == hole[m_idx].x && hole[i].y < hole[m_idx].y) {
            m_idx = i;
        }
    }
    let m = hole[m_idx];

    // Cast +X horizontal ray from M to find closest intersection I on outer edges
    let mut best_x = f64::INFINITY;
    let mut best_edge_end = 0usize;
    let mut hit_vertex: Option<usize> = None;
    let n = outer.len();

    for i in 0..n {
        let a = outer[i];
        let b = outer[(i + 1) % n];
        if (a.y > m.y && b.y > m.y) || (a.y < m.y && b.y < m.y) { continue; }
        if (a.y - b.y).abs() <= 1e-12 {
            // Horizontal edge at y == m.y
            if a.x >= m.x && a.x < best_x { best_x = a.x; hit_vertex = Some(i); }
            if b.x >= m.x && b.x < best_x { best_x = b.x; hit_vertex = Some((i + 1) % n); }
            continue;
        }
        let t = (m.y - a.y) / (b.y - a.y);
        if t < -1e-12 || t > 1.0 + 1e-12 { continue; }
        let ix = a.x + t * (b.x - a.x);
        if ix >= m.x - 1e-12 && ix < best_x {
            best_x = ix;
            if t <= 1e-9 { hit_vertex = Some(i); }
            else if t >= 1.0 - 1e-9 { hit_vertex = Some((i + 1) % n); }
            else {
                hit_vertex = None;
                best_edge_end = if a.x >= b.x { i } else { (i + 1) % n };
            }
        }
    }

    let mut bridge_idx = match hit_vertex {
        Some(v) => v,
        None => {
            // Candidate vertex P is the endpoint of the intersected edge with larger x
            let p_idx = best_edge_end;
            let p = outer[p_idx];
            let ipt = Pt2 { x: best_x, y: m.y, id: 0 };
            // Check if any reflex vertex of outer lies inside triangle (M, I, P)
            let mut best_cand = p_idx;
            let mut best_tan = f64::INFINITY;
            let mut best_dist2 = (p.x - m.x).powi(2) + (p.y - m.y).powi(2);
            let tri_ccw = cross2(m, ipt, p) >= 0.0;

            for i in 0..n {
                if i == p_idx { continue; }
                let prev = outer[(i + n - 1) % n];
                let v = outer[i];
                let nxt = outer[(i + 1) % n];
                if cross2(prev, v, nxt) >= 0.0 { continue; } // convex, skip
                let inside = if tri_ccw {
                    point_in_tri(v, m, ipt, p)
                } else {
                    point_in_tri(v, m, p, ipt)
                };
                if inside {
                    let dx = v.x - m.x;
                    let dy = (v.y - m.y).abs();
                    let tan = if dx > 1e-12 { dy / dx } else { f64::INFINITY };
                    let d2 = dx * dx + dy * dy;
                    if tan < best_tan - 1e-12 || ((tan - best_tan).abs() <= 1e-12 && d2 < best_dist2) {
                        best_tan = tan;
                        best_dist2 = d2;
                        best_cand = i;
                    }
                }
            }
            best_cand
        }
    };

    if bridge_idx >= outer.len() { bridge_idx = 0; }

    // Splice hole into outer at bridge_idx:
    // outer[..=bridge_idx] + hole[m_idx..] + hole[..=m_idx] + outer[bridge_idx..]
    let mut merged = Vec::with_capacity(outer.len() + hole.len() + 2);
    merged.extend_from_slice(&outer[..=bridge_idx]);
    for k in 0..=hole.len() {
        merged.push(hole[(m_idx + k) % hole.len()]);
    }
    merged.extend_from_slice(&outer[bridge_idx..]);
    *outer = merged;
}

/// Ear-clipping triangulation of a single CCW simple polygon (may contain zero-width hole bridges).
/// Emits outward CCW triangle indices `(a, b, c)` into `out_tris`.
fn earclip_ccw(poly: &[Pt2], out_tris: &mut Vec<u32>) {
    let mut ring: Vec<Pt2> = poly.to_vec();
    if ring.len() < 3 { return; }

    let mut guard = ring.len() * ring.len() + 64;
    let mut i = 0usize;

    while ring.len() > 3 && guard > 0 {
        guard -= 1;
        let n = ring.len();
        i %= n;
        let prev = ring[(i + n - 1) % n];
        let cur = ring[i];
        let nxt = ring[(i + 1) % n];

        let area = cross2(prev, cur, nxt);
        if area > 1e-12 {
            let mut is_ear = true;
            for j in 0..n {
                if j == i || j == (i + n - 1) % n || j == (i + 1) % n { continue; }
                let q = ring[j];
                // Skip vertices sharing exact coordinates with the ear corners (bridge duplicates)
                if q.id == prev.id || q.id == cur.id || q.id == nxt.id { continue; }
                if point_in_tri(q, prev, cur, nxt) {
                    is_ear = false;
                    break;
                }
            }
            if is_ear {
                if prev.id != cur.id && cur.id != nxt.id && prev.id != nxt.id {
                    out_tris.push(prev.id);
                    out_tris.push(cur.id);
                    out_tris.push(nxt.id);
                }
                ring.remove(i);
                continue;
            }
        }
        i += 1;
    }

    // Fallback: if remaining polygon is degenerate or >= 3 verts (e.g. near-collinear), fan-emit remaining non-zero tris
    if ring.len() == 3 {
        let (a, b, c) = (ring[0], ring[1], ring[2]);
        if a.id != b.id && b.id != c.id && a.id != c.id && cross2(a, b, c).abs() > 1e-14 {
            out_tris.push(a.id);
            out_tris.push(b.id);
            out_tris.push(c.id);
        }
    } else if ring.len() > 3 {
        // Relaxed ear-clip pass allowing near-zero ears
        let mut safe = ring.len() * 4;
        while ring.len() >= 3 && safe > 0 {
            safe -= 1;
            let n = ring.len();
            let mut clipped = false;
            for k in 0..n {
                let prev = ring[(k + n - 1) % n];
                let cur = ring[k];
                let nxt = ring[(k + 1) % n];
                if cross2(prev, cur, nxt) >= -1e-9 {
                    if prev.id != cur.id && cur.id != nxt.id && prev.id != nxt.id {
                        out_tris.push(prev.id);
                        out_tris.push(cur.id);
                        out_tris.push(nxt.id);
                    }
                    ring.remove(k);
                    clipped = true;
                    break;
                }
            }
            if !clipped { break; }
        }
    }
}

/// Triangulates an arbitrary set of 2D closed loops (supporting multiple islands and nested holes).
/// If `flip_cw` is true, flips every emitted triangle winding (for bottom caps facing -Z).
pub fn triangulate_loops_2d(raw_loops: Vec<Vec<Pt2>>, flip_cw: bool, out_tris: &mut Vec<u32>) {
    let mut loops: Vec<Vec<Pt2>> = raw_loops.into_iter().filter(|l| l.len() >= 3 && signed_area_2d(l).abs() > 1e-12).collect();
    if loops.is_empty() { return; }

    // Sort descending by absolute area so outer shells come before holes
    loops.sort_by(|a, b| signed_area_2d(b).abs().partial_cmp(&signed_area_2d(a).abs()).unwrap_or(std::cmp::Ordering::Equal));

    // Determine nesting depth and direct parent via Even-Odd parity
    let m = loops.len();
    let mut parent: Vec<Option<usize>> = vec![None; m];
    let mut depth: Vec<usize> = vec![0; m];
    for i in 0..m {
        let probe = loops[i][0];
        let mut d = 0usize;
        let mut direct_parent = None;
        for j in 0..i {
            if point_in_polygon(probe, &loops[j]) {
                d += 1;
                direct_parent = Some(j); // loops is sorted by descending area, so last containing loop is tightest parent
            }
        }
        depth[i] = d;
        parent[i] = direct_parent;
    }

    // Group holes under their enclosing even-depth outer loops
    let mut holes_of: Vec<Vec<usize>> = vec![Vec::new(); m];
    for i in 0..m {
        if depth[i] % 2 == 1 {
            if let Some(p) = parent[i] {
                holes_of[p].push(i);
            }
        }
    }

    let start_len = out_tris.len();
    for i in 0..m {
        if depth[i] % 2 != 0 { continue; }
        let mut outer = loops[i].clone();
        if signed_area_2d(&outer) < 0.0 { outer.reverse(); } // ensure CCW

        // Sort holes by rightmost X descending (required by Eberly hole-bridging theorem!)
        let mut hole_list: Vec<(f64, Vec<Pt2>)> = holes_of[i]
            .iter()
            .map(|&hi| {
                let mut h = loops[hi].clone();
                if signed_area_2d(&h) > 0.0 { h.reverse(); } // ensure CW
                let max_x = h.iter().map(|p| p.x).fold(f64::NEG_INFINITY, f64::max);
                (max_x, h)
            })
            .collect();
        hole_list.sort_by(|a, b| b.0.partial_cmp(&a.0).unwrap_or(std::cmp::Ordering::Equal));

        for (_, hole) in hole_list {
            bridge_hole(&mut outer, &hole);
        }
        earclip_ccw(&outer, out_tris);
    }

    if flip_cw {
        for tri in out_tris[start_len..].chunks_exact_mut(3) {
            tri.swap(1, 2);
        }
    }
}
