// Shared frame uniforms (layout mirrored by FrameUniforms in frame.ts — keep in sync).
struct Light { posRadius: vec4f, color: vec4f };
struct Frame {
  viewProj: mat4x4f,
  lightViewProj: mat4x4f,
  camRight: vec4f,
  camUp: vec4f,
  camFwd: vec4f,      // w = time (s)
  moonDir: vec4f,     // direction the moonlight travels, w = intensity
  moonColor: vec4f,
  skyAmb: vec4f,
  groundAmb: vec4f,
  fogColor: vec4f,
  fogParams: vec4f,   // x start, y end, z shadow texel, w light count
  viewport: vec4f,    // w, h, 1/w, 1/h
  focus: vec4f,       // camera focus xyz, w zoom
  wind: vec4f,        // x, z direction * strength, z gust, w snow intensity
  climate: vec4f,     // a warm climate bubble (tropical island): x, z, radius, soft edge (radius 0 = none)
  aurora: vec4f,      // northern lights: x intensity 0..1, y hue drift, z/w unused
  lights: array<Light, 32>,
};

fn srgb_to_linear(c: vec3f) -> vec3f {
  return select(pow((c + 0.055) / 1.055, vec3f(2.4)), c / 12.92, c <= vec3f(0.04045));
}

fn hash13(p3in: vec3f) -> f32 {
  var p3 = fract(p3in * 0.1031);
  p3 += dot(p3, p3.zyx + 31.32);
  return fract((p3.x + p3.y) * p3.z);
}

fn hash11(n: f32) -> f32 { return fract(sin(n * 127.1) * 43758.5453); }
