import previewWgsl from './shaders/preview.wgsl?raw'
import { DEFAULT_WHITE_POINT } from '@/engine/colour/preview'

export interface Preview {
  encode(encoder: GPUCommandEncoder, view?: GPUTextureView): void
  setWhitePoint(Lw: number): void
  readonly format: GPUTextureFormat
}

export function createPreview(
  device: GPUDevice,
  canvas: HTMLCanvasElement,
  source: GPUTexture,
  whitePoint = DEFAULT_WHITE_POINT,
): Preview {
  const context = canvas.getContext('webgpu')
  if (!context) throw new Error('Could not get a WebGPU context for the preview canvas')

  const format = navigator.gpu.getPreferredCanvasFormat() // 'rgba8unorm' on the test machine
  context.configure({ device, format, alphaMode: 'opaque' })

  const module = device.createShaderModule({ label: 'preview', code: previewWgsl })
  const pipeline = device.createRenderPipeline({
    label: 'preview',
    layout: 'auto',
    vertex: { module, entryPoint: 'vs' },
    fragment: { module, entryPoint: 'fs', targets: [{ format }] },
    primitive: { topology: 'triangle-list' },
  })

  // A uniform struct is padded to 16 bytes, even with only one f32 in it
  const params = device.createBuffer({
    label: 'preview-params',
    size: 16,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  })
  const setWhitePoint = (Lw: number) =>
    device.queue.writeBuffer(params, 0, new Float32Array([Lw, 0, 0, 0]))
  setWhitePoint(whitePoint)

  const bindGroup = device.createBindGroup({
    layout: pipeline.getBindGroupLayout(0),
    entries: [
      { binding: 0, resource: source.createView() },
      { binding: 1, resource: { buffer: params } },
    ],
  })

  function encode(encoder: GPUCommandEncoder, view?: GPUTextureView) {
    const pass = encoder.beginRenderPass({
      colorAttachments: [
        {
          view: view ?? context!.getCurrentTexture().createView(),
          clearValue: { r: 0, g: 0, b: 0, a: 1 },
          loadOp: 'clear',
          storeOp: 'store',
        },
      ],
    })
    pass.setPipeline(pipeline)
    pass.setBindGroup(0, bindGroup)
    pass.draw(3) // the full-screen triangle
    pass.end()
  }

  return { encode, setWhitePoint, format }
}
