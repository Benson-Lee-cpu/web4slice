import { MeshStandardMaterial, type Material } from "three";

export interface EdgeMaterial {
  material: Material;
  setEnabled(on: boolean): void;
  setSurface(roughness: number, metalness: number): void;
}

let baryCache = new Float32Array(0);
/** Barycentric corner coordinates for a non-indexed triangle soup: (1,0,0),(0,1,0),(0,0,1) repeating. Length = verts*3. */
export function baryAttribute(verts: number): Float32Array {
  if (baryCache.length < verts * 3) {
    const n = Math.ceil(verts / 3) * 3;
    baryCache = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) baryCache[i * 3 + (i % 3)] = 1;
  }
  return baryCache;
}

/**
 * Solid + anti-aliased edge overlay in a single render pass.
 * Supports dynamic PBR roughness/metalness switching across both WebGPU (TSL) and WebGL2.
 */
export async function createEdgeMaterial(webgpu: boolean, base?: string): Promise<EdgeMaterial> {
  if (webgpu) {
    try {
      const { MeshStandardNodeMaterial } = await import("three/webgpu");
      const t = await import("three/tsl");
      const u = t.uniform(0);
      const b = t.attribute("bary", "vec3");
      const d = t.fwidth(b);
      const a = t.smoothstep(t.vec3(0, 0, 0), d.mul(1.15), b);
      const e = t.float(1).sub(t.min(t.min(a.x, a.y), a.z));
      const m = new MeshStandardNodeMaterial({ roughness: 0.74, metalness: 0.03 });
      m.colorNode = t.vec4(t.vec3(1, 1, 1).sub(e.mul(u).mul(0.68)), 1);
      if (base) m.color.set(base);
      return {
        material: m,
        setEnabled: on => { u.value = on ? 1 : 0; },
        setSurface: (roughness, metalness) => {
          m.roughness = roughness;
          m.metalness = metalness;
          m.needsUpdate = true;
        },
      };
    } catch {
      /* TSL unavailable: fall through to WebGL2 shader path */
    }
  }
  const m = new MeshStandardMaterial({ roughness: 0.74, metalness: 0.03 });
  if (base) m.color.set(base);
  const uEdge = { value: 0 };
  m.onBeforeCompile = sh => {
    sh.uniforms.uEdge = uEdge;
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nattribute vec3 bary;\nvarying vec3 vBary;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvBary = bary;");
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vBary;\nuniform float uEdge;")
      .replace(
        "#include <dithering_fragment>",
        `#include <dithering_fragment>
        vec3 bd = fwidth(vBary); vec3 ba = smoothstep(vec3(0.0), bd * 1.15, vBary);
        float be = 1.0 - min(min(ba.x, ba.y), ba.z);
        gl_FragColor.rgb *= 1.0 - 0.68 * be * uEdge;`
      );
  };
  return {
    material: m,
    setEnabled: on => { uEdge.value = on ? 1 : 0; },
    setSurface: (roughness, metalness) => {
      m.roughness = roughness;
      m.metalness = metalness;
      m.needsUpdate = true;
    },
  };
}
