pub mod contour25d;
pub mod mesh;
pub mod poly2d;
pub mod smooth;
pub mod solid3d;
pub mod stl;
pub mod warp;

use js_sys::{Array, Float32Array, Object, Reflect, Uint32Array, Uint8Array};
use wasm_bindgen::prelude::*;
use crate::contour25d::slice_contour25d_range;
use crate::mesh::{edge_stats, prepare_mesh_fast, weld_and_clean, TriMesh};
use crate::solid3d::slice_solid3d_intervals;
use crate::stl::write_binary_stl_bytes;
use crate::warp::{warp_mesh, WarpRule};

#[wasm_bindgen(start)]
pub fn init_panic_hook() {
    console_error_panic_hook::set_once();
}

fn mesh_to_js(m: &TriMesh) -> JsValue {
    let obj = Object::new();
    let pos = Float32Array::from(m.positions.as_slice());
    let idx = Uint32Array::from(m.indices.as_slice());
    let _ = Reflect::set(&obj, &JsValue::from_str("positions"), &pos);
    let _ = Reflect::set(&obj, &JsValue::from_str("indices"), &idx);
    obj.into()
}

/// Fast 27-neighbor Rust spatial weld + degenerate face cleanup.
#[wasm_bindgen]
pub fn rust_weld_and_clean(positions: &[f32], indices: &[u32]) -> JsValue {
    let m = weld_and_clean(positions, indices, None);
    mesh_to_js(&m)
}

/// Single-pass Rust mesh preparation: weld + outward orient + XY-center/Z=0 normalize + edge stats.
/// Replaces 8,000+ ms of JS Map string hashing on 1.68M-triangle models with ~200 ms Rust execution.
#[wasm_bindgen]
pub fn rust_prepare_mesh(positions: &[f32], indices: &[u32], skip_weld: bool) -> JsValue {
    let (m, open, nm) = prepare_mesh_fast(positions, indices, skip_weld);
    let obj = Object::new();
    let _ = Reflect::set(&obj, &JsValue::from_str("positions"), &Float32Array::from(m.positions.as_slice()));
    let _ = Reflect::set(&obj, &JsValue::from_str("indices"), &Uint32Array::from(m.indices.as_slice()));
    let _ = Reflect::set(&obj, &JsValue::from_str("openEdges"), &JsValue::from_f64(open as f64));
    let _ = Reflect::set(&obj, &JsValue::from_str("nonManifoldEdges"), &JsValue::from_f64(nm as f64));
    obj.into()
}

/// Quad-aware O(M) continuous volume-preserving spatial warp (zero caps, minimal triangles).
#[wasm_bindgen]
pub fn rust_warp_mesh(
    positions: &[f32],
    indices: &[u32],
    total_h: f64,
    rules_js: JsValue,
    carry: bool,
    num_layers: u32,
) -> Result<JsValue, JsValue> {
    let rules: Vec<WarpRule> = serde_wasm_bindgen::from_value(rules_js)
        .map_err(|e| JsValue::from_str(&format!("Invalid rules: {e}")))?;
    let base = TriMesh { positions: positions.to_vec(), indices: indices.to_vec() };
    let out = warp_mesh(&base, total_h, &rules, carry, num_layers);
    let (open, nm) = edge_stats(&out);
    let obj = Object::new();
    let _ = Reflect::set(&obj, &JsValue::from_str("positions"), &Float32Array::from(out.positions.as_slice()));
    let _ = Reflect::set(&obj, &JsValue::from_str("indices"), &Uint32Array::from(out.indices.as_slice()));
    let _ = Reflect::set(&obj, &JsValue::from_str("openEdges"), &JsValue::from_f64(open as f64));
    let _ = Reflect::set(&obj, &JsValue::from_str("nonManifoldEdges"), &JsValue::from_f64(nm as f64));
    Ok(obj.into())
}

/// Exact Rust quad-aware solid3d slicer for explicit flat `[z0_0, z1_0, z0_1, z1_1, ...]` intervals.
/// Returns JS Array of `{ positions, indices } | null` (null means non-watertight -> caller can fallback to Manifold).
#[wasm_bindgen]
pub fn rust_slice_solid3d(positions: &[f32], indices: &[u32], z_intervals: &[f64]) -> Array {
    let base = TriMesh { positions: positions.to_vec(), indices: indices.to_vec() };
    let intervals: Vec<(f64, f64)> = z_intervals.chunks_exact(2).map(|c| (c[0], c[1])).collect();
    let slabs = slice_solid3d_intervals(&base, &intervals);
    let arr = Array::new_with_length(slabs.len() as u32);
    for (i, slab) in slabs.iter().enumerate() {
        let val = match slab {
            Some(m) => mesh_to_js(m),
            None => JsValue::NULL,
        };
        arr.set(i as u32, val);
    }
    arr
}

/// Exact Rust collinear-free 2.5D slicer for layer range `[lo, hi)`.
#[wasm_bindgen]
pub fn rust_slice_contour25d(
    positions: &[f32],
    indices: &[u32],
    total_h: f64,
    n_layers: u32,
    overlap_mm: f64,
    lo: u32,
    hi: u32,
    collinear_eps: f64,
) -> Array {
    let base = TriMesh { positions: positions.to_vec(), indices: indices.to_vec() };
    let slabs = slice_contour25d_range(
        &base,
        total_h,
        n_layers as usize,
        overlap_mm,
        lo as usize,
        hi as usize,
        collinear_eps,
    );
    let arr = Array::new_with_length(slabs.len() as u32);
    for (i, slab) in slabs.iter().enumerate() {
        arr.set(i as u32, mesh_to_js(slab));
    }
    arr
}

/// Fast Rust Binary STL writer for a single already-transformed mesh.
#[wasm_bindgen]
pub fn rust_write_stl_single(positions: &[f32], indices: &[u32]) -> Uint8Array {
    let m = TriMesh { positions: positions.to_vec(), indices: indices.to_vec() };
    let id = [
        1.0, 0.0, 0.0, 0.0,
        0.0, 1.0, 0.0, 0.0,
        0.0, 0.0, 1.0, 0.0,
        0.0, 0.0, 0.0, 1.0,
    ];
    let (bytes, _) = write_binary_stl_bytes(&[(&m, &id)]);
    Uint8Array::from(bytes.as_slice())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::mesh::signed_volume;

    fn make_cyl_hemisphere() -> TriMesh {
        let r = 20.0_f64;
        let l = 260.0_f64;
        let seg = 64usize;
        let arc = 16usize;
        let mut prof: Vec<(f64, f64)> = vec![(0.0, 0.0), (r, 0.0), (r, l)];
        for i in 1..arc {
            let a = (std::f64::consts::FRAC_PI_2) * (i as f64) / (arc as f64);
            prof.push((r * a.cos(), l + r * a.sin()));
        }
        prof.push((0.0, l + r));

        let mut pos: Vec<f32> = vec![0.0, 0.0, prof[0].1 as f32];
        let rings = &prof[1..prof.len() - 1];
        for &(rr, zz) in rings {
            for s in 0..seg {
                let a = (2.0 * std::f64::consts::PI * (s as f64)) / (seg as f64);
                pos.push((rr * a.cos()) as f32);
                pos.push((rr * a.sin()) as f32);
                pos.push(zz as f32);
            }
        }
        let top = (pos.len() / 3) as u32;
        pos.push(0.0);
        pos.push(0.0);
        pos.push(prof.last().unwrap().1 as f32);

        let ring = |k: usize, s: usize| -> u32 { (1 + k * seg + (s % seg)) as u32 };
        let mut idx: Vec<u32> = Vec::new();
        for s in 0..seg {
            idx.extend_from_slice(&[0, ring(0, s + 1), ring(0, s)]);
        }
        for k in 0..rings.len() - 1 {
            for s in 0..seg {
                idx.extend_from_slice(&[
                    ring(k, s), ring(k, s + 1), ring(k + 1, s + 1),
                    ring(k, s), ring(k + 1, s + 1), ring(k + 1, s),
                ]);
            }
        }
        let kl = rings.len() - 1;
        for s in 0..seg {
            idx.extend_from_slice(&[ring(kl, s), ring(kl, s + 1), top]);
        }
        TriMesh { positions: pos, indices: idx }
    }

    fn spiral_rule(n: f64) -> Vec<WarpRule> {
        vec![WarpRule {
            start: 1.0,
            end: n,
            dx_mm: 0.0,
            dy_mm: 0.0,
            spiral_cx_mm: 0.0,
            spiral_cy_mm: 20.0,
            spiral_dth_deg: 5.0,
            keep_orientation: true,
            self_dth_deg: 0.0,
            enabled: true,
        }]
    }

    #[test]
    fn test_quad_aware_warp_silky_smooth_and_under_750k_budget() {
        let cyl = make_cyl_hemisphere();
        assert_eq!(cyl.indices.len() / 3, 2176);
        let orig_vol = signed_volume(&cyl);

        // 100-layer spiral (500 deg total): ~2 deg angular steps -> ~250 smooth rings (~34k tris, silky & watertight!)
        let warped = warp_mesh(&cyl, 280.0, &spiral_rule(100.0), true, 100);
        let tris = warped.indices.len() / 3;
        let (open, nm) = edge_stats(&warped);
        let vol_err = (signed_volume(&warped) - orig_vol).abs() / orig_vol;
        println!("Rust PN-smooth silky warp 100-layer: {tris} tris, open={open}, nm={nm}, vol_err={vol_err:.6}");
        assert!(tris >= 20_000 && tris <= 750_000, "Expected silky [20k..750k] tris, got {tris}");
        assert_eq!((open, nm), (0, 0));
        // PN-refinement curves chords outward toward true analytic sphere (+0.08% closer to true cylinder+hemisphere!)
        assert!(vol_err < 3e-3, "Unexpected volume error: {vol_err}");

        // Verify flat box has ZERO unnecessary PN triangles when unwarped!
        let box_mesh = TriMesh {
            positions: vec![
                -20.,-20.,0., 20.,-20.,0., 20.,20.,0., -20.,20.,0.,
                -20.,-20.,200., 20.,-20.,200., 20.,20.,200., -20.,20.,200.,
            ],
            indices: vec![
                0,2,1, 0,3,2, 4,5,6, 4,6,7, 0,1,5, 0,5,4,
                1,2,6, 1,6,5, 2,3,7, 2,7,6, 3,0,4, 3,4,7,
            ],
        };
        let flat_out = warp_mesh(&box_mesh, 200.0, &[], true, 100);
        assert_eq!(flat_out.indices.len(), box_mesh.indices.len(), "Flat box must NOT gain PN triangles!");

        // Extreme 5,000-layer spiral (25,000 deg = 69 full turns): budget guard keeps it strictly <= 750,000 tris!
        let extreme = warp_mesh(&cyl, 280.0, &spiral_rule(5000.0), true, 5000);
        let ext_tris = extreme.indices.len() / 3;
        let (e_open, e_nm) = edge_stats(&extreme);
        println!("Rust silky warp 5000-layer extreme: {ext_tris} tris, open={e_open}, nm={e_nm}");
        assert!(ext_tris <= 750_000, "Exceeded 750k triangle budget: {ext_tris}");
        assert_eq!((e_open, e_nm), (0, 0));
    }

    #[test]
    fn test_rust_solid3d_100_layers_watertight_and_minimal() {
        let cyl = make_cyl_hemisphere();
        let orig_vol = signed_volume(&cyl);
        let n = 100usize;
        let sh = 280.0 / (n as f64);
        let intervals: Vec<(f64, f64)> = (0..n).map(|i| (i as f64 * sh, (i + 1) as f64 * sh)).collect();

        let t0 = std::time::Instant::now();
        let slabs = slice_solid3d_intervals(&cyl, &intervals);
        let ms = t0.elapsed().as_secs_f64() * 1000.0;

        let mut total_tris = 0usize;
        let mut total_vol = 0.0_f64;
        for (i, s) in slabs.iter().enumerate() {
            let m = s.as_ref().unwrap_or_else(|| panic!("slab {i} returned None"));
            let (open, nm) = edge_stats(m);
            assert_eq!((open, nm), (0, 0), "slab {i} not watertight");
            total_tris += m.indices.len() / 3;
            total_vol += signed_volume(m);
        }
        let vol_err = (total_vol - orig_vol).abs() / orig_vol;
        println!("Rust solid3d 100-layer: {total_tris} tris in {ms:.2} ms, vol_err={vol_err:.6}");
        assert!(total_tris <= 27200, "Expected <= 27200 tris, got {total_tris}");
        assert!(vol_err < 1e-4);
    }

    #[test]
    fn test_rust_contour25d_100_layers_cuts_v2_in_half() {
        let cyl = make_cyl_hemisphere();
        let t0 = std::time::Instant::now();
        let slabs = slice_contour25d_range(&cyl, 280.0, 100, 0.0, 0, 100, 1e-4);
        let ms = t0.elapsed().as_secs_f64() * 1000.0;

        let mut total_tris = 0usize;
        for (i, m) in slabs.iter().enumerate() {
            let (open, nm) = edge_stats(m);
            assert_eq!((open, nm), (0, 0), "2.5D slab {i} not watertight");
            total_tris += m.indices.len() / 3;
        }
        println!("Rust contour25d 100-layer: {total_tris} tris in {ms:.2} ms (vs V2's 50,800!)");
        assert!(total_tris <= 26000, "Expected <= 26000 tris (half of V2's 50,800!), got {total_tris}");
    }
}
