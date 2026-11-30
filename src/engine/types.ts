/** Linear-light RGB with Rec.2020 primaries; 1.0 = 203 nits. */
export type LinearRec2020 = readonly [r: number, g: number, b: number] & { __brand?: 'linear2020' }

export interface ShapeState {
  transform: Float32Array /* mat3 */
  color: LinearRec2020
  opacity: number
}
export interface Scene {
  width: number
  height: number
  fps: number
  durationS: number
  background: LinearRec2020
}

/** Receives each finished frame: RGBA f16, linear Rec.2020, row-major, top row first. */
export interface FrameSink {
  onFrame(index: number, pixels: Float16Array): void | Promise<void>
  onDone?(): void | Promise<void>
}

export interface FrameState {
  background: LinearRec2020
  shapes: ShapeState[]
  texts: ShapeState[] // textured quads, drawn after the shapes
}
