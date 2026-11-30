import { describe, it, expect } from 'vitest'
import { rec2020ToRec709, luminance2020, luminance709 } from '../spaces'
import { reinhardExtended, tonemapLuminance, gamutMapDesaturate } from '../tonemap'
import { srgbEncode } from '../transfer'
import { sdrPreview } from '../preview'

const close3 = (a: readonly number[], b: readonly number[], digits = 3) =>
  a.forEach((v, i) => expect(v).toBeCloseTo(b[i]!, digits))

describe('colour spaces', () => {
  it('maps white to white (same D65 white point)', () => {
    close3(rec2020ToRec709([1, 1, 1]), [1, 1, 1])
  })

  it('keeps luminance when changing primaries', () => {
    const c = [0.3, 0.6, 0.1] as const
    expect(luminance709(rec2020ToRec709(c))).toBeCloseTo(luminance2020(c), 3)
  })

  it('puts pure Rec.2020 green outside sRGB (negative channels)', () => {
    const [r, , b] = rec2020ToRec709([0, 1, 0])
    expect(r).toBeLessThan(0)
    expect(b).toBeLessThan(0)
  })
})

describe('tone mapping', () => {
  it('reinhardExtended maps 0 → 0 and Lw → 1, and increases', () => {
    expect(reinhardExtended(0, 4)).toBe(0)
    expect(reinhardExtended(4, 4)).toBeCloseTo(1, 6)
    expect(reinhardExtended(2, 4)).toBeGreaterThan(reinhardExtended(1, 4))
  })

  it('keeps the ratio between channels (hue)', () => {
    const out = tonemapLuminance([2, 1, 0.5], 4)
    expect(out[0] / out[1]).toBeCloseTo(2, 6)
  })
})

describe('gamut mapping', () => {
  it('leaves in-gamut colours unchanged', () => {
    close3(gamutMapDesaturate([0.2, 0.5, 0.3]), [0.2, 0.5, 0.3], 6)
  })

  it('brings out-of-gamut colours into [0,1] and keeps luminance', () => {
    const c = rec2020ToRec709([0, 0.8, 0]) // negative r and b
    const out = gamutMapDesaturate(c)
    out.forEach((v) => {
      expect(v).toBeGreaterThanOrEqual(0)
      expect(v).toBeLessThanOrEqual(1)
    })
    expect(luminance709(out)).toBeCloseTo(luminance709(c), 3)
  })
})

describe('sRGB encoding and full preview', () => {
  it('srgbEncode hits known values', () => {
    expect(srgbEncode(0)).toBe(0)
    expect(srgbEncode(1)).toBeCloseTo(1, 6)
    expect(srgbEncode(0.18)).toBeCloseTo(0.4613, 3) // 18% grey
  })

  it('sdrPreview always returns displayable values', () => {
    for (const c of [
      [0, 3, 0],
      [4, 0.6, 0],
      [5, 1, 5],
      [0.1, 0.25, 0.8],
      [40, 40, 40],
    ] as const) {
      sdrPreview(c).forEach((v) => {
        expect(v).toBeGreaterThanOrEqual(0)
        expect(v).toBeLessThanOrEqual(1)
      })
    }
  })
})
