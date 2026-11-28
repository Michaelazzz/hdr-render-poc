import { it, expect } from 'vitest'
import { frameCount, sceneAt } from '../animate'
import { transformPoint } from '@/engine/math/mat3'
import { demoScene, demoShapes } from '../demoScene'

it('every shape stays mostly on screen and opacity stays in range', () => {
  for (let i = 0; i < frameCount(demoScene); i++) {
    const f = sceneAt(demoScene, demoShapes, i)
    expect(f.shapes).toHaveLength(3)
    for (const s of f.shapes) {
      const [x, y] = transformPoint(s.transform, 0, 0)
      expect(x).toBeGreaterThan(0)
      expect(x).toBeLessThan(1280)
      expect(y).toBeGreaterThan(0)
      expect(y).toBeLessThan(720)
      expect(s.opacity).toBeGreaterThanOrEqual(0)
      expect(s.opacity).toBeLessThanOrEqual(1)
    }
  }
})
