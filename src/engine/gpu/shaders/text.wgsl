struct Shape {
  transform: mat3x3<f32>,
  color: vec4<f32>, // rgb: linear Rec.2020, a: opacity
}

@group(0) @binding(0) var<storage, read> texts: array<Shape>;
@group(0) @binding(1) var glyphs: texture_2d<f32>;
@group(0) @binding(2) var glyphSampler: sampler;

struct VsOut {
  @builtin(position) position: vec4<f32>,
  @location(0) uv: vec2<f32>,
  @location(1) @interpolate(flat) color: vec4<f32>,
}

@vertex
fn vs(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> VsOut {
  var corners = array<vec2<f32>, 6>(
    vec2(-0.5, -0.5), vec2(0.5, -0.5), vec2(0.5, 0.5),
    vec2(-0.5, -0.5), vec2(0.5, 0.5), vec2(-0.5, 0.5),
  );
  let c = corners[vi];
  let t = texts[ii];
  let p = t.transform * vec3<f32>(c, 1.0);

  var out: VsOut;
  out.position = vec4<f32>(p.xy, 0.0, 1.0);
  out.uv = c + vec2<f32>(0.5); // corner (−0.5, −0.5) is top-left in pixel space = uv (0, 0)
  out.color = t.color;
  return out;
}

@fragment
fn fs(in: VsOut) -> @location(0) vec4<f32> {
  let coverage = textureSample(glyphs, glyphSampler, in.uv).a;
  let a = in.color.a * coverage;
  return vec4<f32>(in.color.rgb * a, a); // premultiplied, same blending as shapes
}