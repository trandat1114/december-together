// Stylized "Warm Winter Miniatures" forward shading.
// #include common.wgsl (prepended by the loader)

@group(0) @binding(0) var<uniform> F: Frame;
@group(0) @binding(1) var shadowMap: texture_depth_2d;
@group(0) @binding(2) var shadowSampler: sampler_comparison;

struct VIn {
  @location(0) pos: vec3f,
  @location(1) nrm: vec3f,
  @location(2) col: vec4f,   // sRGB rgb, a = material class / 255
  @location(3) emi: vec4f,   // sRGB rgb, a = strength * 16 / 255
  @location(4) i0: vec4f,    // x, y, z, rotY
  @location(5) i1: vec4f,    // scale, tint bits, sway amplitude, seed
};

struct VOut {
  @builtin(position) clip: vec4f,
  @location(0) wpos: vec3f,
  @location(1) nrm: vec3f,
  @location(2) col: vec4f,
  @location(3) emi: vec4f,
  @location(4) spos: vec3f,
  @location(5) tint: vec3f,
  @location(6) @interpolate(flat) cls: u32,
};

fn instance_world(v: VIn) -> vec3f {
  let c = cos(v.i0.w);
  let s = sin(v.i0.w);
  var p = v.pos * v.i1.x;
  p = vec3f(c * p.x + s * p.z, p.y, -s * p.x + c * p.z);
  // gentle idle sway for foliage-like instances, proportional to height
  let amp = v.i1.z;
  if (amp > 0.0) {
    let t = F.camFwd.w;
    let h = max(v.pos.y, 0.0);
    let k = amp * h * h * 0.02;
    p.x += sin(t * 0.9 + v.i1.w * 6.28) * k;
    p.z += cos(t * 0.7 + v.i1.w * 4.1) * k * 0.6;
  }
  return p + v.i0.xyz;
}

@vertex fn vs(v: VIn) -> VOut {
  var o: VOut;
  let w = instance_world(v);
  o.clip = F.viewProj * vec4f(w, 1.0);
  o.wpos = w;
  let c = cos(v.i0.w);
  let s = sin(v.i0.w);
  o.nrm = vec3f(c * v.nrm.x + s * v.nrm.z, v.nrm.y, -s * v.nrm.x + c * v.nrm.z);
  o.col = v.col;
  o.emi = v.emi;
  let lp = F.lightViewProj * vec4f(w, 1.0);
  o.spos = vec3f(lp.x * 0.5 + 0.5, -lp.y * 0.5 + 0.5, lp.z);
  o.tint = srgb_to_linear(unpack4x8unorm(bitcast<u32>(v.i1.y)).rgb);
  o.cls = u32(round(v.col.a * 255.0));
  return o;
}

@vertex fn vs_shadow(v: VIn) -> @builtin(position) vec4f {
  return F.lightViewProj * vec4f(instance_world(v), 1.0);
}

fn shadow_factor(spos: vec3f) -> f32 {
  let uv = spos.xy;
  let inside = all(uv > vec2f(0.0)) && all(uv < vec2f(1.0)) && spos.z < 1.0;
  let texel = F.fogParams.z;
  var s = 0.0;
  for (var y = -1; y <= 1; y++) {
    for (var x = -1; x <= 1; x++) {
      s += textureSampleCompareLevel(shadowMap, shadowSampler, uv + vec2f(f32(x), f32(y)) * texel, spos.z - 0.0015);
    }
  }
  return select(1.0, s / 9.0, inside);
}

@fragment fn fs(in: VOut) -> @location(0) vec4f {
  let cls = in.cls;
  var albedo = srgb_to_linear(in.col.rgb) * in.tint;
  let N = normalize(in.nrm);

  // Pixel-inspired, not pixel-locked: quantized world-space texel variation (~12 texels/unit).
  let texel = floor(in.wpos * 12.0 + N * 0.5);
  let n = hash13(texel);
  var amp = 0.07;
  if (cls == 1u) { amp = 0.025; }           // snow: calm
  if (cls == 3u || cls == 8u) { amp = 0.0; } // glass / smoke
  albedo *= 1.0 + (n - 0.5) * amp;
  // wood planks: faint horizontal banding
  if (cls == 5u) { albedo *= 0.94 + 0.06 * step(0.5, fract(in.wpos.y * 5.0 + hash13(floor(in.wpos * 2.0)) * 0.3)); }

  let L = -F.moonDir.xyz;
  let ndl = dot(N, L);
  let wrap = clamp((ndl + 0.15) / 1.15, 0.0, 1.0);
  let sh = shadow_factor(in.spos);
  var light = F.moonColor.rgb * F.moonDir.w * wrap * sh;
  // hemispheric ambient: cool sky from above, snow bounce from below
  light += mix(F.groundAmb.rgb, F.skyAmb.rgb, clamp(N.y * 0.5 + 0.5, 0.0, 1.0));

  // pooled warm local lights (window spill, lanterns, hero tree)
  let count = u32(F.fogParams.w);
  var warm = vec3f(0.0);
  for (var i = 0u; i < count; i++) {
    let lt = F.lights[i];
    let d = lt.posRadius.xyz - in.wpos;
    let dist = length(d);
    let r = lt.posRadius.w;
    if (dist < r) {
      let q = 1.0 - (dist * dist) / (r * r);
      let att = q * q;
      let lam = clamp(dot(N, d / max(dist, 1e-4)) * 0.6 + 0.4, 0.0, 1.0);
      warm += lt.color.rgb * att * lam;
    }
  }
  light += warm;

  var color = albedo * light;

  if (cls == 1u) {
    // snow: cool subsurface lift in shadow + sparse glints under moon or lamp light
    color += albedo * vec3f(0.02, 0.035, 0.06) * (1.0 - sh);
    let g = hash13(floor(in.wpos * 28.0));
    let lit = sh * wrap + min(dot(warm, vec3f(0.33)), 1.0);
    let twinkle = 0.6 + 0.4 * sin(F.camFwd.w * 2.0 + g * 40.0);
    color += vec3f(0.95, 0.97, 1.0) * step(0.9935, g) * lit * 0.55 * twinkle;
  }

  // emissive (window glass, lamps, bulbs)
  let es = in.emi.a * 255.0 / 16.0;
  color += srgb_to_linear(in.emi.rgb) * es;

  // diorama distance fog towards the night backdrop
  let dxz = length(in.wpos.xz - F.focus.xz);
  let fog = smoothstep(F.fogParams.x, F.fogParams.y, dxz) * 0.85;
  color = mix(color, F.fogColor.rgb, fog);
  return vec4f(color, 1.0);
}
