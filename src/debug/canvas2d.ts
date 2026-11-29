import type { FrameState, LinearRec2020 } from '@/engine/types'

// Rec.2020 → Rec.709 primaries, scale down HDR, clamp, approximate sRGB gamma.
const EXPOSURE = 1 / 4

function rough709([r, g, b]: LinearRec2020): string {
  const lin = [
    1.6605 * r - 0.5876 * g - 0.0728 * b,
    -0.1246 * r + 1.1329 * g - 0.0083 * b,
    -0.0182 * r - 0.1006 * g + 1.1187 * b,
  ]
  const [R, G, B] = lin.map((v) => {
    const c = Math.min(1, Math.max(0, v * EXPOSURE))
    return Math.round(Math.pow(c, 1 / 2.2) * 255)
  })
  return `rgb(${R} ${G} ${B})`
}

export function drawDebug(ctx: CanvasRenderingContext2D, frame: FrameState) {
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.globalAlpha = 1
  ctx.fillStyle = rough709(frame.background)
  ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height)

  for (const s of frame.shapes) {
    const m = s.transform
    ctx.setTransform(m[0]!, m[1]!, m[3]!, m[4]!, m[6]!, m[7]!) // a, b, c, d, tx, ty
    ctx.globalAlpha = s.opacity
    ctx.fillStyle = rough709(s.color)
    ctx.fillRect(-0.5, -0.5, 1, 1) // unit quad centred on the origin
  }

  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.globalAlpha = 1
}
