import type { FrameState } from '@/engine/types'
import type { Renderer } from '@/engine/gpu/renderer'
import type { Preview } from '@/engine/gpu/preview'
import { sdrPreview } from '@/engine/colour/preview'

export interface PreviewCheck {
  maxDiff: number // largest difference in any channel, in 0–255 steps
  mismatches: number // channels differing by more than 1
  worst: { x: number; y: number; expected: number[]; gpu: number[] } | null
}

export async function verifyPreview(
  device: GPUDevice,
  renderer: Renderer,
  preview: Preview,
  frame: FrameState,
): Promise<PreviewCheck> {
  const { width, height } = renderer.target
  const hdr = await renderer.renderFrame(frame)

  // Offscreen copy of the preview that we can read back
  const tex = device.createTexture({
    label: 'preview-check',
    size: [width, height],
    format: preview.format,
    usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC,
  })
  const bytesPerRow = Math.ceil((width * 4) / 256) * 256
  const buf = device.createBuffer({
    label: 'preview-check-readback',
    size: bytesPerRow * height,
    usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
  })

  const encoder = device.createCommandEncoder()
  preview.encode(encoder, tex.createView())
  encoder.copyTextureToBuffer(
    { texture: tex },
    { buffer: buf, bytesPerRow, rowsPerImage: height },
    [width, height],
  )
  device.queue.submit([encoder.finish()])

  await buf.mapAsync(GPUMapMode.READ)
  let bytes: Uint8Array
  try {
    bytes = new Uint8Array(buf.getMappedRange()).slice()
  } finally {
    buf.unmap()
  }
  buf.destroy()
  tex.destroy()

  // Some platforms prefer BGRA canvases; put channels back in RGB order
  const bgra = preview.format.startsWith('bgra')

  const result: PreviewCheck = { maxDiff: 0, mismatches: 0, worst: null }
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const h = (y * width + x) * 4
      const b = y * bytesPerRow + x * 4
      const expected = sdrPreview([hdr[h]!, hdr[h + 1]!, hdr[h + 2]!]).map((v) =>
        Math.round(v * 255),
      )
      const gpu = bgra
        ? [bytes[b + 2]!, bytes[b + 1]!, bytes[b]!]
        : [bytes[b]!, bytes[b + 1]!, bytes[b + 2]!]

      for (let c = 0; c < 3; c++) {
        const d = Math.abs(expected[c]! - gpu[c]!)
        if (d > 1) result.mismatches++
        if (d > result.maxDiff) {
          result.maxDiff = d
          result.worst = { x, y, expected, gpu }
        }
      }
    }
  }
  return result
}
