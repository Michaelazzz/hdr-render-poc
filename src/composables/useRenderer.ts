import { ref, shallowRef, type Ref } from 'vue'
import { initGpu } from '@/engine/gpu/device'
import { createRenderer, type Renderer } from '@/engine/gpu/renderer'
import { renderAll, collectingSink } from '@/engine/gpu/renderAll'
import { demoScene, demoShapes, createDemoTexts, DEMO_TITLE } from '@/engine/scene/demoScene'
import { rasteriseText } from '@/engine/text/rasteriseText'
import { frameCount, sceneAt } from '@/engine/scene/animate'
import { createPreview, type Preview } from '@/engine/gpu/preview'
import { verifyPreview } from '@/debug/verifyPreview'
import { createYuvConverter, type YuvConverter } from '@/engine/gpu/yuvConverter'
import { verifyYuv } from '@/debug/verifyYuv'
import { encodingSink, type EncodedVideo, type EncodingSink } from '@/engine/encode/encodingSink'
import { teeSink } from '@/engine/gpu/renderAll'
import type { FrameSink } from '@/engine/types'
import { muxWebm } from '@/engine/encode/mux'

export function useRenderer(canvas: Ref<HTMLCanvasElement | null>) {
  // Rasterise the title once (needs OffscreenCanvas, so it happens here in the browser)
  const textImage = rasteriseText(DEMO_TITLE)
  const demoTexts = createDemoTexts(textImage)

  const status = ref<'idle' | 'rendering' | 'done' | 'cancelled' | 'error'>('idle')
  const framesDone = ref(0)
  const totalFrames = frameCount(demoScene)
  const lastRunMs = ref<number | null>(null)
  const keepFrames = ref(true)
  const encodeVideo = ref(false)
  const encoded = shallowRef<EncodedVideo | null>(null)

  // Heavy objects stay out of deep reactivity
  const frames = shallowRef<Float16Array[]>([])
  let renderer: Renderer | null = null
  let abort: AbortController | null = null
  let device: GPUDevice | null = null
  let preview: Preview | null = null
  let yuv: YuvConverter | null = null

  async function getRenderer() {
    if (!renderer) {
      device = await initGpu()
      renderer = createRenderer(device, demoScene.width, demoScene.height, {
        textImage,
      })
      yuv = createYuvConverter(device, renderer.target)
      if (canvas.value) {
        preview = createPreview(device, canvas.value, renderer.target)
        renderer.afterDraw = (encoder) => preview!.encode(encoder)
      }
    }
    return renderer
  }

  async function start() {
    if (status.value === 'rendering') return
    if (!keepFrames.value && !encodeVideo.value) {
      console.warn('Nothing to do: enable "Keep float frames" or "Encode HDR video"')
      return
    }
    status.value = 'rendering'
    framesDone.value = 0
    frames.value = []
    encoded.value = null
    abort = new AbortController()

    let encSink: EncodingSink | null = null
    try {
      const r = await getRenderer()
      const sinks: FrameSink[] = []

      const collect = keepFrames.value ? collectingSink() : null
      if (collect) sinks.push(collect)

      if (encodeVideo.value) {
        encSink = encodingSink(yuv!, {
          width: demoScene.width,
          height: demoScene.height,
          fps: demoScene.fps,
          codec: 'vp09.02.31.10.01.09.16.09.00',
          bitrate: 8_000_000,
          keyFrameEvery: 60,
        })
        sinks.push(encSink)
      }

      const result = await renderAll(r, demoScene, demoShapes, teeSink(...sinks), {
        signal: abort.signal,
        onProgress: (done) => (framesDone.value = done),
        texts: demoTexts,
      })

      if (collect) frames.value = collect.frames
      if (encSink) {
        encoded.value = encSink.result
        const e = encSink.result
        console.log(
          `Encoded ${e.chunks.length} chunks, ${(e.bytes / 1e6).toFixed(2)} MB, ` +
            `${e.keyFrames} keyframes`,
          e.decoderConfig,
        )
      }
      lastRunMs.value = result.ms
      status.value = 'done'
      console.log(
        `Rendered ${result.frames} frames in ${result.ms.toFixed(0)} ms ` +
          `(${(result.frames / (result.ms / 1000)).toFixed(1)} fps)`,
      )
    } catch (err) {
      encSink?.close()
      if (abort.signal.aborted) status.value = 'cancelled'
      else {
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
      const check = await verifyPreview(device, r, preview, sceneAt(demoScene, demoShapes, i, demoTexts))
      console.log(
        `frame ${i}: max diff ${check.maxDiff}, mismatches ${check.mismatches}`,
        check.worst,
      )
    }
  }

  async function verifyYuvConversion() {
    if (status.value === 'rendering') return
    const r = await getRenderer()
    if (!yuv) return
    for (const i of [0, 150]) {
      const res = await verifyYuv(r, yuv, sceneAt(demoScene, demoShapes, i, demoTexts))
      console.log(
        `frame ${i}: values ${res.length}, max diff ${res.maxDiff}, mismatches ${res.mismatches}, worst index ${res.worstIndex}`,
      )
    }
  }

  async function downloadVideo() {
    if (!encoded.value) return
    const blob = await muxWebm(encoded.value, demoScene.fps)
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = 'hdr-render.webm'
    a.click()
    URL.revokeObjectURL(url)
    console.log(`WebM: ${(blob.size / 1e6).toFixed(2)} MB`)
  }

  return {
    status,
    framesDone,
    totalFrames,
    lastRunMs,
    frames,
    keepFrames,
    encodeVideo,
    encoded,
    start,
    cancel,
    verify,
    verifyYuvConversion,
    downloadVideo,
  }
}
