export interface TextImage {
  canvas: OffscreenCanvas
  width: number
  height: number
}

/** Draw `text` white-on-transparent; alpha = glyph coverage. */
export function rasteriseText(text: string, font = 'bold 96px sans-serif', padding = 8): TextImage {
  const measure = new OffscreenCanvas(1, 1).getContext('2d')!
  measure.font = font
  const m = measure.measureText(text)

  const width = Math.ceil(m.actualBoundingBoxLeft + m.actualBoundingBoxRight) + 2 * padding
  const height = Math.ceil(m.actualBoundingBoxAscent + m.actualBoundingBoxDescent) + 2 * padding

  const canvas = new OffscreenCanvas(width, height)
  const ctx = canvas.getContext('2d')!
  ctx.font = font
  ctx.fillStyle = 'white'
  ctx.textBaseline = 'alphabetic'
  ctx.fillText(text, padding + m.actualBoundingBoxLeft, padding + m.actualBoundingBoxAscent)

  return { canvas, width, height }
}
