import { ref, shallowRef } from 'vue'
import { initGpu } from '@/engine/gpu/device'
import { createRenderer, type Renderer } from '@/engine/gpu/renderer'
import { renderAll, collectingSink } from '@/engine/gpu/renderAll'
import { demoScene, demoShapes } from '@/engine/scene/demoScene'
import { frameCount } from '@/engine/scene/animate'

export function useRenderer() {
  const status = ref<'idle' | 'rendering' | 'done' | 'cancelled' | 'error'>('idle')
  const framesDone = ref(0)
  const totalFrames = frameCount(demoScene)
  const lastRunMs = ref<number | null>(null)

  // Heavy objects stay out of deep reactivity
  const frames = shallowRef<Float16Array[]>([])
  let renderer: Renderer | null = null
  let abort: AbortController | null = null

  async function getRenderer() {
    if (!renderer) {
      const device = await initGpu()
      renderer = createRenderer(device, demoScene.width, demoScene.height)
    }
    return renderer
  }

  async function start() {
    if (status.value === 'rendering') return
    status.value = 'rendering'
    framesDone.value = 0
    frames.value = [] // release the previous run's frames before allocating new ones
    abort = new AbortController()

    try {
      const sink = collectingSink()
      const result = await renderAll(await getRenderer(), demoScene, demoShapes, sink, {
        signal: abort.signal,
        onProgress: (done) => (framesDone.value = done),
      })
      frames.value = sink.frames
      lastRunMs.value = result.ms
      status.value = 'done'

      // sanity check
      for (const i of [0, 150, 299]) {
        const f = sink.frames[i]
        let max = 0,
          bad = 0
        for (let j = 0; j < f!.length; j++) {
          const v = f![j]
          if (!Number.isFinite(v)) bad++
          else if (v! > max) max = v!
        }
        console.log(`frame ${i}: length ${f!.length}, max ${max}, non-finite ${bad}`)
      }

      console.log(
        `Rendered ${result.frames} frames in ${result.ms.toFixed(0)} ms ` +
          `(${(result.frames / (result.ms / 1000)).toFixed(1)} fps)`,
      )
    } catch (err) {
      if (abort.signal.aborted) {
        status.value = 'cancelled'
      } else {
        status.value = 'error'
        console.error('Render failed:', err)
      }
    }
  }

  function cancel() {
    abort?.abort()
  }

  return { status, framesDone, totalFrames, lastRunMs, frames, start, cancel }
}
