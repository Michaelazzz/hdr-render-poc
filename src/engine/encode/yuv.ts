import { pqEncode } from '@/engine/colour/transfer'
import { REFERENCE_WHITE_NITS } from '@/engine/colour/spaces'

/** PQ-encoded R′G′B′ → Y′CbCr (BT.2020 NCL), Y′ 0–1, Cb/Cr −0.5–0.5. */
export function rgbToYcbcr2020(r: number, g: number, b: number): [number, number, number] {
  const y = 0.2627 * r + 0.678 * g + 0.0593 * b
  return [y, (b - y) / 1.8814, (r - y) / 1.4746]
}

const clamp10 = (v: number) => Math.min(1023, Math.max(0, Math.round(v)))
export const quantY = (y: number) => clamp10(64 + 876 * y)
export const quantC = (c: number) => clamp10(512 + 896 * c)

/**
 * CPU reference: linear Rec.2020 RGBA f16 frame → I420P10 (PQ, BT.2020 NCL, limited range).
 * Slow; used for tests and to verify the GPU version.
 */
export function toI420P10(frame: Float16Array, width: number, height: number): Uint16Array {
  const cw = width / 2
  const ch = height / 2
  const out = new Uint16Array(width * height + 2 * cw * ch)
  const uOff = width * height
  const vOff = uOff + cw * ch

  const ycc = (x: number, y: number) => {
    const i = (y * width + x) * 4
    const pq = (v: number) => pqEncode(Math.max(v, 0) * REFERENCE_WHITE_NITS)
    return rgbToYcbcr2020(pq(frame[i]!), pq(frame[i + 1]!), pq(frame[i + 2]!))
  }

  for (let cy = 0; cy < ch; cy++) {
    for (let cx = 0; cx < cw; cx++) {
      let cb = 0
      let cr = 0
      for (let dy = 0; dy < 2; dy++) {
        for (let dx = 0; dx < 2; dx++) {
          const x = cx * 2 + dx
          const y = cy * 2 + dy
          const [Y, Cb, Cr] = ycc(x, y)
          out[y * width + x] = quantY(Y)
          cb += Cb / 4
          cr += Cr / 4
        }
      }
      out[uOff + cy * cw + cx] = quantC(cb)
      out[vOff + cy * cw + cx] = quantC(cr)
    }
  }
  return out
}
