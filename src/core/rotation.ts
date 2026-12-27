/** Rotate so that `normal` points to -Z (shortest arc, same as trimesh.align_vectors). Anti-parallel case: 180 deg about X. */
export function rotationAligningToMinusZ(n: [number, number, number]): number[] {
  const len = Math.hypot(...n); const a: [number, number, number] = [n[0] / len, n[1] / len, n[2] / len], t: [number, number, number] = [0, 0, -1];
  const c = a[0] * t[0] + a[1] * t[1] + a[2] * t[2];
  if (c > 1 - 1e-12) return [1, 0, 0, 0, 1, 0, 0, 0, 1];
  if (c < -1 + 1e-12) return [1, 0, 0, 0, -1, 0, 0, 0, -1];
  const v = [a[1] * t[2] - a[2] * t[1], a[2] * t[0] - a[0] * t[2], a[0] * t[1] - a[1] * t[0]], k = 1 / (1 + c);
  return [1 - k * (v[1]! ** 2 + v[2]! ** 2), -v[2]! + k * v[0]! * v[1]!, v[1]! + k * v[0]! * v[2]!,
    v[2]! + k * v[0]! * v[1]!, 1 - k * (v[0]! ** 2 + v[2]! ** 2), -v[0]! + k * v[1]! * v[2]!,
    -v[1]! + k * v[0]! * v[2]!, v[0]! + k * v[1]! * v[2]!, 1 - k * (v[0]! ** 2 + v[1]! ** 2)];
}
