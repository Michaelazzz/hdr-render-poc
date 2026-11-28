# HDR Video Frame Rendering POC

A browser-only proof of concept that renders Rec.2100/Rec.2020 HDR video frames:
1280×720, 30 fps, 10 seconds (300 frames). An HDR background and three animated
100×100 shapes are rendered into floating-point frames, with a live SDR preview
shown during rendering.

> **Status:** 🚧 Project skeleton in place. Rendering not yet implemented. See [Progress](#progress).

---

## Running it

**Requirements**

- Node.js 20.19+ or 22.12+
- Chrome with WebGPU enabled (check `chrome://gpu`). No flags are needed yet; any that become necessary will be listed here.

```bash
npm install
npm run dev       # development server
npm run build     # static build in dist/
npm run test:unit # colour-maths unit tests (Vitest)
```

---

## Approach (planned)

1. **Scene and animation:** a pure function `sceneAt(t)` returns each shape's transform (translate, rotate, scale, skew as a 2D affine `mat3`), colour and opacity.
2. **Render:** WebGPU draws each frame into an offscreen `rgba16float` texture, compositing in linear light with premultiplied alpha.
3. **Readback:** the texture is copied to a mappable buffer and returned as a `Float32Array` per frame.
4. **Preview:** a second pass tone-maps the frame to SDR and draws it to the visible canvas.
5. **(Stretch)** The frames are converted to PQ, Y′CbCr BT.2020 and 10-bit 4:2:0, then encoded with WebCodecs `VideoEncoder` and muxed into an HDR video file.

---

## Colour pipeline

| Stage                | Representation                                                                  |
| -------------------- | ------------------------------------------------------------------------------- |
| Working space        | Linear light, **Rec.2020 primaries**                                            |
| Brightness anchor    | **1.0 = 203 nits** (BT.2408 HDR reference white); PQ peak of 10,000 nits ≈ 49.3 |
| Compositing          | Linear, premultiplied alpha                                                     |
| Returned frames      | RGBA float, linear Rec.2020 (scene as rendered, before any output encoding)     |
| SDR preview          | Rec.2020→Rec.709 matrix → tone map → gamut clip → sRGB OETF                     |
| HDR output (stretch) | ×203 nits → PQ (ST 2084) → Y′CbCr BT.2020 NCL → 10-bit                          |

**Why:** blending is only physically correct in linear light, because blending PQ- orgamma-encoded values gives the wrong brightness and dark fringes on edges. Keeping one working space and encoding only at output means the same frames can feed an SDR preview, a PQ video or an HLG video without re-rendering.

---

## Decisions and reasons

| Decision                              | Reason                                                                                                                                                                                                                                         |
| ------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **WebGPU** for rendering              | Native float render targets (`rgba16float`) keep values above 1.0 with no 8-bit clamping. Compute shaders handle colour conversion. Works in workers via OffscreenCanvas. WebGL2 float targets and Canvas2D HDR support are both more limited. |
| **No WASM (so far)**                  | The GPU does the pixel work. WASM may be worth adding for an encoder or muxer if native WebCodecs support falls short.                                                                                                                         |
| **TypeScript**                        | WebGPU descriptors are verbose and easy to get subtly wrong. `@webgpu/types` catches mistakes at compile time. Typed colour values separate linear from encoded colours.                                                                       |
| **Vite**                              | Fast ES-module development server, `?raw` WGSL imports, module workers, and COOP/COEP headers for cross-origin isolation (`SharedArrayBuffer`). Builds to a static site.                                                                       |
| **Vue (thin shell)**                  | Matches the team's stack. Vue only handles UI: controls, progress and the preview canvas.                                                                                                                                                      |
| **Engine separate from UI**           | `src/engine/` never imports Vue, so the renderer can be reused in a worker, tests or another UI.                                                                                                                                               |
| **Heavy data outside Vue reactivity** | Frames, the GPU device and textures are held in plain variables or `shallowRef`/`markRaw`. Deep proxies around large `Float32Array`s would be very slow.                                                                                       |

---

## Architecture

```
src/
├── engine/            # framework-agnostic core
│   ├── types.ts       # Scene, ShapeState, FrameSink
│   ├── math/          # mat3 affine transforms
│   ├── color/         # colour-space matrices, transfer functions
│   ├── scene/         # demo scene + sceneAt(t)
│   ├── gpu/           # device, renderer, preview, WGSL shaders
│   └── encode/        # (stretch) PQ/YUV conversion + WebCodecs
├── composables/
│   └── useRenderer.ts # engine ↔ Vue bridge
└── App.vue
```

---

## Progress

- [x] Project skeleton (Vue + Vite + TypeScript, WebGPU types, cross-origin isolation)
- [ ] Scene description and animation (`mat3`, keyframes)
- [ ] Float render loop and readback
- [ ] SDR preview during rendering
- [ ] Unit tests for colour maths
- [ ] (Stretch) HDR encoding with WebCodecs
- [ ] (Stretch) True HDR preview
- [ ] (Stretch) Text rendering

---

## Known browser issues

_To be expanded during implementation._ Initial list:

- HDR canvas output depends on Chrome version, OS and display, and the `rec2100-*` canvas colour spaces are experimental.
- Codec support (AV1 / VP9 Profile 2 / HEVC Main10) varies by platform. Check with `VideoEncoder.isConfigSupported`.
- WebCodecs can't attach HDR mastering metadata (MDCV/CLL). It would have to be injected at the mux step.
- Memory: 300 frames × 1280×720 × RGBA f32 ≈ 4.4 GB, or ≈ 2.2 GB as f16. Frames therefore need to be streamed to a consumer, not all held in memory.

## Optimisation plan

_To be expanded._ Ideas so far: render in a worker, double-buffer readbacks, skip CPU
readback when encoding (GPU texture → compute → `VideoFrame`), instanced draws, f16
frames.
