export async function initGpu(): Promise<GPUDevice> {
  if (!navigator.gpu) throw new Error('WebGPU is not available in this browser')

  const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' })
  if (!adapter) throw new Error('No suitable GPU adapter found')

  const device = await adapter.requestDevice({ label: 'hdr-device' })

  // Report problems instead of failing silently
  device.lost.then((info) => console.error(`GPU device lost (${info.reason}): ${info.message}`))
  device.addEventListener('uncapturederror', (e) =>
    console.error('WebGPU error:', (e as GPUUncapturedErrorEvent).error.message),
  )

  return device
}
