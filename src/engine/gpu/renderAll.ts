import type { FrameSink, Scene } from '@/engine/types'
import { frameCount, sceneAt, type ShapeAnim } from '@/engine/scene/animate'
import type { Renderer } from './renderer'

export interface RenderOptions {
  signal?: AbortSignal
  onProgress?: (done: number, total: number) => void
  /** Textured quads (e.g. text) drawn on top of the shapes. */
  texts?: readonly ShapeAnim[]
}

export interface RenderResult {
  frames: number
  ms: number
}

export async function renderAll(
  renderer: Renderer,
  scene: Scene,
  shapes: readonly ShapeAnim[],
  sink: FrameSink,
  { signal, onProgress, texts = [] }: RenderOptions = {},
): Promise<RenderResult> {
  const total = frameCount(scene)
  const start = performance.now()

  for (let i = 0; i < total; i++) {
    signal?.throwIfAborted() // stop cleanly if cancelled
    const pixels = await renderer.renderFrame(sceneAt(scene, shapes, i, texts))
    await sink.onFrame(i, pixels)
    onProgress?.(i + 1, total)
  }

  await sink.onDone?.()
  return { frames: total, ms: performance.now() - start }
}

/** Keeps every frame in memory (~7.4 MB each, ~2.2 GB for 300). */
export function collectingSink(): FrameSink & { frames: Float16Array[] } {
  const frames: Float16Array[] = []
  return {
    frames,
    onFrame(i, pixels) {
      frames[i] = pixels
    },
  }
}

/** Send every frame to several sinks, in order. */
export function teeSink(...sinks: FrameSink[]): FrameSink {
  return {
    async onFrame(i, pixels) {
      for (const s of sinks) await s.onFrame(i, pixels)
    },
    async onDone() {
      for (const s of sinks) await s.onDone?.()
    },
  }
}
