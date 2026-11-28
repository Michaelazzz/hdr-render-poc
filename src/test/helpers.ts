import { describe, it, expect } from 'vitest'

export function expectPointClose(actual: [number, number], expected: [number, number], digits = 6) {
  expect(actual[0]).toBeCloseTo(expected[0], digits)
  expect(actual[1]).toBeCloseTo(expected[1], digits)
}
