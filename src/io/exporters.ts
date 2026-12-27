import { strToU8, zipSync } from "fflate";
import { writeBinaryStl, type StlLayer } from "./stlWriter";

export type ExportFormat = "stl" | "3mf" | "obj";

export interface ExportResult {
  buffer: ArrayBuffer;
  triangles: number;
}

const fmtCoord = (v: number): string => {
  if (Math.abs(v) < 1e-9) return "0";
  const s = v.toFixed(5);
  return s.includes(".") ? s.replace(/\.?0+$/, "") : s;
};

const xmlEscape = (s: string): string =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const safeObjName = (s: string): string =>
  s.replace(/\.[^.]+$/, "").replace(/[^\w\u4e00-\u9fff-]+/g, "_").replace(/^_+|_+$/g, "") || "real_slicer_model";

/**
 * Extracts and transforms all included layers into a single flat indexed mesh (Float32Array + Uint32Array).
 * Used when assembling multi-worker slices for 3MF/OBJ export.
 */
export function collectTransformedMesh(
  layers: readonly (StlLayer | null)[],
  matrices: Float64Array,
  include: Uint8Array,
  offset = 0
): { positions: Float32Array; indices: Uint32Array; triangles: number } {
  let totalVerts = 0;
  let totalIdx = 0;
  for (let k = 0; k < layers.length; k++) {
    const l = layers[k];
    if (!l || !include[k + offset]) continue;
    totalVerts += l.positions.length / 3;
    totalIdx += l.indices.length;
  }
  const positions = new Float32Array(totalVerts * 3);
  const indices = new Uint32Array(totalIdx);
  let vBase = 0;
  let iBase = 0;
  for (let k = 0; k < layers.length; k++) {
    const l = layers[k];
    const gi = k + offset;
    if (!l || !include[gi]) continue;
    const m = matrices.subarray(gi * 16, gi * 16 + 16);
    const nv = l.positions.length / 3;
    for (let v = 0; v < nv; v++) {
      const p = v * 3;
      const x = l.positions[p]!, y = l.positions[p + 1]!, z = l.positions[p + 2]!;
      const out = (vBase + v) * 3;
      positions[out] = m[0]! * x + m[4]! * y + m[8]! * z + m[12]!;
      positions[out + 1] = m[1]! * x + m[5]! * y + m[9]! * z + m[13]!;
      positions[out + 2] = m[2]! * x + m[6]! * y + m[10]! * z + m[14]!;
    }
    for (let t = 0; t < l.indices.length; t++) {
      indices[iBase + t] = vBase + l.indices[t]!;
    }
    vBase += nv;
    iBase += l.indices.length;
  }
  return { positions, indices, triangles: totalIdx / 3 };
}

/**
 * Wavefront OBJ exporter (millimeters, Z-up, 1-indexed vertices & triangle faces).
 */
export function writeObj(
  layers: readonly (StlLayer | null)[],
  matrices: Float64Array,
  include: Uint8Array,
  offset = 0,
  objectName = "real_slicer_model"
): ExportResult {
  const lines: string[] = [
    "# Exported by Real Slicer (units: millimeter, Z-up)",
    `o ${safeObjName(objectName)}`,
  ];
  let vOffset = 1;
  let tris = 0;

  for (let k = 0; k < layers.length; k++) {
    const l = layers[k];
    const gi = k + offset;
    if (!l || !include[gi]) continue;
    const m = matrices.subarray(gi * 16, gi * 16 + 16);
    const nv = l.positions.length / 3;
    for (let v = 0; v < nv; v++) {
      const p = v * 3;
      const x = l.positions[p]!, y = l.positions[p + 1]!, z = l.positions[p + 2]!;
      const tx = m[0]! * x + m[4]! * y + m[8]! * z + m[12]!;
      const ty = m[1]! * x + m[5]! * y + m[9]! * z + m[13]!;
      const tz = m[2]! * x + m[6]! * y + m[10]! * z + m[14]!;
      lines.push(`v ${fmtCoord(tx)} ${fmtCoord(ty)} ${fmtCoord(tz)}`);
    }
    for (let t = 0; t < l.indices.length; t += 3) {
      lines.push(`f ${vOffset + l.indices[t]!} ${vOffset + l.indices[t + 1]!} ${vOffset + l.indices[t + 2]!}`);
      tris++;
    }
    vOffset += nv;
  }

  const bytes = new TextEncoder().encode(lines.join("\n") + "\n");
  const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  return { buffer, triangles: tris };
}

const CONTENT_TYPES_XML =
  `<?xml version="1.0" encoding="UTF-8"?>\n` +
  `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">\n` +
  `  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml" />\n` +
  `  <Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml" />\n` +
  `</Types>\n`;

const RELS_XML =
  `<?xml version="1.0" encoding="UTF-8"?>\n` +
  `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">\n` +
  `  <Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel" />\n` +
  `</Relationships>\n`;

/**
 * Standard 3MF Core Specification OPC ZIP exporter (unit="millimeter", Z-up).
 * Compatible with Bambu Studio, PrusaSlicer, OrcaSlicer, Cura, Blender, and our own parse3MF.
 */
export function write3mf(
  layers: readonly (StlLayer | null)[],
  matrices: Float64Array,
  include: Uint8Array,
  offset = 0,
  title = "Real Slicer Model"
): ExportResult {
  const vChunks: string[] = [];
  const tChunks: string[] = [];
  let vBase = 0;
  let tris = 0;

  for (let k = 0; k < layers.length; k++) {
    const l = layers[k];
    const gi = k + offset;
    if (!l || !include[gi]) continue;
    const m = matrices.subarray(gi * 16, gi * 16 + 16);
    const nv = l.positions.length / 3;
    for (let v = 0; v < nv; v++) {
      const p = v * 3;
      const x = l.positions[p]!, y = l.positions[p + 1]!, z = l.positions[p + 2]!;
      const tx = m[0]! * x + m[4]! * y + m[8]! * z + m[12]!;
      const ty = m[1]! * x + m[5]! * y + m[9]! * z + m[13]!;
      const tz = m[2]! * x + m[6]! * y + m[10]! * z + m[14]!;
      vChunks.push(`<vertex x="${fmtCoord(tx)}" y="${fmtCoord(ty)}" z="${fmtCoord(tz)}" />`);
    }
    for (let t = 0; t < l.indices.length; t += 3) {
      tChunks.push(
        `<triangle v1="${vBase + l.indices[t]!}" v2="${vBase + l.indices[t + 1]!}" v3="${vBase + l.indices[t + 2]!}" />`
      );
      tris++;
    }
    vBase += nv;
  }

  const modelXml =
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02">\n` +
    `  <metadata name="Title">${xmlEscape(title)}</metadata>\n` +
    `  <metadata name="Application">Real Slicer</metadata>\n` +
    `  <resources>\n` +
    `    <object id="1" type="model">\n` +
    `      <mesh>\n` +
    `        <vertices>\n` +
    vChunks.join("\n") +
    `\n        </vertices>\n` +
    `        <triangles>\n` +
    tChunks.join("\n") +
    `\n        </triangles>\n` +
    `      </mesh>\n` +
    `    </object>\n` +
    `  </resources>\n` +
    `  <build>\n` +
    `    <item objectid="1" />\n` +
    `  </build>\n` +
    `</model>\n`;

  const zipped = zipSync(
    {
      "[Content_Types].xml": strToU8(CONTENT_TYPES_XML),
      "_rels/.rels": strToU8(RELS_XML),
      "3D/3dmodel.model": strToU8(modelXml),
    },
    { level: 6 }
  );
  const buffer = zipped.buffer.slice(zipped.byteOffset, zipped.byteOffset + zipped.byteLength) as ArrayBuffer;
  return { buffer, triangles: tris };
}

export function writeMeshByFormat(
  format: ExportFormat,
  layers: readonly (StlLayer | null)[],
  matrices: Float64Array,
  include: Uint8Array,
  offset = 0,
  name = "real_slicer_model"
): ExportResult {
  if (format === "3mf") return write3mf(layers, matrices, include, offset, name);
  if (format === "obj") return writeObj(layers, matrices, include, offset, name);
  return writeBinaryStl(layers, matrices, include, offset);
}
