import type { LinearRec2020 } from '@/engine/types'
import { rec2020ToRec709, type Rgb } from './spaces'
import { tonemapLuminance, gamutMapDesaturate } from './tonemap'
import { srgbEncode } from './transfer'

export const DEFAULT_WHITE_POINT = 4.0 // ≈ 800 nits maps to SDR white

/** Linear Rec.2020 HDR → sRGB-encoded SDR, 0–1. Mirrors preview.wgsl. */
export function sdrPreview(c: LinearRec2020, Lw = DEFAULT_WHITE_POINT): Rgb {
  const mapped = gamutMapDesaturate(tonemapLuminance(rec2020ToRec709(c), Lw))
  return [srgbEncode(mapped[0]), srgbEncode(mapped[1]), srgbEncode(mapped[2])]
}
