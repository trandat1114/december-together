// Night sky behind and below the floating islands (owner feedback: a nicer background): indigo at the top fading to
// a soft violet-rose glow at the bottom, a faint milky-way band, twinkling stars with a touch of parallax.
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

fn hash2(p: vec2f) -> f32 {
  return fract(sin(dot(p, vec2f(127.1, 311.7))) * 43758.5453);
}

fn noise2(p: vec2f) -> f32 {
  let i = floor(p);
  let f = fract(p);
  let u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash2(i), hash2(i + vec2f(1.0, 0.0)), u.x), mix(hash2(i + vec2f(0.0, 1.0)), hash2(i + vec2f(1.0, 1.0)), u.x), u.y);
}

@fragment fn fs(in: VOut) -> @location(0) vec4f {
  let t = F.camFwd.w;
  let aspect = F.viewport.x * F.viewport.w;
  let top = srgb_to_linear(vec3f(0.070, 0.086, 0.200));    // deep indigo
  let mid = srgb_to_linear(vec3f(0.150, 0.160, 0.330));    // blue-violet
  let low = srgb_to_linear(vec3f(0.330, 0.255, 0.420));    // violet-rose glow
  let y = in.uv.y;
  var c = mix(low, mid, smoothstep(0.0, 0.45, y));
  c = mix(c, top, smoothstep(0.45, 1.0, y));
  // soft moonlit glow towards the upper right (the moon is off-screen there)
  let g = length((in.uv - vec2f(0.88, 0.95)) * vec2f(aspect, 1.0));
  c += srgb_to_linear(vec3f(0.42, 0.46, 0.66)) * 0.16 * (1.0 - smoothstep(0.0, 0.9, g));
  // parallax: the sky drifts slowly as the camera pans
  let drift = vec2f(F.focus.x - F.focus.z, F.focus.x + F.focus.z) * 0.0012;
  let p = (in.uv + drift) * vec2f(aspect, 1.0);
  // faint milky-way band
  let band = p.y * 0.9 + p.x * 0.45;
  let mw = exp(-pow((band - 0.95) * 3.2, 2.0)) * (0.55 + 0.45 * noise2(p * 7.0)) * (0.6 + 0.4 * noise2(p * 23.0));
  c += srgb_to_linear(vec3f(0.36, 0.38, 0.62)) * mw * 0.12;
  // stars: a sparse grid with jitter, twinkling
  let px = p * F.viewport.y / 3.2;
  let cell = floor(px);
  let h = hash2(cell);
  if (h > 0.975) {
    let off = vec2f(hash2(cell + 3.1), hash2(cell + 7.7)) * 0.8 + 0.1;
    let d = length(fract(px) - off);
    let tw = 0.65 + 0.35 * sin(t * (1.0 + h * 3.0) + h * 40.0);
    let size = 0.12 + 0.18 * hash2(cell + 1.3);
    let star = (1.0 - smoothstep(0.0, size, d)) * tw * (0.5 + 0.5 * (h - 0.975) / 0.025);
    let tint = mix(vec3f(0.85, 0.9, 1.0), vec3f(1.0, 0.9, 0.75), hash2(cell + 5.5));
    c += srgb_to_linear(tint) * star * 1.6;
  }
  return vec4f(c, 1.0);
}
