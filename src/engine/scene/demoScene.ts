import type { Scene } from '@/engine/types'
import { easeInOutCubic, type ShapeAnim } from './animate'
import type { TextImage } from '@/engine/text/rasteriseText'

const TAU = Math.PI * 2

export const demoScene: Scene = {
  width: 1280,
  height: 720,
  fps: 30,
  durationS: 10,
  background: [0.1, 0.25, 0.8],
}

const shapeA: ShapeAnim = {
  color: [0, 3, 0],
  position: [
    { t: 0, value: [120, 200] },
    { t: 10, value: [1260, 200] },
  ],
  rotation: [
    { t: 0, value: 0 },
    { t: 10, value: 2 * TAU },
  ],
  scale: [{ t: 0, value: [1, 1] }],
  skew: [{ t: 0, value: [0, 0] }],
  opacity: [
    { t: 0, value: 1 },
    { t: 5, value: 0.4 },
    { t: 10, value: 1 },
  ],
}

const shapeB: ShapeAnim = {
  color: [4, 0.6, 0], // HDR red-orange, ~300 nits
  position: [
    { t: 0, value: [640, 380] },
    { t: 5, value: [640, 300], ease: easeInOutCubic }, // drifts up to meet A
    { t: 10, value: [640, 380], ease: easeInOutCubic },
  ],
  rotation: [{ t: 0, value: 0 }], // no rotation: makes the skew easy to see
  scale: [
    { t: 0, value: [1, 1] },
    { t: 2.5, value: [0.6, 0.6], ease: easeInOutCubic },
    { t: 5, value: [1.8, 1.8], ease: easeInOutCubic }, // largest when shapes overlap
    { t: 7.5, value: [0.8, 1.4], ease: easeInOutCubic }, // non-uniform: tall and narrow
    { t: 10, value: [1, 1], ease: easeInOutCubic },
  ],
  skew: [
    { t: 0, value: [0, 0] },
    { t: 3, value: [0.5, 0], ease: easeInOutCubic }, // ~29° horizontal lean
    { t: 6, value: [-0.5, 0.2], ease: easeInOutCubic }, // lean the other way, plus a little vertical skew
    { t: 10, value: [0, 0], ease: easeInOutCubic },
  ],
  opacity: [
    { t: 0, value: 0.9 },
    { t: 5, value: 0.6, ease: easeInOutCubic },
    { t: 10, value: 0.9, ease: easeInOutCubic },
  ],
}

const shapeC: ShapeAnim = {
  color: [5, 1, 5], // HDR magenta, ~465 nits
  position: [
    { t: 0, value: [200, 560] }, // bottom-left
    { t: 2.5, value: [400, 150], ease: easeInOutCubic }, // up to top-left
    { t: 5, value: [760, 380], ease: easeInOutCubic }, // through the centre, over B
    { t: 7.5, value: [1080, 560] }, // bottom-right (linear)
    { t: 10, value: [200, 560], ease: easeInOutCubic }, // back along the bottom
  ],
  rotation: [
    { t: 0, value: 0 },
    { t: 10, value: -TAU }, // one spin, opposite direction to A
  ],
  scale: [
    { t: 0, value: [1, 1] },
    { t: 5, value: [1.3, 0.8], ease: easeInOutCubic }, // squashed while crossing the centre
    { t: 10, value: [1, 1], ease: easeInOutCubic },
  ],
  skew: [{ t: 0, value: [0, 0] }],
  opacity: [
    { t: 0, value: 1 },
    { t: 3, value: 0.3 }, // fades out (linear)
    { t: 6, value: 0.8, ease: easeInOutCubic }, // partly back for the overlap
    { t: 10, value: 1, ease: easeInOutCubic },
  ],
}

export const demoShapes: ShapeAnim[] = [shapeA, shapeB, shapeC]

export const DEMO_TITLE = 'HDR · Rec.2020'

/**
 * The title animation. The quad size comes from the rasterised text image, which is
 * created in the browser (useRenderer), so this module stays importable in unit tests.
 */
export function createDemoTexts(image: TextImage): ShapeAnim[] {
  const title: ShapeAnim = {
    color: [2, 2, 2], // white at ≈ 406 nits: visibly brighter than SDR white (1.0 = 203 nits)
    size: [image.width, image.height],
    position: [{ t: 0, value: [640, 640] }], // bottom centre
    rotation: [{ t: 0, value: 0 }],
    scale: [
      { t: 0, value: [0.8, 0.8] },
      { t: 1.5, value: [1, 1], ease: easeInOutCubic },
    ],
    skew: [{ t: 0, value: [0, 0] }],
    opacity: [
      { t: 0, value: 0 },
      { t: 1.5, value: 1, ease: easeInOutCubic }, // fade in
      { t: 8.5, value: 1 },
      { t: 10, value: 0, ease: easeInOutCubic }, // fade out
    ],
  }
  return [title]
}
