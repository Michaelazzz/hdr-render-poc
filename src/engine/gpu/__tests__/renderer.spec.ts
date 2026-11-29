import { describe, it, expect } from 'vitest'
import { unpadRows, alignedBytesPerRow, packShapes } from '../renderer'
import { demoScene, demoShapes } from '@/engine/scene/demoScene'
import { sceneAt } from '@/engine/scene/animate'
import * as m3 from '@/engine/math/mat3'

describe('readback helpers', () => {
  it('aligns rows to 256 bytes', () => {
    expect(alignedBytesPerRow(1280)).toBe(10240) // already aligned
    expect(alignedBytesPerRow(1000)).toBe(8192) // 8000 rounded up
  })

  it('strips row padding', () => {
    // 2×2 image; pretend each row is padded to 3 pixels (12 values)
    // prettier-ignore
    const padded = new Float16Array([
      1, 1, 1, 1,  2, 2, 2, 2,  0, 0, 0, 0, // row 0 + padding
      3, 3, 3, 3,  4, 4, 4, 4,  0, 0, 0, 0, // row 1 + padding
    ])
    const out = unpadRows(padded, 2, 2, 12 * 2) // 12 values × 2 bytes
    expect(Array.from(out)).toEqual([1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4])
  })
})

it('packs shapes as 16 floats each, with padding and colour in place', () => {
  const frame = sceneAt(demoScene, demoShapes, 0)
  const data = packShapes(frame, m3.identity())
  expect(data.length).toBe(3 * 16)
  expect([data[3], data[7], data[11]]).toEqual([0, 0, 0]) // padding
  expect(Array.from(data.subarray(12, 16))).toEqual([0, 3, 0, 1]) // shape A colour + opacity at t=0
})
