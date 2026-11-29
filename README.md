# HDR Video Frame Rendering POC

A browser-only proof of concept that renders Rec.2100/Rec.2020 HDR video frames:
1280×720, 30 fps, 10 seconds (300 frames). An HDR background and three animated
100×100 shapes are rendered into floating-point frames, with a live SDR preview
shown during rendering.

> **Status:** 🚧 Scene, animation and WebGPU float rendering of all 300 frames done. SDR preview not yet implemented. See [Progress](#progress).

---

## Running it

**Requirements**

- Node.js 20.19+ or 22.12+
- Chrome with WebGPU available. Check that https://webgpureport.org lists an adapter (`chrome://gpu` alone isn't enough: it can say "Hardware accelerated" while pages still get no adapter).
- **Linux:** Chrome doesn't expose WebGPU to pages by default on all Linux setups. Enable `chrome://flags/#enable-unsafe-webgpu` and relaunch.

**Tested on:** Ubuntu 24.04 (X11), Chrome 158, Intel Arc Graphics (Meteor Lake), Mesa 25.2, SDR display.

```bash
npm install
npm run dev       # development server
npm run build     # static build in dist/
npm run test:unit # unit tests (Vitest)
```

---

## Approach

1. **Scene and animation** ✅: a pure function `sceneAt(scene, shapes, frameIndex)` returns the background plus each shape's transform (translate, rotate, skew, scale as a 2D affine `mat3`), colour and opacity. See [Scene and animation](#scene-and-animation).
2. **Render** ✅: WebGPU draws each frame into an offscreen `rgba16float` texture, compositing in linear light with premultiplied alpha. See [Rendering](#rendering-enginegpu).
3. **Readback** ✅: the texture is copied to a mappable buffer and returned as a `Float16Array` per frame.
4. **Preview:** a second pass tone-maps the frame to SDR and draws it to the visible canvas.
5. **(Stretch)** The frames are converted to PQ, Y′CbCr BT.2020 and 10-bit 4:2:0, then encoded with WebCodecs `VideoEncoder` and muxed into an HDR video file.

---

## Colour pipeline

| Stage                | Representation                                                                  |
| -------------------- | ------------------------------------------------------------------------------- |
| Working space        | Linear light, **Rec.2020 primaries**                                            |
| Brightness anchor    | **1.0 = 203 nits** (BT.2408 HDR reference white); PQ peak of 10,000 nits ≈ 49.3 |
| Compositing          | Linear, premultiplied alpha                                                     |
| Returned frames      | RGBA f16, linear Rec.2020 (scene as rendered, before any output encoding)       |
| SDR preview          | Rec.2020→Rec.709 matrix → tone map → gamut clip → sRGB OETF                     |
| HDR output (stretch) | ×203 nits → PQ (ST 2084) → Y′CbCr BT.2020 NCL → 10-bit                          |

**Why:** blending is only physically correct in linear light, because blending PQ- or
gamma-encoded values gives the wrong brightness and dark fringes on edges. Keeping one
working space and encoding only at output means the same frames can feed an SDR
preview, a PQ video or an HLG video without re-rendering.

---

## Scene and animation

### Transforms (`engine/math/mat3.ts`)

- 3×3 matrices using homogeneous coordinates, so translation composes with rotation, scale and skew by plain matrix multiplication.
- **Conventions:** column-major storage (matches WGSL), column vectors (`p′ = M·p`), so in `multiply(a, b)` the matrix `b` is applied first. Pixel space has y pointing down.
- Each constructor (`translate`, `rotate`, `scale`, `skew`) returns a new matrix; `compose(...)` combines them.
- Each shape is a unit quad centred on the origin with transform **`M = T · R · K · S`**, so rotation, skew and scale all happen about the shape's centre with no separate pivot maths.
- `pixelToClip(w, h)` converts pixels to WebGPU clip space (y flipped). It is applied by the renderer, not the scene.
- `toWgslMat3` pads each column to 16 bytes, which a WGSL `mat3x3<f32>` in a buffer requires (12 floats, not 9).

### Animation (`engine/scene/animate.ts`)

- Each animated property is a **track**: a sorted list of keyframes `{ t, value, ease? }`.
- `sample(track, t, lerp)` clamps outside the keyframe range, finds the segment containing `t`, applies the **destination keyframe's** easing, then interpolates. Two keyframes at the same time produce an instant jump.
- `sample` is generic over the value type: `lerpNum` for rotation and opacity, `lerpVec2` for position, scale and skew.
- Time is computed from the integer frame index (`t = frameIndex / fps`), so every frame is deterministic and floating-point error can't build up.

### Demo scene (`engine/scene/demoScene.ts`)

Colours are linear Rec.2020; brightness is `Y = 0.2627R + 0.6780G + 0.0593B`, × 203 nits.

|            | Colour                                            | ≈ Nits | Motion                                                         |
| ---------- | ------------------------------------------------- | ------ | -------------------------------------------------------------- |
| Background | `[0.10, 0.25, 0.80]` deep blue                    | 45     | static                                                         |
| A          | `[0, 3, 0]` pure Rec.2020 green (outside P3/sRGB) | 410    | moves left to right, spins twice, linear                       |
| B          | `[4, 0.6, 0]` red-orange                          | 300    | centred, scale pulse (incl. non-uniform), skew, eased          |
| C          | `[5, 1, 5]` magenta                               | 465    | loops round the frame, counter-rotates, squashes, mixed easing |

All shapes animate opacity and are brighter than SDR reference white. All three overlap near the centre around t ≈ 5 s while semi-transparent, to show linear-light blending.

### Testing

Vitest covers the matrix maths (each constructor, multiplication order, clip-space mapping, WGSL padding), easing, interpolation, `sample` edge cases (clamping, single keyframe, instant jumps, empty track), `sceneAt`, and the GPU data helpers that don't need a GPU (`packShapes`, `alignedBytesPerRow`, `unpadRows`). One test checks every one of the 300 demo frames stays on screen with valid opacity.

Matrices are `Float32Array` to match the GPU's f32 precision, so tests compare with a tolerance of 1e-6. (For example, `2/1280` isn't exactly representable in f32.)

### Debug preview

A Canvas2D view (`src/components/DebugPreview.vue`) plays the scene from the same
`sceneAt` output, with play/pause and frame scrubbing. Canvas2D's `setTransform` takes
the same six matrix values, so it checks motion and matrices without any GPU code.
Colours are a crude SDR estimate and Canvas2D blends in gamma space, so it is for
motion only, not colour accuracy.

![Debug preview](docs/debug-preview.gif)

---

## Rendering (`engine/gpu/`)

- **Render target:** one 1280×720 `rgba16float` texture, reused for every frame.
- **Background:** the render pass clears to the background colour (float clear values keep HDR values above 1.0).
- **Shapes:** one instanced draw, `draw(6, shapeCount)`. The vertex shader builds a unit quad from `vertex_index` and picks its shape with `instance_index` from a storage buffer:
  ```wgsl
  struct Shape { transform: mat3x3<f32>, color: vec4<f32> } // 64 bytes; mat3x3 columns padded to 16 bytes
  ```
  The CPU uploads `pixelToClip · M` per shape (`packShapes`, unit-tested).
- **Blending:** the fragment shader outputs premultiplied colour `(rgb·a, a)`; the blend state is `src + dst·(1 − src.a)` (premultiplied "over") in linear light. Nothing is clamped.
- **Readback:** texture → buffer copy with rows padded to 256 bytes (`alignedBytesPerRow`, `unpadRows`), then `mapAsync`; the buffer is always unmapped in `finally`.
- **Frame loop:** `renderAll(renderer, scene, shapes, sink, { signal, onProgress })` renders frames in order and passes each to a `FrameSink`. `collectingSink` keeps all frames (the assignment's "returned frames"); later sinks will preview or encode frames without storing them. Rendering can be cancelled with an `AbortSignal`.

### Frame format

Each frame is a `Float16Array` of 1280 × 720 × 4 values: RGBA, linear Rec.2020, 1.0 = 203 nits, rows top to bottom, no padding. Convert with `Float32Array.from(frame)` if 32-bit values are needed.

### Verification

Pixel values read back from the GPU match the blending maths. Frame 0:

| Pixel                   | Expected                 | Read back                                   |
| ----------------------- | ------------------------ | ------------------------------------------- |
| Background              | `[0.1, 0.25, 0.8, 1]`    | `[0.09998, 0.25, 0.7998, 1]` (f16 rounding) |
| A (opaque)              | `[0, 3, 0, 1]`           | `[0, 3, 0, 1]`                              |
| B (90% over background) | `[3.61, 0.565, 0.08, 1]` | `[3.609, 0.5649, 0.07996, 1]`               |
| C (opaque)              | `[5, 1, 5, 1]`           | `[5, 1, 5, 1]`                              |

At frame 150, the maximum value (4.297) matches the hand-computed red channel where C (~73%) overlaps B (60%) over the background.
All 300 frames: correct length, no NaN/Infinity values.

### Performance

300 frames in 7.5 s (≈ 40 fps) on Intel Arc (Meteor Lake), rendering one frame at a time with a full GPU→CPU readback per frame. Keeping all frames uses ≈ 2.2 GB (measured in Chrome's Task Manager). Cancelling mid-render stops cleanly, and a new render can start straight away.

---

## Decisions and reasons

| Decision                                                                   | Reason                                                                                                                                                                                                                                         |
| -------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **WebGPU** for rendering                                                   | Native float render targets (`rgba16float`) keep values above 1.0 with no 8-bit clamping. Compute shaders handle colour conversion. Works in workers via OffscreenCanvas. WebGL2 float targets and Canvas2D HDR support are both more limited. |
| **No WASM (so far)**                                                       | The GPU does the pixel work. WASM may be worth adding for an encoder or muxer if native WebCodecs support falls short.                                                                                                                         |
| **TypeScript**                                                             | WebGPU descriptors are verbose and easy to get subtly wrong. `@webgpu/types` catches mistakes at compile time. Typed colour values separate linear from encoded colours.                                                                       |
| **Vite**                                                                   | Fast ES-module development server, `?raw` WGSL imports, module workers, and COOP/COEP headers for cross-origin isolation (`SharedArrayBuffer`). Builds to a static site.                                                                       |
| **Vue (thin shell)**                                                       | Matches the team's stack. Vue only handles UI: controls, progress and the preview canvas.                                                                                                                                                      |
| **Engine separate from UI**                                                | `src/engine/` never imports Vue, so the renderer can be reused in a worker, tests or another UI.                                                                                                                                               |
| **Heavy data outside Vue reactivity**                                      | Frames, the GPU device and textures are held in plain variables or `shallowRef`. Deep proxies around 300 large `Float16Array`s would be very slow.                                                                                             |
| **Own small `mat3` module, not a library**                                 | Only a handful of 2D operations are needed. Writing them keeps the conventions explicit and documented, and avoids a dependency.                                                                                                               |
| **Constructors + `compose`** instead of gl-matrix-style in-place functions | Each function stays trivial and the order of operations is visible in one place. Allocation cost is negligible at 3 shapes × 300 frames (see optimisation plan).                                                                               |
| **`mat3` rather than `mat4`**                                              | Enough for 2D affine transforms. Trade-off: `mat3x3` needs column padding in WGSL buffers; `mat4` would avoid that and allow 3D later.                                                                                                         |
| **`Float32Array` matrices**                                                | Matches GPU precision, so tests check the numbers the shader will actually use.                                                                                                                                                                |
| **Keyframe tracks** instead of hard-coded formulas                         | Data-driven and reusable. Motion is tuned by editing data, and it's closer to how a template or editor would describe animation.                                                                                                               |
| **Scene matrices in pixel space**                                          | The scene stays independent of the renderer; the renderer applies `pixelToClip`. The same frame data can drive a Canvas2D debug view (`setTransform` takes the same six values) or another backend.                                            |
| **`sceneAt` takes shapes as a parameter**                                  | Content (`demoScene.ts`) is separate from logic, and tests can pass in simple shapes.                                                                                                                                                          |
| **`rgba16float` target**                                                   | Blendable without optional features (`rgba32float` blending needs `float32-blendable`), half the memory of f32, and precision well beyond 10-bit PQ output. Max 65,504 ≫ PQ peak (~49 in these units).                                         |
| **Frames as `Float16Array`**                                               | The texture's native data, with no conversion cost. Still a float array as the assignment requires.                                                                                                                                            |
| **Storage buffer + one instanced draw**                                    | One buffer and one draw call for all shapes; no per-shape bind groups or dynamic offsets. Draw order is still array order.                                                                                                                     |
| **Quad generated in the shader**                                           | No vertex buffer needed for a fixed unit quad.                                                                                                                                                                                                 |
| **`cullMode: 'none'`**                                                     | Negative scale or strong skew can flip triangle winding; shapes must never disappear.                                                                                                                                                          |
| **`FrameSink` abstraction**                                                | Separates producing frames from using them: collect, preview or encode with the same render loop. Async `onFrame` lets a slow consumer hold back the loop.                                                                                     |
| **Sequential rendering first**                                             | Simplest correct version; already faster than real time. Overlapping frames is in the optimisation plan.                                                                                                                                       |

---

## Architecture

```
src/
├── engine/                # framework-agnostic core (never imports Vue)
│   ├── types.ts           # Scene, ShapeState, FrameState, FrameSink
│   ├── math/              # mat3 affine transforms
│   ├── color/             # colour-space matrices, transfer functions
│   ├── scene/             # tracks, easing, sceneAt, demo scene
│   ├── gpu/
│   │   ├── device.ts      # adapter/device init, error + device-loss logging
│   │   ├── renderer.ts    # float target, shape pipeline, readback
│   │   ├── renderAll.ts   # frame loop, FrameSink, collectingSink
│   │   └── shaders/       # WGSL
│   └── encode/            # (stretch) PQ/YUV conversion + WebCodecs
├── debug/
│   └── canvas2d.ts        # Canvas2D debug drawer
├── components/
│   └── DebugPreview.vue   # motion-only debug player
├── composables/
│   └── useRenderer.ts     # engine ↔ Vue bridge (small reactive state only)
└── App.vue
docs/                      # README images
```

---

## Progress

- [x] Project skeleton (Vue + Vite + TypeScript, WebGPU types, cross-origin isolation)
- [x] Scene description and animation (`mat3`, keyframe tracks, easing, `sceneAt`, demo scene)
- [x] Unit tests for matrix and animation maths
- [x] Canvas2D debug preview
- [x] Float render loop and readback (all 300 frames, progress, cancel)
- [ ] SDR preview during rendering
- [ ] Unit tests for colour maths (PQ, colour-space matrices)
- [ ] (Stretch) HDR encoding with WebCodecs
- [ ] (Stretch) True HDR preview
- [ ] (Stretch) Text rendering

---

## Known browser issues

_To be expanded during implementation._

- HDR canvas output depends on Chrome version, OS and display, and the `rec2100-*` canvas colour spaces are experimental.
- Codec support (AV1 / VP9 Profile 2 / HEVC Main10) varies by platform. Check with `VideoEncoder.isConfigSupported`. On the test machine Chrome reports video encoding as software-only.
- WebCodecs can't attach HDR mastering metadata (MDCV/CLL). It would have to be injected at the mux step.
- Memory: 300 frames × 1280×720 × RGBA f32 ≈ 4.4 GB, or ≈ 2.2 GB as f16 (measured). Frames should be streamed to a consumer rather than all held in memory.
- WebGPU availability on Linux: `chrome://gpu` reported WebGPU as hardware accelerated, but `requestAdapter()` returned `null` until `#enable-unsafe-webgpu` was enabled. Code should handle a missing adapter with a clear message (as `initGpu` does).
- HDR display depends on the machine: on the test machine (8-bit SDR panel) webgpureport.org reports no HDR canvas and no `rgba16float` canvas support, so the on-screen preview can only be an SDR estimate. The rendered float frames are still full HDR.
- Mapped buffers: if code throws between `mapAsync` and `unmap`, the buffer stays mapped and every later frame fails with "already mapped". Readback always unmaps in a `finally` block.

---

## Optimisation plan

_To be expanded._ Ideas so far:

- **Overlap frames:** use 2–3 readback buffers, so frame N+1 renders while frame N is mapped and read.
- **Measure before optimising:** the adapter supports `timestamp-query`, which can show how long the GPU work takes compared with the readback wait.
- **Stream instead of collect:** a sink that previews or encodes and then discards each frame keeps memory flat instead of growing to ~2.2 GB.
- **Skip CPU readback when encoding:** GPU texture → compute (PQ, Y′CbCr) → `VideoFrame`, so full float frames never cross to the CPU.
- **Render in a worker:** keeps the main thread free for the UI during long renders.
- **Per-shape data:** for many shapes, move transforms into an instance vertex buffer (no WGSL buffer padding rules) or pack only the 6 varying matrix values.
- **Animation:** remember the last keyframe segment (frames are sampled in order) or binary-search long tracks; write matrices into reusable arrays instead of allocating per call.
