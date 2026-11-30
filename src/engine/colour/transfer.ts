/** sRGB OETF: linear 0–1 → display-encoded 0–1 (IEC 61966-2-1). */
export const srgbEncode = (x: number) =>
  x <= 0.0031308 ? 12.92 * x : 1.055 * Math.pow(x, 1 / 2.4) - 0.055
