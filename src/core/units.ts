export const MM_PER_UNIT: Record<string, number> = {
  micron: 0.001, millimeter: 1, centimeter: 10, meter: 1000, inch: 25.4, foot: 304.8,
};
export const cmToMm = (v: number) => v * 10;
export const mmToCm = (v: number) => v / 10;

/** Longest bbox edge < 5 mm suggests the file is in inches or centimetres. */
export function needsUnitHint(min: readonly number[], max: readonly number[]): boolean {
  return Math.max(max[0]! - min[0]!, max[1]! - min[1]!, max[2]! - min[2]!) < 5;
}
