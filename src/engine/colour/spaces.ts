import type { LinearRec2020 } from '@/engine/types'

export type Rgb = readonly [number, number, number]

/** 1.0 in the working space = 203 nits (BT.2408 HDR reference white). */
export const REFERENCE_WHITE_NITS = 203

/**
 * Linear Rec.2020 → linear Rec.709/sRGB primaries (same white point, D65).
 * Written ROW by row for readability; transpose when building a WGSL mat3x3.
 */
export const REC2020_TO_REC709 = [
  [1.6605, -0.5876, -0.0728],
  [-0.1246, 1.1329, -0.0083],
  [-0.0182, -0.1006, 1.1187],
] as const

export function rec2020ToRec709([r, g, b]: LinearRec2020): Rgb {
  const m = REC2020_TO_REC709
  return [
    m[0][0] * r + m[0][1] * g + m[0][2] * b,
    m[1][0] * r + m[1][1] * g + m[1][2] * b,
    m[2][0] * r + m[2][1] * g + m[2][2] * b,
  ]
}

/** Relative luminance Y of a linear Rec.2020 colour. */
export const luminance2020 = ([r, g, b]: Rgb) => 0.2627 * r + 0.678 * g + 0.0593 * b

/** Relative luminance Y of a linear Rec.709 colour. */
export const luminance709 = ([r, g, b]: Rgb) => 0.2126 * r + 0.7152 * g + 0.0722 * b
