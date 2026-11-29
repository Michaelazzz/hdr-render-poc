struct Shape {
  transform: mat3x3<f32>, // pixelToClip · shape matrix
  color: vec4<f32>,       // rgb: linear Rec.2020 (1.0 = 203 nits), a: opacity
}

@group(0) @binding(0) var<storage, read> shapes: array<Shape>;

struct VsOut {
  @builtin(position) position: vec4<f32>,
  @location(0) @interpolate(flat) color: vec4<f32>,
}

@vertex
fn vs(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> VsOut {
  // Unit quad centred on the origin, as two triangles
  var corners = array<vec2<f32>, 6>(
    vec2(-0.5, -0.5), vec2(0.5, -0.5), vec2(0.5, 0.5),
    vec2(-0.5, -0.5), vec2(0.5, 0.5), vec2(-0.5, 0.5),
  );

  let shape = shapes[ii];
  let p = shape.transform * vec3<f32>(corners[vi], 1.0);

  var out: VsOut;
  out.position = vec4<f32>(p.xy, 0.0, 1.0);
  out.color = shape.color;
  return out;
}

@fragment
fn fs(in: VsOut) -> @location(0) vec4<f32> {
  // Premultiply: the blend state then does src + dst·(1 − src.a)
  return vec4<f32>(in.color.rgb * in.color.a, in.color.a);
}