@group(0) @binding(0) var src: texture_2d<f32>;              // rgba16float, linear Rec.2020
@group(0) @binding(1) var<storage, read_write> outBuf: array<u32>; // I420P10, two u16 per u32

const REFERENCE_WHITE_NITS = 203.0;

fn pqEncode(nits: vec3<f32>) -> vec3<f32> {
  let m1 = 0.1593017578125;
  let m2 = 78.84375;
  let c1 = 0.8359375;
  let c2 = 18.8515625;
  let c3 = 18.6875;
  let y = clamp(nits / 10000.0, vec3<f32>(0.0), vec3<f32>(1.0));
  let p = pow(y, vec3<f32>(m1));
  return pow((c1 + c2 * p) / (1.0 + c3 * p), vec3<f32>(m2));
}

// PQ-encoded R′G′B′ → (Y′, Cb, Cr), BT.2020 non-constant luminance
fn toYcbcr(e: vec3<f32>) -> vec3<f32> {
  let y = dot(e, vec3<f32>(0.2627, 0.6780, 0.0593));
  return vec3<f32>(y, (e.b - y) / 1.8814, (e.r - y) / 1.4746);
}

fn quantY(y: f32) -> u32 { return u32(clamp(round(64.0 + 876.0 * y), 0.0, 1023.0)); }
fn quantC(c: f32) -> u32 { return u32(clamp(round(512.0 + 896.0 * c), 0.0, 1023.0)); }

@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id: vec3<u32>) {
  let dims = textureDimensions(src);
  let W = dims.x;
  let H = dims.y;
  let x0 = id.x * 4u;
  let y0 = id.y * 2u;
  if (x0 >= W || y0 >= H) { return; }

  var ys: array<u32, 8>;  // 2 rows × 4 pixels
  var cb: array<f32, 2>;  // two chroma samples (left and right 2×2 blocks)
  var cr: array<f32, 2>;

  for (var dy = 0u; dy < 2u; dy++) {
    for (var dx = 0u; dx < 4u; dx++) {
      let lin = max(textureLoad(src, vec2<i32>(i32(x0 + dx), i32(y0 + dy)), 0).rgb, vec3<f32>(0.0));
      let ycc = toYcbcr(pqEncode(lin * REFERENCE_WHITE_NITS));
      ys[dy * 4u + dx] = quantY(ycc.x);
      cb[dx / 2u] += ycc.y * 0.25;
      cr[dx / 2u] += ycc.z * 0.25;
    }
  }

  // Y plane: two words per row of this block (little-endian: first value in the low 16 bits)
  for (var dy = 0u; dy < 2u; dy++) {
    let word = ((y0 + dy) * W + x0) / 2u;
    outBuf[word]      = ys[dy * 4u + 0u] | (ys[dy * 4u + 1u] << 16u);
    outBuf[word + 1u] = ys[dy * 4u + 2u] | (ys[dy * 4u + 3u] << 16u);
  }

  // Cb and Cr planes: one word each, holding this block's two chroma samples
  let CW = W / 2u;
  let CH = H / 2u;
  let uWord = (W * H) / 2u;
  let vWord = uWord + (CW * CH) / 2u;
  let cWord = ((y0 / 2u) * CW + x0 / 2u) / 2u;
  outBuf[uWord + cWord] = quantC(cb[0]) | (quantC(cb[1]) << 16u);
  outBuf[vWord + cWord] = quantC(cr[0]) | (quantC(cr[1]) << 16u);
}