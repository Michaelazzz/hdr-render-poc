import type { FrameState } from '@/engine/types'
import type { Renderer } from '@/engine/gpu/renderer'
import type { YuvConverter } from '@/engine/gpu/yuvConverter'
import { toI420P10 } from '@/engine/encode/yuv'

export async function verifyYuv(renderer: Renderer, yuv: YuvConverter, frame: FrameState) {
  const { width, height } = renderer.target
  const hdr = await renderer.renderFrame(frame)
  const gpu = await yuv.convert()
  const cpu = toI420P10(hdr, width, height)

  let maxDiff = 0
  let mismatches = 0
  let worstIndex = -1
  for (let i = 0; i < cpu.length; i++) {
    const d = Math.abs(cpu[i]! - gpu[i]!)
    if (d > 1) mismatches++
    if (d > maxDiff) {
      maxDiff = d
      worstIndex = i
    }
  }
  return { maxDiff, mismatches, worstIndex, length: gpu.length }
}
