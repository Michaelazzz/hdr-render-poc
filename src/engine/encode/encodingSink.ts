import type { FrameSink } from '@/engine/types'
import type { YuvConverter } from '@/engine/gpu/yuvConverter'

export const HDR10_COLOR_SPACE: VideoColorSpaceInit = {
  primaries: 'bt2020' as VideoColorPrimaries,
  transfer: 'pq' as VideoTransferCharacteristics,
  matrix: 'bt2020-ncl' as VideoMatrixCoefficients,
  fullRange: false,
}

export interface EncodeOptions {
  width: number
  height: number
  fps: number
  codec: string // e.g. 'vp09.02.31.10.01.09.16.09.00'
  bitrate: number // bits per second
  keyFrameEvery: number // frames
  maxQueue?: number // backpressure threshold
}

export interface EncodedVideo {
  codec: string
  chunks: EncodedVideoChunk[]
  metas: (EncodedVideoChunkMetadata | undefined)[]
  decoderConfig?: VideoDecoderConfig
  bytes: number
  keyFrames: number
}

export type EncodingSink = FrameSink & {
  result: EncodedVideo
  /** Stop and release the encoder (e.g. after cancelling). */
  close(): void
}

export function encodingSink(yuv: YuvConverter, opts: EncodeOptions): EncodingSink {
  const { width, height, fps, codec, bitrate, keyFrameEvery, maxQueue = 4 } = opts
  const frameDurationUs = 1_000_000 / fps

  const result: EncodedVideo = { codec, chunks: [], metas: [], bytes: 0, keyFrames: 0 }
  let encoderError: unknown = null

  const encoder = new VideoEncoder({
    output: (chunk, meta) => {
      result.chunks.push(chunk)
      result.metas.push(meta)
      result.bytes += chunk.byteLength
      if (chunk.type === 'key') result.keyFrames++
      if (meta?.decoderConfig) result.decoderConfig = meta.decoderConfig
    },
    error: (e) => (encoderError = e),
  })

  encoder.configure({ codec, width, height, bitrate, framerate: fps, latencyMode: 'quality' })

  /** Wait until the encoder has room, so frames don't pile up in memory. */
  async function waitForRoom() {
    while (encoder.encodeQueueSize > maxQueue) {
      await new Promise<void>((resolve) =>
        encoder.addEventListener('dequeue', () => resolve(), { once: true }),
      )
    }
  }

  return {
    result,

    async onFrame(i) {
      if (encoderError) throw encoderError

      // The render target still holds frame i: convert it on the GPU
      const planes = await yuv.convert()

      const frame = new VideoFrame(planes, {
        format: 'I420P10' as VideoPixelFormat,
        codedWidth: width,
        codedHeight: height,
        timestamp: Math.round(i * frameDurationUs), // microseconds
        duration: Math.round(frameDurationUs),
        colorSpace: HDR10_COLOR_SPACE,
      })

      await waitForRoom()
      encoder.encode(frame, { keyFrame: i % keyFrameEvery === 0 })
      frame.close() // the encoder keeps its own reference
    },

    async onDone() {
      await encoder.flush() // wait for every queued frame to come out
      encoder.close()
      if (encoderError) throw encoderError
    },

    close() {
      if (encoder.state !== 'closed') encoder.close()
    },
  }
}
