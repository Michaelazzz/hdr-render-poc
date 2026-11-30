import { luminance709, type Rgb } from './spaces'

/** Extended Reinhard: maps 0 → 0 and Lw → 1, smoothly compressing in between. */
export const reinhardExtended = (L: number, Lw: number) => (L * (1 + L / (Lw * Lw))) / (1 + L)

/** Tone map by luminance, scaling all channels equally so hue is kept. */
export function tonemapLuminance(rgb: Rgb, Lw: number): Rgb {
  const Y = luminance709(rgb)
  if (Y <= 0) return [0, 0, 0]
  const s = reinhardExtended(Y, Lw) / Y
  return [rgb[0] * s, rgb[1] * s, rgb[2] * s]
}

/**
 * Bring a linear Rec.709 colour into [0, 1] by desaturating towards its own
 * luminance just as far as needed. Keeps luminance (unless Y itself is ≥ 1).
 */
export function gamutMapDesaturate(rgb: Rgb): Rgb {
  const Y = luminance709(rgb)
  if (Y <= 0) return [0, 0, 0]
  if (Y >= 1) return [1, 1, 1]

  const mix = (c: Rgb, t: number): Rgb => [
    Y + (c[0] - Y) * t,
    Y + (c[1] - Y) * t,
    Y + (c[2] - Y) * t,
  ]
  let c = rgb

  const lo = Math.min(c[0], c[1], c[2])
  if (lo < 0) c = mix(c, Y / (Y - lo)) // lift the lowest channel exactly to 0

  const hi = Math.max(c[0], c[1], c[2])
  if (hi > 1) c = mix(c, (1 - Y) / (hi - Y)) // bring the highest channel exactly to 1

  return c.map((v) => Math.min(1, Math.max(0, v))) as unknown as Rgb // tidy rounding only
}
