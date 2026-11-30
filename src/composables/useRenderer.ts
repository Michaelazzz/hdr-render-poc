import { ref, shallowRef, type Ref } from 'vue'
import { initGpu } from '@/engine/gpu/device'
import { createRenderer, type Renderer } from '@/engine/gpu/renderer'
import { renderAll, collectingSink } from '@/engine/gpu/renderAll'
import { demoScene, demoShapes } from '@/engine/scene/demoScene'
import { frameCount, sceneAt } from '@/engine/scene/animate'
import { createPreview, type Preview } from '@/engine/gpu/preview'
import { verifyPreview } from '@/debug/verifyPreview'

export function useRenderer(canvas: Ref<HTMLCanvasElement | null>) {
  const status = ref<'idle' | 'rendering' | 'done' | 'cancelled' | 'error'>('idle')
  const framesDone = ref(0)
  const totalFrames = frameCount(demoScene)
  const lastRunMs = ref<number | null>(null)

  // Heavy objects stay out of deep reactivity
  const frames = shallowRef<Float16Array[]>([])
  let renderer: Renderer | null = null
  let abort: AbortController | null = null
  let device: GPUDevice | null = null
  let preview: Preview | null = null

  async function getRenderer() {
    if (!renderer) {
      device = await initGpu()
      renderer = createRenderer(device, demoScene.width, demoScene.height)
      if (canvas.value) {
        preview = createPreview(device, canvas.value, renderer.target)
        renderer.afterDraw = (encoder) => preview!.encode(encoder)
      }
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

  async function verify() {
    if (status.value === 'rendering') return
    const r = await getRenderer()
    if (!device || !preview) {
      console.warn('No preview to verify')
      return
    }

    for (const i of [0, 150]) {
      // frame 0: no overlaps; frame 150: three-way overlap
      const check = await verifyPreview(device, r, preview, sceneAt(demoScene, demoShapes, i))
      console.log(
        `frame ${i}: max diff ${check.maxDiff}, mismatches ${check.mismatches}`,
        check.worst,
      )
    }
  }

  return { status, framesDone, totalFrames, lastRunMs, frames, start, cancel, verify }
}
