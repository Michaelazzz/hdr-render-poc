import type { LinearRec2020, FrameState } from '@/engine/types'
import * as m3 from '@/engine/math/mat3'
import shapesWgsl from './shaders/shapes.wgsl?raw'

export const TARGET_FORMAT: GPUTextureFormat = 'rgba16float'
const BYTES_PER_PIXEL = 8 // 4 channels × 2 bytes (f16)
export const FLOATS_PER_SHAPE = 16 // mat3x3 (12, padded) + vec4 color (4)

export function createTarget(device: GPUDevice, width: number, height: number): GPUTexture {
  return device.createTexture({
    label: 'hdr-target',
    size: [width, height],
    format: TARGET_FORMAT,
    usage:
      GPUTextureUsage.RENDER_ATTACHMENT | // we draw into it
      GPUTextureUsage.COPY_SRC | // we copy it to a buffer for readback
      GPUTextureUsage.TEXTURE_BINDING, // preview samples it
  })
}

/** Rows in a texture→buffer copy must be padded to a multiple of 256 bytes. */
export const alignedBytesPerRow = (width: number) =>
  Math.ceil((width * BYTES_PER_PIXEL) / 256) * 256

export function createReadbackBuffer(device: GPUDevice, width: number, height: number): GPUBuffer {
  return device.createBuffer({
    label: 'readback',
    size: alignedBytesPerRow(width) * height,
    usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
  })
}

/** clear the target to the background colour and read it back. */
export async function renderBackgroundOnly(
  device: GPUDevice,
  target: GPUTexture,
  readback: GPUBuffer,
  background: LinearRec2020,
): Promise<Float16Array> {
  const { width, height } = target
  const bytesPerRow = alignedBytesPerRow(width)
  const [r, g, b] = background

  const encoder = device.createCommandEncoder({ label: 'frame' })

  const pass = encoder.beginRenderPass({
    colorAttachments: [
      {
        view: target.createView(),
        clearValue: { r, g, b, a: 1 }, // values above 1 are kept in a float target
        loadOp: 'clear',
        storeOp: 'store',
      },
    ],
  })
  pass.end() // draw the shapes here

  encoder.copyTextureToBuffer(
    { texture: target },
    { buffer: readback, bytesPerRow, rowsPerImage: height },
    [width, height],
  )

  device.queue.submit([encoder.finish()])

  await readback.mapAsync(GPUMapMode.READ)

  try {
    const mapped = new Float16Array(readback.getMappedRange())
    return unpadRows(mapped, width, height, bytesPerRow) // always returns a copy
  } finally {
    readback.unmap()
  }
}

// replaces renderBackgroundOnly
export interface Renderer {
  renderFrame(frame: FrameState): Promise<Float16Array>
  target: GPUTexture
  // Optional extra GPU work after the shapes are drawn
  afterDraw?: (encoder: GPUCommandEncoder) => void
}

export function createRenderer(
  device: GPUDevice,
  width: number,
  height: number,
  maxShapes = 16,
): Renderer {
  const target = createTarget(device, width, height)
  const readback = createReadbackBuffer(device, width, height)
  const bytesPerRow = alignedBytesPerRow(width)
  const P = m3.pixelToClip(width, height)

  const shapeBuffer = device.createBuffer({
    label: 'shapes',
    size: maxShapes * FLOATS_PER_SHAPE * 4,
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
  })

  const module = device.createShaderModule({ label: 'shapes', code: shapesWgsl })

  const premultipliedOver: GPUBlendComponent = {
    srcFactor: 'one',
    dstFactor: 'one-minus-src-alpha',
    operation: 'add',
  }

  const pipeline = device.createRenderPipeline({
    label: 'shapes',
    layout: 'auto',
    vertex: { module, entryPoint: 'vs' },
    fragment: {
      module,
      entryPoint: 'fs',
      targets: [
        { format: TARGET_FORMAT, blend: { color: premultipliedOver, alpha: premultipliedOver } },
      ],
    },
    primitive: { topology: 'triangle-list', cullMode: 'none' },
  })

  const bindGroup = device.createBindGroup({
    layout: pipeline.getBindGroupLayout(0),
    entries: [{ binding: 0, resource: { buffer: shapeBuffer } }],
  })

  const renderer: Renderer = { target, renderFrame }

  async function renderFrame(frame: FrameState): Promise<Float16Array> {
    if (frame.shapes.length > maxShapes) throw new Error('Too many shapes for shape buffer')
    device.queue.writeBuffer(shapeBuffer, 0, packShapes(frame, P))

    const [r, g, b] = frame.background
    const encoder = device.createCommandEncoder({ label: 'frame' })
    const pass = encoder.beginRenderPass({
      colorAttachments: [
        {
          view: target.createView(),
          clearValue: { r, g, b, a: 1 },
          loadOp: 'clear',
          storeOp: 'store',
        },
      ],
    })
    pass.setPipeline(pipeline)
    pass.setBindGroup(0, bindGroup)
    pass.draw(6, frame.shapes.length) // 6 vertices per quad, one instance per shape
    pass.end()

    renderer.afterDraw?.(encoder) // preview pass

    encoder.copyTextureToBuffer(
      { texture: target },
      { buffer: readback, bytesPerRow, rowsPerImage: height },
      [width, height],
    )
    device.queue.submit([encoder.finish()])

    await readback.mapAsync(GPUMapMode.READ)
    try {
      return unpadRows(new Float16Array(readback.getMappedRange()), width, height, bytesPerRow)
    } finally {
      readback.unmap()
    }
  }

  return renderer
}

/**
 * Remove the 256-byte row padding from a texture→buffer copy.
 * Returns a tightly packed RGBA array of width × height pixels.
 */
export function unpadRows(
  src: Float16Array,
  width: number,
  height: number,
  bytesPerRow: number,
): Float16Array {
  const rowValues = width * 4 // values per row of real data
  const srcStride = bytesPerRow / 2 // values per padded row (2 bytes per f16)

  if (srcStride === rowValues) return src.slice() // no padding (e.g. 1280 px): plain copy

  const out = new Float16Array(rowValues * height)
  for (let y = 0; y < height; y++) {
    out.set(src.subarray(y * srcStride, y * srcStride + rowValues), y * rowValues)
  }
  return out
}

export function packShapes(frame: FrameState, pixelToClip: m3.Mat3): Float32Array {
  const out = new Float32Array(frame.shapes.length * FLOATS_PER_SHAPE)
  frame.shapes.forEach((s, i) => {
    const base = i * FLOATS_PER_SHAPE
    out.set(m3.toWgslMat3(m3.multiply(pixelToClip, s.transform)), base)
    out.set([s.color[0], s.color[1], s.color[2], s.opacity], base + 12)
  })
  return out
}
