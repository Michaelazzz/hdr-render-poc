# HDR Video Frame Rendering POC

A browser-only proof of concept that renders Rec.2100/Rec.2020 HDR video frames:
1280×720, 30 fps, 10 seconds (300 frames). An HDR background and three animated
100×100 shapes are rendered into floating-point frames, with a live SDR preview
shown during rendering.

> **Status:** ✅ All core requirements done (scene, animation, WebGPU float rendering of all 300 frames, live SDR preview), plus a true HDR10 video export: VP9 Profile 2, 10-bit, BT.2020/PQ, in WebM. See [Progress](#progress).

## Summary

**What it does**

- Renders 300 frames (1280×720, 30 fps, 10 s) with **WebGPU** into `rgba16float` textures: an HDR background and three 100×100 shapes in Rec.2020 colours, animated with translate, rotate, scale, skew and opacity from keyframe tracks.
- Composites in **linear light** (linear Rec.2020, 1.0 = 203 nits) with premultiplied alpha. Nothing is clamped, so values above SDR white are kept.
- Returns every frame as a **`Float16Array`** (RGBA, linear Rec.2020).
- Shows each frame **while rendering** as an SDR estimate (tone mapping and gamut mapping in a GPU pass).
- Draws an **HDR text title** as a textured quad, using the same transforms, keyframes and blending as the shapes.
- Optionally exports a **true HDR10 video** (stretch goal): PQ, BT.2020, 10-bit 4:2:0, VP9 Profile 2, WebM.

**Key results**

- **Verified, not just rendered:** read-back pixels match the blending maths by hand; the GPU preview and the GPU YUV conversion both match tested TypeScript reference code **exactly** (maximum difference 0), and deliberately breaking the preview shader makes its check fail.
- **Valid HDR10 file:** `ffprobe` reports VP9 Profile 2, `yuv420p10le`, BT.2020 primaries and matrix, **PQ transfer (`smpte2084`)**, limited range, 300 frames, 10.000 s.
- **Streaming matters:** keeping all float frames uses ~2.2 GB; streaming them straight into the encoder uses **~55 MB**, with the same render loop.
- **Speed:** 44 fps rendering only; 25.5 fps with software VP9 encoding (the encoder is the bottleneck on the test machine).

**Where to look**

- Decisions and the reasons for them: [Decisions and reasons](#decisions-and-reasons).
- Browser and platform problems found along the way: [Known browser issues](#known-browser-issues).
- What I'd do next: [Optimisation plan](#optimisation-plan) and [HDR preview](#hdr-preview-designed-not-built).
- Core code: `src/engine/` (framework-agnostic). Vue (`App.vue`, `useRenderer.ts`) is only the UI shell.

**Time spent:** about 12 hours over 3 days.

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

**Using it:** choose **Keep float frames** (all 300 frames kept in memory, ~2.2 GB) and/or
**Encode HDR video**, then click **Render**. The WebGPU canvas shows each frame as it renders.
After an encode, **Download HDR video** saves `hdr-render.webm`. **Verify preview** and
**Verify YUV** compare the GPU output with the TypeScript reference maths.

To inspect the video: `ffprobe` (from `ffmpeg`) and an HDR-aware player such as `mpv`
(`sudo apt install ffmpeg mpv` on Ubuntu). See [Checking the file](#checking-the-file).

---

## Approach

1. **Scene and animation** ✅: a pure function `sceneAt(scene, shapes, frameIndex)` returns the background plus each shape's transform (translate, rotate, skew, scale as a 2D affine `mat3`), colour and opacity. See [Scene and animation](#scene-and-animation).
2. **Render** ✅: WebGPU draws each frame into an offscreen `rgba16float` texture, compositing in linear light with premultiplied alpha. See [Rendering](#rendering-enginegpu).
3. **Readback** ✅: the texture is copied to a mappable buffer and returned as a `Float16Array` per frame.
4. **Preview** ✅: a second GPU pass tone-maps each frame to SDR and draws it to the visible canvas while rendering. See [SDR preview](#sdr-preview-enginegpupreviewts-shaderspreviewwgsl).
5. **HDR video (stretch)** ✅: a compute shader converts each frame to PQ, Y′CbCr BT.2020 and 10-bit 4:2:0; WebCodecs `VideoEncoder` encodes it as VP9 Profile 2; Mediabunny packages it as WebM. See [HDR video encoding](#hdr-video-encoding-engineencode).

---

## Colour pipeline

| Stage                | Representation                                                                  |
| -------------------- | ------------------------------------------------------------------------------- |
| Working space        | Linear light, **Rec.2020 primaries**                                            |
| Brightness anchor    | **1.0 = 203 nits** (BT.2408 HDR reference white); PQ peak of 10,000 nits ≈ 49.3 |
| Compositing          | Linear, premultiplied alpha                                                     |
| Returned frames      | RGBA f16, linear Rec.2020 (scene as rendered, before any output encoding)       |
| SDR preview          | Rec.2020→Rec.709 matrix → tone map → gamut map → sRGB OETF                      |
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

|            | Colour                                            | ≈ Nits | Motion                                                                               |
| ---------- | ------------------------------------------------- | ------ | ------------------------------------------------------------------------------------ |
| Background | `[0.10, 0.25, 0.80]` deep blue                    | 45     | static                                                                               |
| A          | `[0, 3, 0]` pure Rec.2020 green (outside P3/sRGB) | 410    | moves left to right, spins twice, linear                                             |
| B          | `[4, 0.6, 0]` red-orange                          | 300    | centred, scale pulse (incl. non-uniform), skew, eased                                |
| C          | `[5, 1, 5]` magenta                               | 465    | loops round the frame, counter-rotates, squashes, mixed easing                       |
| Title text | `[2, 2, 2]` white                                 | 406    | "HDR · Rec.2020" at bottom centre; grows slightly and fades in, fades out at the end |

All shapes animate opacity and are brighter than SDR reference white. All three overlap near the centre around t ≈ 5 s while semi-transparent, to show linear-light blending.

### Testing

Vitest covers the matrix maths (each constructor, multiplication order, clip-space mapping, WGSL padding), easing, interpolation, `sample` edge cases (clamping, single keyframe, instant jumps, empty track), `sceneAt` (including sized quads for text), and the GPU data helpers that don't need a GPU (`packShapes`, `alignedBytesPerRow`, `unpadRows`). One test checks every one of the 300 demo frames stays on screen with valid opacity.

Matrices are `Float32Array` to match the GPU's f32 precision, so tests compare with a tolerance of 1e-6. (For example, `2/1280` isn't exactly representable in f32.)

### Debug preview

A Canvas2D view (`src/components/DebugPreview.vue`) plays the scene from the same
`sceneAt` output, with play/pause and frame scrubbing. Canvas2D's `setTransform` takes
the same six matrix values, so it checks motion and matrices without any GPU code.
Colours are a crude SDR estimate and Canvas2D blends in gamma space, so it is for
motion only, not colour accuracy. It draws the shapes only, not the text.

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

## Text (`engine/text/rasteriseText.ts`, `shaders/text.wgsl`)

Text is drawn as a **textured quad that behaves like a shape**:

- **Rasterised once** with Canvas2D on an `OffscreenCanvas`, white on transparent, sized to the text's measured ink bounds plus padding. Only the alpha channel is used: it is the glyph coverage (0 outside the letters, 1 inside, anti-aliased in between).
- **Uploaded** with `copyExternalImageToTexture` to an `rgba8unorm` texture, sampled with linear filtering so it stays smooth when scaled or rotated.
- **Animated like a shape:** the same `ShapeAnim` tracks and `T · R · K · S` transform; the only difference is an optional `size` (the text image's size instead of 100×100). `sceneAt` returns texts separately and they are drawn after the shapes, so they sit on top.
- **Shaded in HDR:** the fragment shader outputs premultiplied `colour × opacity × coverage`, with the same blend state as the shapes, so the text is composited in linear light and can be any Rec.2020 colour at any brightness. The demo title is white at 2.0 (≈ 406 nits), deliberately above SDR white to show HDR range.
- **Drawn in the same render pass**, after the shapes, with a second pipeline. The SDR preview, the YUV conversion and the encoder read the finished render target, so they needed **no changes** to include text.
- The text is rasterised in the browser (`useRenderer`), not when `demoScene.ts` is imported, so the scene module stays usable in unit tests, where `OffscreenCanvas` isn't available.

**Limitations and next steps**

- **No mipmaps:** text scaled well below its rasterised size will shimmer. Generate mipmaps, or rasterise at the size it's displayed.
- **Canvas2D rasterisation** suits static titles. For text that animates in scale or must stay sharp at any size, SDF/MSDF fonts are the standard approach.
- **Anti-aliasing in linear light:** coverage is blended in linear light, which renders thin strokes slightly differently (often lighter) than gamma-space blending.
- **HDR text brightness:** in practice text is usually kept near reference white (~203 nits) for readability and comfort, rather than at highlight brightness.
- One text image per renderer; several different texts would need one texture each, or a glyph atlas.

---

## SDR preview (`engine/gpu/preview.ts`, `shaders/preview.wgsl`)

Each frame is shown on a WebGPU canvas while rendering, as an SDR estimate. A second render
pass, in the same submission as the frame, reads the float target with `textureLoad` and
draws a full-screen triangle onto the canvas. No preview pixels go through the CPU.

Per pixel:

1. **Primaries:** linear Rec.2020 → linear Rec.709/sRGB (3×3 matrix). Out-of-gamut colours (e.g. shape A's green) get negative channels.
2. **Tone map:** extended Reinhard on luminance, `L·(1 + L/Lw²)/(1 + L)`, with all channels scaled equally to keep hue. Default `Lw = 4.0` (≈ 800 nits → SDR white); adjustable at runtime.
3. **Gamut map:** desaturate towards the pixel's own luminance just enough to bring all channels into [0, 1], keeping brightness and hue rather than clipping each channel.
4. **Encode:** sRGB transfer function (the canvas format is `rgba8unorm`, which doesn't encode automatically).

The same maths exists in TypeScript (`engine/colour/`), covered by unit tests (white point,
luminance preservation, out-of-gamut handling, tone curve end points, sRGB reference values,
and all scene colours mapping into [0, 1]). A verification step
(`src/debug/verifyPreview.ts`, the "Verify preview" button) renders the preview into an
offscreen texture and compares **every pixel** with the TypeScript version: frames 0 and 150
match exactly (maximum difference 0 across all ~2.8 million channels). Halving the shader's
white point makes the check fail (max difference 177, every pixel flagged), so the comparison
is meaningful.

Compared with the Canvas2D debug view, the preview is brighter (tone mapping instead of a
flat ÷4 exposure) and overlaps look cleaner, because the frames are composited in linear light
while Canvas2D blends gamma-encoded values.

**Possible improvements:** extended Reinhard darkens SDR white (1.0 → ≈ 0.53 linear). A
BT.2390-style curve would keep values up to SDR white almost unchanged and compress only
the highlights.

---

## HDR preview (designed, not built)

The assignment's "output frames are shown accurately (as HDR)" nice-to-have is **designed but
not implemented**: the test machine has an 8-bit SDR display, and webgpureport.org reports no
HDR canvas and no `rgba16float` canvas support, so any HDR preview code couldn't be seen or
tested. This is the plan.

**1. Detect support, keep the SDR preview as the fallback.**
Use `matchMedia('(dynamic-range: high)')` to check the display, and check the canvas accepts
the HDR configuration below. If either fails, use the existing SDR preview unchanged.

**2. Configure the canvas for extended range.**

```ts
context.configure({
  device,
  format: 'rgba16float', // float output, values above 1.0 allowed
  colorSpace: 'display-p3', // widest predefined canvas colour space
  toneMapping: { mode: 'extended' }, // let values above 1.0 use the display's HDR headroom
  alphaMode: 'opaque',
})
```

With extended tone mapping, 1.0 in the canvas is shown at the display's SDR white and larger
values are brighter, up to what the display can show. The scene's units are already relative
to reference white (1.0 = 203 nits), so they map onto this directly, with no exposure scaling
needed.

**3. A second preview shader.** Instead of tone mapping to [0, 1]:

- convert linear Rec.2020 → linear Display P3 (3×3 matrix);
- apply the sRGB/Display-P3 transfer curve **sign-preserving** (extended-range values can be above 1, and colours outside P3 become negative rather than clipped);
- apply a gentle roll-off near an assumed peak (e.g. 4.0 ≈ 800 nits). There's no standard API to read a display's exact HDR headroom, so without one, highlights brighter than the display can show are simply clipped by the compositor.

**4. Other routes.**

- Chrome has experimental `rec2100-pq` / `rec2100-hlg` canvas colour spaces (behind flags), which would take PQ signal directly. Not standard yet.
- The simplest accurate HDR view needs no new code: play the exported WebM in a `<video>` element, which an HDR display and browser show as HDR natively. That only works after encoding, not live during rendering.

---

## HDR video encoding (`engine/encode/`)

### Pipeline

```
float target (linear Rec.2020, f16)
  → × 203 nits, PQ encode (SMPTE ST 2084)
  → Y′CbCr, BT.2020 non-constant luminance, limited range
  → 10-bit 4:2:0 planes (I420P10)                        [compute shader, toYuv.wgsl]
  → VideoFrame { primaries: bt2020, transfer: pq, matrix: bt2020-ncl, fullRange: false }
  → VideoEncoder, VP9 Profile 2 (vp09.02.31.10.01.09.16.09.00)   [encodingSink.ts]
  → Mediabunny → WebM                                     [mux.ts]
```

### Choosing a codec

`src/debug/probeCodecs.ts` checks each 10-bit HDR codec with `VideoEncoder.isConfigSupported`
**and** by encoding one real 10-bit BT.2020/PQ frame, since "supported" alone isn't proof.
Results on the test machine (Chrome reports video encoding as software-only):

| Codec           | Supported | Hardware | 10-bit frame encoded |
| --------------- | --------- | -------- | -------------------- |
| VP9 Profile 2   | ✅        | ❌       | ✅                   |
| AV1 Main 10-bit | ❌        | ❌       | —                    |
| HEVC Main 10    | ❌        | ❌       | —                    |
| H.264 High 10   | ❌        | ❌       | —                    |

So the codec choice was made by the platform: VP9 Profile 2, in WebM (VP9's native
container). No WASM encoder was needed.

### Conversion to 10-bit Y′CbCr (`shaders/toYuv.wgsl`, `gpu/yuvConverter.ts`)

- PQ: `E′ = ((c1 + c2·Y^m1) / (1 + c3·Y^m1))^m2`, with `Y = nits / 10000`.
- Y′CbCr from the PQ-encoded R′G′B′: `Y′ = 0.2627R′ + 0.6780G′ + 0.0593B′`, `Cb = (B′ − Y′)/1.8814`, `Cr = (R′ − Y′)/1.4746`.
- 10-bit limited range: `Y = 64 + 876·Y′` (64–940), `Cb/Cr = 512 + 896·C` (64–960).
- 4:2:0: each Cb/Cr sample is the average of a 2×2 pixel block.
- Each GPU thread handles a 4×2 pixel block, so it writes whole 32-bit words (two 10-bit values each, little-endian) and no two threads write the same word.
- Output: three planes, 1,382,400 values, 2.76 MB per frame (vs 7.4 MB for the f16 frame).

**Verification:** a TypeScript reference (`encode/yuv.ts`) is unit-tested against standard
values (PQ: 100 nits ≈ 0.508, 203 nits ≈ 0.581 (BT.2408 reference white), 1,000 nits ≈ 0.752;
10-bit code values for black, peak and neutral chroma). The GPU output matches it **exactly**
for frames 0 and 150 (all 1,382,400 values, maximum difference 0).

Note: ST 2084's encoding curve gives ≈ 7.3 × 10⁻⁷ at 0 nits, not exactly 0. It still quantises
to 10-bit black (64), and the decoding curve maps it back to 0.

**Known limitation (chroma siting):** the codec string uses chroma code `01` (chroma sited with
the top-left luma sample), but the shader averages each 2×2 block, which corresponds to a
centred sample. The difference is half a pixel of colour position, invisible with these flat
shapes, but strictly the signalling and the maths don't agree. Fix: either change the code to
`00`, or take the top-left sample (or a matching filter) instead of the plain average.

### Encoding (`encode/encodingSink.ts`)

The encoder is a `FrameSink`. `renderAll` waits for each sink before rendering the next frame,
so the render target still holds frame _i_ while the sink converts it to YUV on the GPU, wraps
it in a `VideoFrame` and passes it to `VideoEncoder`. Sinks can be combined with `teeSink`
(keep float frames, encode, or both).

- Timestamps in microseconds from the frame index (no drift); a keyframe every 60 frames (2 s).
- **Backpressure:** the sink waits while `encodeQueueSize > 4`, which slows the render loop to the encoder's pace instead of queuing frames in memory.
- Encoder errors arrive by callback; the sink stores them and throws on the next frame, so they reach the UI's error handling. Cancelling closes the encoder.

### Packaging (`encode/mux.ts`)

Mediabunny writes the WebM file from the encoded chunks (`EncodedPacket.fromEncodedChunk`
plus each chunk's metadata, which carries the `decoderConfig` and colour space). The file is
built in memory after encoding; the whole video is only ~1.6 MB.

The PQ transfer function isn't stored in the VP9 bitstream itself (it records BT.2020 and the
range, not the transfer), so it must be in the container's colour fields. That's why checking
`color_transfer` below matters.

### Checking the file

```bash
ffprobe -v error -select_streams v:0 -count_frames \
  -show_entries stream=codec_name,profile,pix_fmt,width,height,r_frame_rate,color_range,color_space,color_transfer,color_primaries,nb_read_frames \
  -show_entries format=duration -of default=noprint_wrappers=1 hdr-render.webm
```

Result:

```
codec_name=vp9
profile=Profile 2
width=1280
height=720
pix_fmt=yuv420p10le        10-bit 4:2:0
color_range=tv             limited range
color_space=bt2020nc       BT.2020 non-constant luminance
color_transfer=smpte2084   PQ
color_primaries=bt2020
r_frame_rate=30/1
nb_read_frames=300
duration=10.000000
```

No HDR mastering metadata (mastering display colour volume, MaxCLL/MaxFALL) is present:
WebCodecs has no way to supply it (see known issues). Players fall back to defaults.

**Playback:** the file plays back correctly (tone-mapped to SDR on the test display), with the expected motion, colours and text.

### Performance and memory

| Mode                           | Time   | fps  | Peak memory |
| ------------------------------ | ------ | ---- | ----------- |
| Float frames only              | 6.8 s  | 44.1 | ~2.2 GB     |
| **HDR video only (streaming)** | 11.7 s | 25.5 | **~55 MB**  |
| Both                           | 11.7 s | 25.7 | ~2.2 GB     |

- **Streaming frames into the encoder uses ~40× less memory** than keeping them: same render loop, different sink.
- With encoding on, the software VP9 encoder (plus the extra YUV readback) is the bottleneck, at ~25.5 fps, just below real time. Keeping the float frames as well costs almost nothing extra.
- Output: 300 frames, 5 keyframes, 1.63 MB at an 8 Mbit/s target. The flat shapes compress well, so the encoder used only ~1.3 Mbit/s.

---

## Decisions and reasons

| Decision                                                                   | Reason                                                                                                                                                                                                                                         |
| -------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **WebGPU** for rendering                                                   | Native float render targets (`rgba16float`) keep values above 1.0 with no 8-bit clamping. Compute shaders handle colour conversion. Works in workers via OffscreenCanvas. WebGL2 float targets and Canvas2D HDR support are both more limited. |
| **No WASM**                                                                | The GPU does the pixel work, and the native WebCodecs VP9 Profile 2 encoder works (probed, not assumed). A WASM encoder would only be needed on platforms with no native 10-bit encoder.                                                       |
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
| **Preview as a GPU pass in the same submission**                           | No extra CPU work or readback for display; the preview costs one full-screen draw per frame.                                                                                                                                                   |
| **Extended Reinhard on luminance**                                         | Simple, standard and monotonic, with a tunable white point; luminance-based so hues don't shift.                                                                                                                                               |
| **Gamut mapping by desaturation**                                          | Keeps each pixel's luminance and hue; per-channel clipping would shift hue and lose brightness.                                                                                                                                                |
| **Colour maths mirrored in TypeScript**                                    | Shaders can't be unit-tested in Vitest; the TypeScript version is tested and the GPU output is checked against it pixel by pixel.                                                                                                              |
| **VP9 Profile 2**                                                          | The only 10-bit codec this Chrome can encode on the test machine (AV1, HEVC and H.264 10-bit all unsupported). 10-bit is required: 8-bit PQ bands visibly.                                                                                     |
| **WebM container**                                                         | VP9's native container; its colour fields carry BT.2020 / PQ / limited range, and Chrome, mpv and `ffprobe` read them. MP4 would be a one-line change in Mediabunny.                                                                           |
| **Own YUV conversion in a compute shader**                                 | Full control over the transfer function, matrix, range and subsampling instead of relying on the browser's RGB→YUV handling; also the step that allows skipping the float readback when only encoding.                                         |
| **Encoder as a `FrameSink`**                                               | No change to the render loop; streaming into the encoder keeps memory flat (~55 MB vs ~2.2 GB).                                                                                                                                                |
| **Backpressure on `encodeQueueSize`**                                      | The software encoder is slower than the renderer; waiting keeps queued frames (and memory) bounded.                                                                                                                                            |
| **Mediabunny, muxing after encoding**                                      | Maintained successor of mp4-muxer/webm-muxer; accepts WebCodecs chunks directly. The encoded video is ~1.6 MB, so building the file in memory at the end is simplest.                                                                          |
| **Text as a textured quad sharing the shape model**                        | Reuses the transform, keyframe, packing and blending code; one extra pipeline and shader. Shows the pipeline extends: preview, YUV conversion and encoding needed no changes.                                                                  |
| **Canvas2D text rasterisation**                                            | Uses the browser's font engine with no font files or dependencies; sufficient for a static title. SDF/MSDF is the next step for scalable text.                                                                                                 |
| **Rasterise in the browser, not at import time**                           | Keeps scene modules free of browser-only APIs, so they can be imported in unit tests.                                                                                                                                                          |

---

## Architecture

```
src/
├── engine/                # framework-agnostic core (never imports Vue)
│   ├── types.ts           # Scene, ShapeState, FrameState, FrameSink
│   ├── math/              # mat3 affine transforms
│   ├── colour/            # colour spaces, tone/gamut mapping, transfer functions, sdrPreview
│   ├── scene/             # tracks, easing, sceneAt, demo scene and title
│   ├── text/              # rasteriseText: Canvas2D → glyph coverage image
│   ├── gpu/
│   │   ├── device.ts      # adapter/device init, error + device-loss logging
│   │   ├── renderer.ts    # float target, shape + text pipelines, readback
│   │   ├── renderAll.ts   # frame loop, FrameSink, collectingSink
│   │   ├── preview.ts     # SDR preview pass onto the canvas
│   │   ├── yuvConverter.ts # linear float → I420P10 compute pass + readback
│   │   └── shaders/       # WGSL: shapes.wgsl, text.wgsl, preview.wgsl, toYuv.wgsl
│   └── encode/
│       ├── yuv.ts         # TypeScript reference: Y′CbCr, quantisation, toI420P10
│       ├── encodingSink.ts # VideoFrame + VideoEncoder as a FrameSink
│       └── mux.ts         # Mediabunny → WebM
├── debug/
│   ├── canvas2d.ts        # Canvas2D debug drawer
│   ├── verifyPreview.ts   # GPU preview vs TypeScript, every pixel
│   ├── verifyYuv.ts       # GPU YUV vs TypeScript, every value
│   └── probeCodecs.ts     # which 10-bit HDR encoders work in this browser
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
- [x] SDR preview during rendering (verified pixel-for-pixel against the TypeScript maths)
- [x] Unit tests for colour maths (colour spaces, tone and gamut mapping, sRGB, PQ, Y′CbCr)
- [x] (Stretch) HDR encoding with WebCodecs: VP9 Profile 2, 10-bit, BT.2020/PQ, WebM, checked with `ffprobe`
- [ ] (Stretch) True HDR preview: designed, not built (no HDR display to test on). See [HDR preview](#hdr-preview-designed-not-built).
- [x] (Stretch) Text rendering: HDR title as a textured quad, animated and blended like the shapes

---

## Known browser issues

_To be expanded during implementation._

- HDR canvas output depends on Chrome version, OS and display, and the `rec2100-*` canvas colour spaces are experimental.
- Codec support varies by platform. On the test machine Chrome encodes in software only, and VP9 Profile 2 is the only 10-bit option (AV1, HEVC and H.264 10-bit unsupported). `isConfigSupported` isn't enough on its own: probe by encoding a real 10-bit frame.
- Software encoding is slower than rendering: ~25.5 fps with encoding vs ~44 fps without, i.e. just below real time. Hardware encoders would remove this bottleneck where available.
- WebCodecs can't attach HDR mastering metadata (mastering display colour volume, MaxCLL/MaxFALL); confirmed absent from the output with `ffprobe`. It would have to be injected at the mux step.
- Colour-space reporting isn't consistent across browsers: Firefox currently has an open bug where `decoderConfig.colorSpace` is always reported as BT.709 regardless of the input frames, so the colour fields in the output file should be checked, not assumed.
- Memory: 300 frames × 1280×720 × RGBA f16 ≈ 2.2 GB (measured) when all frames are kept. Streaming frames into the encoder instead keeps the tab at ~55 MB (measured).
- WebGPU availability on Linux: `chrome://gpu` reported WebGPU as hardware accelerated, but `requestAdapter()` returned `null` until `#enable-unsafe-webgpu` was enabled. Code should handle a missing adapter with a clear message (as `initGpu` does).
- HDR display depends on the machine: on the test machine (8-bit SDR panel) webgpureport.org reports no HDR canvas and no `rgba16float` canvas support, so the on-screen preview can only be an SDR estimate. The rendered float frames are still full HDR.
- Canvas formats differ by platform: `getPreferredCanvasFormat()` returns `rgba8unorm` on the test machine but `bgra8unorm` on others, so code that reads canvas-format pixels back (like `verifyPreview`) must handle both channel orders.
- Mapped buffers: if code throws between `mapAsync` and `unmap`, the buffer stays mapped and every later frame fails with "already mapped". Readback always unmaps in a `finally` block.

---

## Optimisation plan

_To be expanded._ Ideas so far:

- **Overlap frames:** use 2–3 readback buffers, so frame N+1 renders while frame N is mapped and read.
- **Measure before optimising:** the adapter supports `timestamp-query`, which can show how long the GPU work takes compared with the readback wait.
- **One submission per frame when encoding:** record the shapes pass, preview pass and YUV compute pass together, instead of a separate submission and wait for the YUV conversion.
- **Skip the float readback when only encoding:** the encoding sink works from the GPU texture, so the 7.4 MB f16 readback per frame is wasted in "video only" mode. Reading back only the 2.76 MB YUV planes would cut transfer by ~60%.
- **Overlap rendering and encoding:** with 2–3 YUV buffers, frame N+1 can render while frame N is encoded, so the encoder never waits on the GPU.
- **Stream the file:** Mediabunny supports streaming targets, so long videos could be written while encoding instead of built in memory at the end.
- **Render in a worker:** keeps the main thread free for the UI during long renders.
- **Per-shape data:** for many shapes, move transforms into an instance vertex buffer (no WGSL buffer padding rules) or pack only the 6 varying matrix values.
- **Animation:** remember the last keyframe segment (frames are sampled in order) or binary-search long tracks; write matrices into reusable arrays instead of allocating per call.
