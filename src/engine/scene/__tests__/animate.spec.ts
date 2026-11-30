import * as m3 from '@/engine/math/mat3'
import { describe, it, expect } from 'vitest'
import type { Scene } from '@/engine/types'
import { easeInOutCubic, lerpNum, lerpVec2, sample, frameCount, sceneAt } from '../animate'
import type { Track, ShapeAnim } from '../animate'
import { expectPointClose } from '@/test/helpers'

it('easeInOutCubic hits fixed points and is symmetric', () => {
  expect(easeInOutCubic(0)).toBe(0)
  expect(easeInOutCubic(1)).toBe(1)
  expect(easeInOutCubic(0.5)).toBeCloseTo(0.5, 6)
  expect(easeInOutCubic(0.25)).toBeCloseTo(0.0625, 6) // 4 × 0.25³
  expect(easeInOutCubic(0.75)).toBeCloseTo(0.9375, 6) // mirror of 0.25
})

it('lerpNum interpolates', () => {
  expect(lerpNum(0, 100, 0)).toBe(0)
  expect(lerpNum(0, 100, 1)).toBe(100)
  expect(lerpNum(0, 100, 0.5)).toBe(50)
  expect(lerpNum(200, 100, 0.25)).toBe(175)
})

it('lerpVec2 interpolates each component', () => {
  expect(lerpVec2([0, 10], [100, 20], 0.5)).toEqual([50, 15])
})

describe('sample', () => {
  const opacity: Track<number> = [
    { t: 0, value: 1.0 },
    { t: 4, value: 0.3 },
    { t: 10, value: 1.0, ease: easeInOutCubic },
  ]

  it('clamps before the first and after the last key', () => {
    expect(sample(opacity, -1, lerpNum)).toBe(1.0)
    expect(sample(opacity, 12, lerpNum)).toBe(1.0)
  })

  it('returns exact values at keyframes', () => {
    expect(sample(opacity, 4, lerpNum)).toBeCloseTo(0.3, 6)
  })

  it('interpolates linearly in an un-eased segment', () => {
    expect(sample(opacity, 2, lerpNum)).toBeCloseTo(0.65, 6)
  })

  it('applies the destination key easing', () => {
    // t = 5.5 → u = 0.25 → eased 0.0625 → 0.3 + 0.7·0.0625
    expect(sample(opacity, 5.5, lerpNum)).toBeCloseTo(0.34375, 6)
  })

  it('handles a single keyframe and instant jumps', () => {
    expect(sample([{ t: 3, value: 7 }], 0, lerpNum)).toBe(7)
    const jump: Track<number> = [
      { t: 0, value: 0 },
      { t: 5, value: 0 },
      { t: 5, value: 1 },
      { t: 10, value: 1 },
    ]
    expect(sample(jump, 4.9, lerpNum)).toBe(0)
    expect(sample(jump, 5, lerpNum)).toBe(1)
  })

  it('throws on an empty track', () => {
    expect(() => sample([], 0, lerpNum)).toThrow()
  })
})

describe('sceneAt', () => {
  const scene: Scene = { width: 1280, height: 720, fps: 30, durationS: 10, background: [1, 1, 1] }
  const shape: ShapeAnim = {
    color: [0, 4, 0],
    position: [
      { t: 0, value: [100, 200] },
      { t: 10, value: [500, 200] },
    ],
    rotation: [{ t: 0, value: 0 }],
    scale: [{ t: 0, value: [1, 1] }],
    skew: [{ t: 0, value: [0, 0] }],
    opacity: [{ t: 0, value: 1.5 }], // deliberately out of range
  }

  it('has 300 frames', () => {
    expect(frameCount(scene)).toBe(300)
  })

  it('places the shape centre at its position', () => {
    const f = sceneAt(scene, [shape], 0)
    expectPointClose(m3.transformPoint(f.shapes[0]!.transform, 0, 0), [100, 200])
  })

  it('sizes the unit quad to 100×100', () => {
    const f = sceneAt(scene, [shape], 0)
    expectPointClose(m3.transformPoint(f.shapes[0]!.transform, 0.5, 0.5), [150, 250])
  })

  it('interpolates over time (halfway at frame 150)', () => {
    const f = sceneAt(scene, [shape], 150) // t = 5 s
    expectPointClose(m3.transformPoint(f.shapes[0]!.transform, 0, 0), [300, 200])
  })

  it('clamps opacity and keeps colour and background', () => {
    const f = sceneAt(scene, [shape], 0)
    expect(f.shapes[0]!.opacity).toBe(1)
    expect(f.shapes[0]!.color).toEqual([0, 4, 0])
    expect(f.background).toEqual([1, 1, 1])
  })

  it('is deterministic', () => {
    expect(sceneAt(scene, [shape], 123)).toEqual(sceneAt(scene, [shape], 123))
  })

  it('sizes the quad from `size` when given (texts)', () => {
    const s: ShapeAnim = { ...shape, size: [200, 50] }
    const f = sceneAt(scene, [], 0, [s])
    expect(f.shapes).toHaveLength(0)
    expect(f.texts).toHaveLength(1)
    // centre (100, 200) + half the size (100, 25)
    expectPointClose(m3.transformPoint(f.texts[0]!.transform, 0.5, 0.5), [200, 225])
  })

  it('returns no texts by default', () => {
    expect(sceneAt(scene, [shape], 0).texts).toEqual([])
  })
})
