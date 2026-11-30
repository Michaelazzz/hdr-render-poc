import toYuvWgsl from './shaders/toYuv.wgsl?raw'

export interface YuvConverter {
  /** Record the conversion of `source` into the output buffer. */
  encode(encoder: GPUCommandEncoder): void
  /** Convert the current contents of `source` and read the planes back. */
  convert(): Promise<Uint16Array>
  readonly byteLength: number
}

export function createYuvConverter(device: GPUDevice, source: GPUTexture): YuvConverter {
  const { width, height } = source
  if (width % 4 !== 0 || height % 2 !== 0)
    throw new Error('YUV conversion needs width % 4 == 0 and height % 2 == 0')

  const values = width * height * 1.5 // Y + Cb + Cr
  const byteLength = values * 2 // u16 each

  const outBuffer = device.createBuffer({
    label: 'yuv-out',
    size: byteLength,
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC,
  })
  const readback = device.createBuffer({
    label: 'yuv-readback',
    size: byteLength,
    usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
  })

  const module = device.createShaderModule({ label: 'toYuv', code: toYuvWgsl })
  const pipeline = device.createComputePipeline({
    label: 'toYuv',
    layout: 'auto',
    compute: { module, entryPoint: 'main' },
  })
  const bindGroup = device.createBindGroup({
    layout: pipeline.getBindGroupLayout(0),
    entries: [
      { binding: 0, resource: source.createView() },
      { binding: 1, resource: { buffer: outBuffer } },
    ],
  })

  function encode(encoder: GPUCommandEncoder) {
    const pass = encoder.beginComputePass({ label: 'toYuv' })
    pass.setPipeline(pipeline)
    pass.setBindGroup(0, bindGroup)
    pass.dispatchWorkgroups(Math.ceil(width / 4 / 8), Math.ceil(height / 2 / 8)) // 40 × 45
    pass.end()
    encoder.copyBufferToBuffer(outBuffer, 0, readback, 0, byteLength)
  }

  async function convert(): Promise<Uint16Array> {
    const encoder = device.createCommandEncoder({ label: 'toYuv' })
    encode(encoder)
    device.queue.submit([encoder.finish()])
    await readback.mapAsync(GPUMapMode.READ)
    try {
      return new Uint16Array(readback.getMappedRange()).slice()
    } finally {
      readback.unmap()
    }
  }

  return { encode, convert, byteLength }
}
