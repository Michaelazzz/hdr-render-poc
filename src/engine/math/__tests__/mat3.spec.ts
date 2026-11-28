import { describe, it, expect } from 'vitest'
import {
  identity,
  translate,
  rotate,
  scale,
  skew,
  multiply,
  compose,
  transformPoint,
  pixelToClip,
  toWgslMat3,
} from '../mat3'
import { expectPointClose } from '@/test/helpers'

describe('constructors', () => {
  it('identity leaves points unchanged', () => {
    expect(transformPoint(identity(), 3, 4)).toEqual([3, 4])
  })

  it('translate moves the origin', () => {
    expect(transformPoint(translate(5, 3), 0, 0)).toEqual([5, 3])
  })

  it('scale stretches', () => {
    expect(transformPoint(scale(2, 3), 1, 1)).toEqual([2, 3])
  })

  it('rotate by 90° maps (1,0) to (0,1)', () => {
    const [x, y] = transformPoint(rotate(Math.PI / 2), 1, 0)
    expect(x).toBeCloseTo(0)
    expect(y).toBeCloseTo(1)
  })

  it('skew shifts x by tan(ax)·y', () => {
    const [x, y] = transformPoint(skew(Math.PI / 4, 0), 0, 1)
    expect(x).toBeCloseTo(1)
    expect(y).toBeCloseTo(1)
  })
})

describe('multiply / compose', () => {
  it('identity is neutral', () => {
    const m = translate(7, -2)
    expect(Array.from(multiply(identity(), m))).toEqual(Array.from(m))
  })

  it('applies the right-hand matrix first (12, not 22)', () => {
    const m = compose(translate(10, 0), scale(2, 2))
    expect(Array.from(m)).toEqual([2, 0, 0, 0, 2, 0, 10, 0, 1])
    expect(transformPoint(m, 1, 0)).toEqual([12, 0])
  })
})

describe('pixelToClip', () => {
  const P = pixelToClip(1280, 720)
  it('maps corners and centre', () => {
    expectPointClose(transformPoint(P, 0, 0), [-1, 1])
    expectPointClose(transformPoint(P, 1280, 720), [1, -1])
    expectPointClose(transformPoint(P, 640, 360), [0, 0])
  })
})

describe('toWgslMat3', () => {
  it('pads each column to 4 floats', () => {
    const m = new Float32Array([1, 2, 3, 4, 5, 6, 7, 8, 9])
    expect(Array.from(toWgslMat3(m))).toEqual([1, 2, 3, 0, 4, 5, 6, 0, 7, 8, 9, 0])
  })
})
