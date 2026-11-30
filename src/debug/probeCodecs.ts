const WIDTH = 1280
const HEIGHT = 720

const CANDIDATES = [
  { label: 'VP9 Profile 2 (10-bit)', codec: 'vp09.02.31.10.01.09.16.09.00' },
  { label: 'AV1 Main (10-bit)', codec: 'av01.0.05M.10.0.110.09.16.09.0' },
  { label: 'HEVC Main 10', codec: 'hvc1.2.4.L93.B0' },
  { label: 'H.264 High 10', codec: 'avc1.6e001f' },
]

const HDR_COLOR_SPACE: VideoColorSpaceInit = {
  primaries: 'bt2020' as VideoColorPrimaries,
  transfer: 'pq' as VideoTransferCharacteristics,
  matrix: 'bt2020-ncl' as VideoMatrixCoefficients,
  fullRange: false,
}

/** A flat mid-grey 10-bit 4:2:0 test frame (limited range: Y 64–940, Cb/Cr centred on 512). */
function makeTestFrame(): VideoFrame {
  const ySize = WIDTH * HEIGHT
  const cSize = (WIDTH / 2) * (HEIGHT / 2)
  const data = new Uint16Array(ySize + 2 * cSize)
  data.fill(502, 0, ySize) // Y: middle of 64–940
  data.fill(512, ySize) // Cb and Cr: neutral
  return new VideoFrame(data, {
    format: 'I420P10' as VideoPixelFormat, // TypeScript's DOM types may not list the 10-bit formats yet
    codedWidth: WIDTH,
    codedHeight: HEIGHT,
    timestamp: 0,
    colorSpace: HDR_COLOR_SPACE,
  })
}

/** Encode one real 10-bit frame; isConfigSupported alone isn't proof. */
async function trialEncode(config: VideoEncoderConfig) {
  let bytes = 0
  let decoderConfig: VideoDecoderConfig | undefined
  let error: unknown

  const encoder = new VideoEncoder({
    output: (chunk, meta) => {
      bytes += chunk.byteLength
      if (meta?.decoderConfig) decoderConfig = meta.decoderConfig
    },
    error: (e) => (error = e),
  })

  const frame = makeTestFrame()
  try {
    encoder.configure(config)
    encoder.encode(frame, { keyFrame: true })
    await encoder.flush()
  } catch (e) {
    error = e
  } finally {
    frame.close()
    if (encoder.state !== 'closed') encoder.close()
  }
  return { ok: !error && bytes > 0, bytes, decoderConfig, error }
}

export async function probeCodecs() {
  if (!('VideoEncoder' in globalThis)) {
    console.error('WebCodecs VideoEncoder is not available')
    return
  }

  const rows = []
  for (const c of CANDIDATES) {
    const config: VideoEncoderConfig = {
      codec: c.codec,
      width: WIDTH,
      height: HEIGHT,
      bitrate: 8_000_000,
      framerate: 30,
    }

    const anyHw = await VideoEncoder.isConfigSupported(config)
    const hwOnly = await VideoEncoder.isConfigSupported({
      ...config,
      hardwareAcceleration: 'prefer-hardware',
    })
    const trial = anyHw.supported ? await trialEncode(config) : null

    rows.push({
      codec: c.label,
      supported: anyHw.supported,
      hardware: hwOnly.supported,
      '10-bit frame encoded': trial ? trial.ok : '—',
      'bytes (1 frame)': trial?.bytes ?? '—',
    })
    if (trial?.decoderConfig) console.log(`${c.label} decoderConfig:`, trial.decoderConfig)
    if (trial?.error) console.warn(`${c.label} trial error:`, trial.error)
  }
  console.table(rows)
}
