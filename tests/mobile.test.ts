import { describe, expect, it } from "vitest";
import { isPhone } from "../src/core/device";

describe("isPhone", () => {
  it("phone UA", () => expect(isPhone({ uaMobile: true, coarse: false, screenMin: 1000 })).toBe(true));
  it("coarse + 390", () => expect(isPhone({ coarse: true, screenMin: 390 })).toBe(true));
  it("coarse + 820 (iPad)", () => expect(isPhone({ coarse: true, screenMin: 820 })).toBe(false));
  it("fine + 390", () => expect(isPhone({ coarse: false, screenMin: 390 })).toBe(false));
});
