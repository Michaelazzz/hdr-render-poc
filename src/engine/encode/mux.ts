import {
  Output,
  WebMOutputFormat,
  BufferTarget,
  EncodedVideoPacketSource,
  EncodedPacket,
} from 'mediabunny'
import type { EncodedVideo } from './encodingSink'

/** Package encoded VP9 chunks into a WebM file. */
export async function muxWebm(video: EncodedVideo, fps: number): Promise<Blob> {
  const output = new Output({
    format: new WebMOutputFormat(),
    target: new BufferTarget(), // whole file in memory: fine for ~2 MB
  })

  const source = new EncodedVideoPacketSource('vp9')
  output.addVideoTrack(source, { frameRate: fps })
  await output.start() // after adding tracks, before adding packets

  for (let i = 0; i < video.chunks.length; i++) {
    // meta carries the decoderConfig (codec string + colour space) on the first chunk
    await source.add(EncodedPacket.fromEncodedChunk(video.chunks[i]!), video.metas[i])
  }

  await output.finalize()
  return new Blob([output.target.buffer!], { type: 'video/webm' })
}
