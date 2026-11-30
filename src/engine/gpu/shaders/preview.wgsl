@group(0) @binding(0) var src: texture_2d<f32>;   // rgba16float, linear Rec.2020
struct Params { whitePoint: f32 }                  // Lw: input value mapped to SDR white
@group(0) @binding(1) var<uniform> params: Params;

// Full-screen triangle: three vertices that cover the whole viewport
@vertex
fn vs(@builtin(vertex_index) i: u32) -> @builtin(position) vec4<f32> {
  var p = array<vec2<f32>, 3>(vec2(-1.0, -1.0), vec2(3.0, -1.0), vec2(-1.0, 3.0));
  return vec4<f32>(p[i], 0.0, 1.0);
}

// Rec.2020 → Rec.709 primaries. WGSL matrices are built from COLUMNS,
// so this is the transpose of the row-by-row table in spaces.ts.
const REC2020_TO_REC709 = mat3x3<f32>(
  vec3<f32>( 1.6605, -0.1246, -0.0182), // column 0
  vec3<f32>(-0.5876,  1.1329, -0.1006), // column 1
  vec3<f32>(-0.0728, -0.0083,  1.1187), // column 2
);

fn luminance709(c: vec3<f32>) -> f32 {
  return dot(c, vec3<f32>(0.2126, 0.7152, 0.0722));
}

fn reinhardExtended(L: f32, Lw: f32) -> f32 {
  return L * (1.0 + L / (Lw * Lw)) / (1.0 + L);
}

fn tonemapLuminance(c: vec3<f32>, Lw: f32) -> vec3<f32> {
  let Y = luminance709(c);
  if (Y <= 0.0) { return vec3<f32>(0.0); }
  return c * (reinhardExtended(Y, Lw) / Y);
}

fn gamutMapDesaturate(cIn: vec3<f32>) -> vec3<f32> {
  var c = cIn;
  let Y = luminance709(c);
  if (Y <= 0.0) { return vec3<f32>(0.0); }
  if (Y >= 1.0) { return vec3<f32>(1.0); }
  let grey = vec3<f32>(Y);

  let lo = min(c.r, min(c.g, c.b));
  if (lo < 0.0) { c = grey + (c - grey) * (Y / (Y - lo)); }

  let hi = max(c.r, max(c.g, c.b));
  if (hi > 1.0) { c = grey + (c - grey) * ((1.0 - Y) / (hi - Y)); }

  return clamp(c, vec3<f32>(0.0), vec3<f32>(1.0));
}

fn srgbEncode(x: vec3<f32>) -> vec3<f32> {
  let lo = 12.92 * x;
  let hi = 1.055 * pow(x, vec3<f32>(1.0 / 2.4)) - 0.055;
  return select(hi, lo, x <= vec3<f32>(0.0031308)); // select(false, true, condition)
}

@fragment
fn fs(@builtin(position) pos: vec4<f32>) -> @location(0) vec4<f32> {
  let hdr = textureLoad(src, vec2<i32>(pos.xy), 0).rgb; // pos.xy = pixel centre, top-left origin
  let sdr = gamutMapDesaturate(tonemapLuminance(REC2020_TO_REC709 * hdr, params.whitePoint));
  return vec4<f32>(srgbEncode(sdr), 1.0);
}