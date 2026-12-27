import { describe, it, expect } from "vitest";
import { zipSync, strToU8 } from "fflate";
import { parseModel } from "../src/io/parsers";
import { makeZipFilter } from "../src/io/parsers/threemf";

const enc = strToU8, NS = 'xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02"';
const mesh = (id: number, tri = "0 1 2") => { const [a, b, c] = tri.split(" "); return `<object id="${id}"><mesh><vertices><vertex x="0" y="0" z="0"/><vertex x="1" y="0" z="0"/><vertex x="0" y="1" z="0"/></vertices><triangles><triangle v1="${a}" v2="${b}" v3="${c}"/></triangles></mesh></object>`; };
const wrap = (res: string, item = 1) => `<?xml version="1.0"?><model unit="millimeter" ${NS}><resources>${res}</resources><build><item objectid="${item}"/></build></model>`;
const zip = (m: string, extra: Record<string, Uint8Array> = {}) => zipSync({ "3D/3dmodel.model": enc(m), ...extra });

describe("3MF hardening", () => {
  it("large non-model entries are skipped and parsing still works", () => {
    const m = parseModel(zip(wrap(mesh(1)), { "Metadata/thumbnail.png": new Uint8Array(2 * 1024 * 1024) }), "3mf");
    expect(m.indices.length).toBe(3);
  });
  it("zip filter skips non-geometry and enforces declared-size caps", () => {
    const f = makeZipFilter(100, 150);
    expect(f({ name: "a.png", originalSize: 1e12 })).toBe(false);
    expect(f({ name: "3D/x.MODEL", originalSize: 90 })).toBe(true);
    expect(() => f({ name: "_rels/.rels", originalSize: 101 })).toThrow(/too large/);
    expect(() => f({ name: "b.model", originalSize: 90 })).toThrow(/too large/);
  });
  it("exponential component fan-out throws quickly", () => {
    let res = mesh(1);
    for (let l = 2; l <= 9; l++) res += `<object id="${l}"><components>${`<component objectid="${l - 1}"/>`.repeat(10)}</components></object>`;
    const t = Date.now();
    expect(() => parseModel(zip(wrap(res, 9)), "3mf")).toThrow(/too large|too many/);
    expect(Date.now() - t).toBeLessThan(5000);
  });
  it("unclosed <object> is rejected", () => {
    expect(() => parseModel(zip(wrap('<object id="1"><mesh>')), "3mf")).toThrow(/unclosed <object>/);
  });
  it("out-of-range triangle index is rejected", () => {
    expect(() => parseModel(zip(wrap(mesh(1, "0 1 3"))), "3mf")).toThrow(/index out of range in object 1/);
    expect(() => parseModel(zip(wrap(mesh(1, "0 1 -1"))), "3mf")).toThrow(/index out of range/);
  });
});

describe("parseModel central validation", () => {
  it("rejects NaN coordinates", () => {
    expect(() => parseModel(enc("v nan 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3"), "obj")).toThrow(/NaN/);
  });
  it("rejects out-of-range indices", () => {
    expect(() => parseModel(enc("v 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 4"), "obj")).toThrow();
  });
});
