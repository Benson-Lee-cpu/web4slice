use crate::mesh::TriMesh;

/// Writes a Binary STL directly in Rust/WASM from a list of `(mesh, matrix16)` pairs.
pub fn write_binary_stl_bytes(parts: &[(&TriMesh, &[f64; 16])]) -> (Vec<u8>, u32) {
    let mut total_tris = 0u32;
    for (m, _) in parts {
        total_tris += (m.indices.len() / 3) as u32;
    }
    let mut buf = vec![0u8; 84 + (total_tris as usize) * 50];
    let hdr = b"real-slicer Rust/WASM (exact)";
    buf[..hdr.len()].copy_from_slice(hdr);
    buf[80..84].copy_from_slice(&total_tris.to_le_bytes());

    let mut off = 84usize;
    for (m, mat) in parts {
        let p = &m.positions;
        for tri in m.indices.chunks_exact(3) {
            let mut v = [[0.0_f64; 3]; 3];
            for k in 0..3 {
                let pi = tri[k] as usize * 3;
                let (x, y, z) = (p[pi] as f64, p[pi + 1] as f64, p[pi + 2] as f64);
                v[k][0] = mat[0] * x + mat[4] * y + mat[8] * z + mat[12];
                v[k][1] = mat[1] * x + mat[5] * y + mat[9] * z + mat[13];
                v[k][2] = mat[2] * x + mat[6] * y + mat[10] * z + mat[14];
            }
            let ux = v[1][0] - v[0][0];
            let uy = v[1][1] - v[0][1];
            let uz = v[1][2] - v[0][2];
            let wx = v[2][0] - v[0][0];
            let wy = v[2][1] - v[0][1];
            let wz = v[2][2] - v[0][2];
            let mut nx = uy * wz - uz * wy;
            let mut ny = uz * wx - ux * wz;
            let mut nz = ux * wy - uy * wx;
            let len = (nx * nx + ny * ny + nz * nz).sqrt();
            if len > 1e-18 { nx /= len; ny /= len; nz /= len; }

            buf[off..off + 4].copy_from_slice(&(nx as f32).to_le_bytes());
            buf[off + 4..off + 8].copy_from_slice(&(ny as f32).to_le_bytes());
            buf[off + 8..off + 12].copy_from_slice(&(nz as f32).to_le_bytes());
            for k in 0..3 {
                let vo = off + 12 + k * 12;
                buf[vo..vo + 4].copy_from_slice(&(v[k][0] as f32).to_le_bytes());
                buf[vo + 4..vo + 8].copy_from_slice(&(v[k][1] as f32).to_le_bytes());
                buf[vo + 8..vo + 12].copy_from_slice(&(v[k][2] as f32).to_le_bytes());
            }
            buf[off + 48] = 0;
            buf[off + 49] = 0;
            off += 50;
        }
    }

    (buf, total_tris)
}
