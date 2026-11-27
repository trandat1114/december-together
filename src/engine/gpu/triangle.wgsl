struct VsOut { @builtin(position) pos: vec4f, @location(0) color: vec3f };

@vertex fn vs(@builtin(vertex_index) i: u32) -> VsOut {
  var p = array<vec2f, 3>(vec2f(0.0, 0.6), vec2f(-0.55, -0.5), vec2f(0.55, -0.5));
  var c = array<vec3f, 3>(vec3f(0.965, 0.722, 0.365), vec3f(0.647, 0.294, 0.275), vec3f(0.259, 0.416, 0.329));
  var o: VsOut;
  o.pos = vec4f(p[i], 0.0, 1.0);
  o.color = c[i];
  return o;
}

@fragment fn fs(in: VsOut) -> @location(0) vec4f { return vec4f(in.color, 1.0); }
