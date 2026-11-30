import { describe, it, expect } from 'vitest'
import { pqEncode } from '@/engine/colour/transfer'
import { rgbToYcbcr2020, quantY, quantC, toI420P10 } from '../yuv'

describe('PQ', () => {
  it('hits the end points and known reference values', () => {
    // ST 2084's inverse EOTF gives c1^m2 ≈ 7.3e-7 at 0 nits, not exactly 0;
    // the EOTF maps it back to 0, and it quantises to 10-bit black (64).
    expect(pqEncode(0)).toBeLessThan(1e-6)
    expect(pqEncode(10000)).toBeCloseTo(1, 6)
    expect(pqEncode(100)).toBeCloseTo(0.508, 3) // 100 nits ≈ 51% signal
    expect(pqEncode(203)).toBeCloseTo(0.581, 3) // HDR reference white ≈ 58% (BT.2408)
    expect(pqEncode(1000)).toBeCloseTo(0.752, 3) // 1000 nits ≈ 75%
  })

  it('clamps out-of-range input', () => {
    expect(pqEncode(-5)).toBe(pqEncode(0)) // negatives behave like 0 nits
    expect(pqEncode(20000)).toBeCloseTo(1, 6) // above 10,000 nits clips to full signal
  })
})

describe('Y′CbCr BT.2020 NCL, 10-bit limited range', () => {
  it('maps grey to neutral chroma', () => {
    const [, cb, cr] = rgbToYcbcr2020(0.4, 0.4, 0.4)
    expect(cb).toBeCloseTo(0, 9)
    expect(cr).toBeCloseTo(0, 9)
  })

  it('uses the standard 10-bit code values', () => {
    expect(quantY(0)).toBe(64) // black
    expect(quantY(1)).toBe(940) // peak
    expect(quantC(0)).toBe(512) // neutral
    expect(quantC(0.5)).toBe(960)
    expect(quantC(-0.5)).toBe(64)
  })

  it('gives pure red the maximum Cr', () => {
    const [, , cr] = rgbToYcbcr2020(1, 0, 0)
    expect(cr).toBeCloseTo(0.5, 4)
  })
})

describe('toI420P10', () => {
  it('produces the right plane sizes and values for a flat frame', () => {
    const w = 4,
      h = 2
    const frame = new Float16Array(w * h * 4).fill(0) // black, alpha 0 (alpha is ignored)
    const out = toI420P10(frame, w, h)
    expect(out.length).toBe(w * h + 2 * (w / 2) * (h / 2)) // 8 + 2 + 2
    expect(Array.from(out.subarray(0, 8))).toEqual(Array(8).fill(64)) // Y: black
    expect(Array.from(out.subarray(8))).toEqual([512, 512, 512, 512]) // Cb, Cr: neutral
  })
})
