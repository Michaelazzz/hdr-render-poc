import * as m3 from '@/engine/math/mat3'
import type { FrameState, LinearRec2020, Scene, ShapeState } from '../types'

export type Easing = (u: number) => number
export type Vec2 = readonly [number, number]
export interface Keyframe<T> {
  t: number
  value: T
  ease?: Easing
} // t in seconds
export type Track<T> = readonly Keyframe<T>[] // sorted by t

export const linear: Easing = (u) => u
export const easeInOutCubic: Easing = (u) =>
  u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2

export const lerpNum = (a: number, b: number, u: number) => a * (1 - u) + b * u
export const lerpVec2 = (a: Vec2, b: Vec2, u: number): Vec2 => [
  lerpNum(a[0], b[0], u),
  lerpNum(a[1], b[1], u),
]

export function sample<T>(track: Track<T>, t: number, lerp: (a: T, b: T, u: number) => T): T {
  if (track.length === 0) throw new Error('sample: empty track')

  const first = track[0]!
  const last = track[track.length - 1]!
  if (t <= first.t) return first.value // first keyframe
  if (t >= last.t) return last.value // last keyframe

  // walk forward until the next key is after t
  let i = 0
  while (track[i + 1]!.t <= t) i++
  const k0 = track[i]!
  const k1 = track[i + 1]!

  const u = (t - k0.t) / (k1.t - k0.t) // work out the fraction
  return lerp(k0.value, k1.value, (k1.ease ?? linear)(u)) // ease and lerp
}

export const SHAPE_SIZE = 100 // pixels; the unit quad is scaled to this

export interface ShapeAnim {
  color: LinearRec2020
  size?: Vec2 // pixels at scale 1; default [SHAPE_SIZE, SHAPE_SIZE]
  position: Track<Vec2>
  rotation: Track<number>
  scale: Track<Vec2>
  skew: Track<Vec2>
  opacity: Track<number>
}

const clamp01 = (x: number) => Math.min(1, Math.max(0, x))

export function frameCount(scene: Scene): number {
  return Math.round(scene.durationS * scene.fps) // 10 × 30 = 300
}

export function animateShape(s: ShapeAnim, t: number): ShapeState {
  const [px, py] = sample(s.position, t, lerpVec2)
  const angle = sample(s.rotation, t, lerpNum)
  const [sx, sy] = sample(s.scale, t, lerpVec2)
  const [kx, ky] = sample(s.skew, t, lerpVec2)
  const [w, h] = s.size ?? [SHAPE_SIZE, SHAPE_SIZE]

  const transform = m3.compose(
    m3.translate(px, py),
    m3.rotate(angle),
    m3.skew(kx, ky),
    m3.scale(sx * w, sy * h),
  )
  return { transform, color: s.color, opacity: clamp01(sample(s.opacity, t, lerpNum)) }
}

export function sceneAt(
  scene: Scene,
  shapes: readonly ShapeAnim[],
  frameIndex: number,
  texts: readonly ShapeAnim[] = [], // drawn after (on top of) the shapes
): FrameState {
  const t = frameIndex / scene.fps
  return {
    background: scene.background,
    shapes: shapes.map((s) => animateShape(s, t)),
    texts: texts.map((s) => animateShape(s, t)),
  }
}
