// HDR post: bloom (downsample / tent upsample) and final composite (tone map, grade, vignette, sRGB, dither).
@group(0) @binding(0) var src: texture_2d<f32>;
@group(0) @binding(1) var samp: sampler;
@group(0) @binding(2) var<uniform> P: vec4f; // x: texel w, y: texel h, z: param (threshold / intensity), w: time

struct VOut { @builtin(position) pos: vec4f, @location(0) uv: vec2f };

@vertex fn vs(@builtin(vertex_index) i: u32) -> VOut {
  var p = array<vec2f, 3>(vec2f(-1.0, -1.0), vec2f(3.0, -1.0), vec2f(-1.0, 3.0));
  var o: VOut;
  o.pos = vec4f(p[i], 0.0, 1.0);
  o.uv = vec2f(p[i].x * 0.5 + 0.5, 0.5 - p[i].y * 0.5);
  return o;
}

fn luma(c: vec3f) -> f32 { return dot(c, vec3f(0.2126, 0.7152, 0.0722)); }

fn down13(uv: vec2f) -> vec3f {
  let t = P.xy;
  let a = textureSampleLevel(src, samp, uv + t * vec2f(-2.0, -2.0), 0.0).rgb;
  let b = textureSampleLevel(src, samp, uv + t * vec2f(0.0, -2.0), 0.0).rgb;
  let c = textureSampleLevel(src, samp, uv + t * vec2f(2.0, -2.0), 0.0).rgb;
  let d = textureSampleLevel(src, samp, uv + t * vec2f(-2.0, 0.0), 0.0).rgb;
  let e = textureSampleLevel(src, samp, uv, 0.0).rgb;
  let f = textureSampleLevel(src, samp, uv + t * vec2f(2.0, 0.0), 0.0).rgb;
  let g = textureSampleLevel(src, samp, uv + t * vec2f(-2.0, 2.0), 0.0).rgb;
  let h = textureSampleLevel(src, samp, uv + t * vec2f(0.0, 2.0), 0.0).rgb;
  let i = textureSampleLevel(src, samp, uv + t * vec2f(2.0, 2.0), 0.0).rgb;
  let j = textureSampleLevel(src, samp, uv + t * vec2f(-1.0, -1.0), 0.0).rgb;
  let k = textureSampleLevel(src, samp, uv + t * vec2f(1.0, -1.0), 0.0).rgb;
  let l = textureSampleLevel(src, samp, uv + t * vec2f(-1.0, 1.0), 0.0).rgb;
  let m = textureSampleLevel(src, samp, uv + t * vec2f(1.0, 1.0), 0.0).rgb;
  return e * 0.125 + (a + c + g + i) * 0.03125 + (b + d + f + h) * 0.0625 + (j + k + l + m) * 0.125;
}

// first downsample: soft-knee threshold so only emissive/highlights bloom
@fragment fn fs_prefilter(in: VOut) -> @location(0) vec4f {
  let c = down13(in.uv);
  let th = P.z;
  let knee = th * 0.5;
  let br = max(c.r, max(c.g, c.b));
  var soft = clamp(br - th + knee, 0.0, 2.0 * knee);
  soft = soft * soft / (4.0 * knee + 1e-4);
  let contrib = max(soft, br - th) / max(br, 1e-4);
  return vec4f(c * contrib, 1.0);
}

@fragment fn fs_down(in: VOut) -> @location(0) vec4f {
  return vec4f(down13(in.uv), 1.0);
}

@fragment fn fs_up(in: VOut) -> @location(0) vec4f {
  let t = P.xy;
  var s = textureSampleLevel(src, samp, in.uv, 0.0).rgb * 4.0;
  s += textureSampleLevel(src, samp, in.uv + vec2f(-t.x, 0.0), 0.0).rgb * 2.0;
  s += textureSampleLevel(src, samp, in.uv + vec2f(t.x, 0.0), 0.0).rgb * 2.0;
  s += textureSampleLevel(src, samp, in.uv + vec2f(0.0, -t.y), 0.0).rgb * 2.0;
  s += textureSampleLevel(src, samp, in.uv + vec2f(0.0, t.y), 0.0).rgb * 2.0;
  s += textureSampleLevel(src, samp, in.uv + vec2f(-t.x, -t.y), 0.0).rgb;
  s += textureSampleLevel(src, samp, in.uv + vec2f(t.x, -t.y), 0.0).rgb;
  s += textureSampleLevel(src, samp, in.uv + vec2f(-t.x, t.y), 0.0).rgb;
  s += textureSampleLevel(src, samp, in.uv + vec2f(t.x, t.y), 0.0).rgb;
  return vec4f(s / 16.0, 1.0);
}

// ---- composite
@group(1) @binding(0) var bloomTex: texture_2d<f32>;

// Khronos PBR Neutral tone mapper: keeps art-directed palette hues and saturation.
fn neutral_tonemap(cin: vec3f) -> vec3f {
  let startCompression = 0.8 - 0.04;
  let desaturation = 0.15;
  let x = min(cin.r, min(cin.g, cin.b));
  let offset = select(0.04, x - 6.25 * x * x, x < 0.08);
  var c = cin - offset;
  let peak = max(c.r, max(c.g, c.b));
  if (peak < startCompression) { return c; }
  let d = 1.0 - startCompression;
  let newPeak = 1.0 - d * d / (peak + d - startCompression);
  c *= newPeak / peak;
  let g = 1.0 - 1.0 / (desaturation * (peak - newPeak) + 1.0);
  return mix(c, vec3f(newPeak), g);
}

fn linear_to_srgb(c: vec3f) -> vec3f {
  return select(1.055 * pow(c, vec3f(1.0 / 2.4)) - 0.055, c * 12.92, c <= vec3f(0.0031308));
}

@fragment fn fs_composite(in: VOut) -> @location(0) vec4f {
  var c = textureSampleLevel(src, samp, in.uv, 0.0).rgb;
  let bloom = textureSampleLevel(bloomTex, samp, in.uv, 0.0).rgb;
  c += bloom * P.z;
  c *= 1.05; // exposure
  c = neutral_tonemap(c);
  // split-tone grade: cool shadows, warm highlights, preserve snow chroma
  let l = luma(c);
  c += vec3f(-0.004, 0.0, 0.012) * (1.0 - smoothstep(0.0, 0.35, l));
  c += vec3f(0.012, 0.006, -0.008) * smoothstep(0.5, 1.0, l);
  // vignette
  let v = in.uv - 0.5;
  c *= 1.0 - 0.32 * smoothstep(0.25, 0.85, dot(v, v) * 2.2);
  var o = linear_to_srgb(clamp(c, vec3f(0.0), vec3f(1.0)));
  // triangular dither against banding in the dark sky gradient
  let r = fract(sin(dot(in.pos.xy + P.w, vec2f(12.9898, 78.233))) * 43758.5453);
  let r2 = fract(sin(dot(in.pos.xy * 1.37 + P.w, vec2f(39.3468, 11.135))) * 24634.6345);
  o += (r + r2 - 1.0) / 255.0;
  return vec4f(o, 1.0);
}
