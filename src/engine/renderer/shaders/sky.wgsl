// Night backdrop behind the miniature: vertical gradient with a soft glow around the focus.
// #include common.wgsl
@group(0) @binding(0) var<uniform> F: Frame;

struct VOut { @builtin(position) pos: vec4f, @location(0) uv: vec2f };

@vertex fn vs(@builtin(vertex_index) i: u32) -> VOut {
  var p = array<vec2f, 3>(vec2f(-1.0, -1.0), vec2f(3.0, -1.0), vec2f(-1.0, 3.0));
  var o: VOut;
  o.pos = vec4f(p[i], 1.0, 1.0);
  o.uv = p[i] * 0.5 + 0.5;
  return o;
}

@fragment fn fs(in: VOut) -> @location(0) vec4f {
  let top = srgb_to_linear(vec3f(0.094, 0.137, 0.212));   // night.deep
  let bottom = srgb_to_linear(vec3f(0.188, 0.271, 0.376)); // night.blue
  var c = mix(bottom, top, smoothstep(0.0, 1.0, in.uv.y));
  let d = length((in.uv - vec2f(0.5, 0.45)) * vec2f(F.viewport.x * F.viewport.w, 1.0));
  c += srgb_to_linear(vec3f(0.30, 0.36, 0.48)) * 0.18 * (1.0 - smoothstep(0.0, 0.9, d));
  return vec4f(c, 1.0);
}
