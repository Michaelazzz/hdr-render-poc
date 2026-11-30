const PQ_M1 = 0.1593017578125
const PQ_M2 = 78.84375
const PQ_C1 = 0.8359375
const PQ_C2 = 18.8515625
const PQ_C3 = 18.6875

/** SMPTE ST 2084 (PQ) inverse EOTF: absolute luminance in nits → signal 0–1. */
export function pqEncode(nits: number): number {
  const y = Math.min(Math.max(nits / 10000, 0), 1)
  const p = Math.pow(y, PQ_M1)
  return Math.pow((PQ_C1 + PQ_C2 * p) / (1 + PQ_C3 * p), PQ_M2)
}

/** sRGB OETF: linear 0–1 → display-encoded 0–1 (IEC 61966-2-1). */
export const srgbEncode = (x: number) =>
  x <= 0.0031308 ? 12.92 * x : 1.055 * Math.pow(x, 1 / 2.4) - 0.055
