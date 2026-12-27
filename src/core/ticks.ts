/** 1-2-5 "nice" tick step so that [0,max] yields ~target major ticks. */
export function niceStep(max: number, target = 7): number {
  if (!(max > 0)) return 1;
  const raw = max / target, p = Math.pow(10, Math.floor(Math.log10(raw))), f = raw / p;
  return (f < 1.5 ? 1 : f < 3.5 ? 2 : f < 7.5 ? 5 : 10) * p;
}
/** Ticks from 0 up to (but excluding values that would crowd) max. The end value is labelled separately. */
export function ticks(max: number, target = 7): number[] {
  const s = niceStep(max, target), out: number[] = [];
  for (let v = 0; v < max - s * 0.25; v += s) out.push(+v.toFixed(10));
  return out;
}
