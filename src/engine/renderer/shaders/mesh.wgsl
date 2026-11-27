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

struct Local { p: vec3f, n: vec3f };

fn rot_x(v: vec3f, a: f32) -> vec3f {
  let c = cos(a);
  let s = sin(a);
  return vec3f(v.x, c * v.y - s * v.z, s * v.y + c * v.z);
}

fn rot_z(v: vec3f, a: f32) -> vec3f {
  let c = cos(a);
  let s = sin(a);
  return vec3f(c * v.x - s * v.y, s * v.x + c * v.y, v.z);
}

// Villager rig (material classes 16..21). Joint positions of the shared character proportions, model space.
const HIP_Y = 0.42;
const KNEE_Y = 0.22;
const SHOULDER_Y = 0.76;
const SHOULDER_X = 0.205;
const NECK_Y = 0.86;

// Pose modes (src/game/rig.ts mirrors these). Instance i1.z < 0 selects the rig:
//   a = -i1.z, mode = floor(a / 4), v = a - 4 * mode (mode parameter), i1.w = phase.
const MODE_WALK = 0u;  // v = stride swing (rad)
const MODE_SIT = 1u;   // v = drink amount (0..1): sips from a cup
const MODE_TALK = 2u;  // v = gesture intensity
const MODE_THROW = 3u; // v = intensity, phase drives wind-up -> throw (one cycle per 2π)
const MODE_HOLD = 4u;  // v = stride swing while carrying something in both hands
const MODE_SING = 5u;  // v = intensity: carolling sway with a songbook
const MODE_WAVE = 6u;  // v = intensity: waves with the right arm

fn rot_part(o: ptr<function, Local>, ax: f32, pivot: vec3f) {
  if (ax == 0.0) { return; }
  (*o).p = rot_x((*o).p - pivot, ax) + pivot;
  (*o).n = rot_x((*o).n, ax);
}

fn rig(v: VIn) -> Local {
  var o: Local;
  o.p = v.pos;
  o.n = v.nrm;
  let cls = u32(round(v.col.a * 255.0));
  if (v.i1.z >= 0.0 || cls < 16u || cls > 23u) { return o; }
  let a = -v.i1.z;
  let mode = u32(floor(a / 4.0));
  let val = a - 4.0 * f32(mode);
  let ph = v.i1.w;
  let t = F.camFwd.w;
  let s = sin(ph);
  let hip = vec3f(0.0, HIP_Y, 0.0);
  let neck = vec3f(0.0, NECK_Y, 0.0);
  let shL = vec3f(SHOULDER_X, SHOULDER_Y, 0.0);
  let shR = vec3f(-SHOULDER_X, SHOULDER_Y, 0.0);
  // negative X-rotation swings a limb forward (+Z)
  var legL = 0.0; var legR = 0.0; var armL = 0.0; var armR = 0.0; var head = 0.0;
  var kneeL = 0.0; var kneeR = 0.0; // positive = shin folds back (flexion)
  var bob = 0.0; var sway = 0.0; var waveZ = 0.0;
  let breath = sin(t * 1.6 + ph * 0.37) * 0.005;
  if (mode == MODE_WALK || mode == MODE_HOLD) {
    let walk = min(val / 0.45, 1.0);
    legL = s * val; legR = -s * val;
    // knees flex while each leg swings through (lifts the foot instead of skating)
    kneeL = max(0.0, sin(ph + 1.3)) * 1.1 * val + 0.04 * walk;
    kneeR = max(0.0, sin(ph + 1.3 + 3.14159)) * 1.1 * val + 0.04 * walk;
    armL = -s * val * 0.85; armR = s * val * 0.85;
    if (mode == MODE_HOLD) { armL = -1.05 + s * 0.05; armR = -1.05 - s * 0.05; }
    head = sin(t * 0.6 + ph * 0.13) * 0.06 * (1.0 - walk) + cos(ph * 2.0) * 0.03 * walk;
    bob = (1.0 - abs(s)) * 0.035 * walk;
  } else if (mode == MODE_SIT) {
    legL = -1.45; legR = -1.45;
    kneeL = 1.45; kneeR = 1.45;
    armL = -0.55;
    let sip = smoothstep(0.55, 0.9, sin(ph * 0.5)) * val;
    armR = -0.55 - 1.45 * sip;
    head = -0.08 + sin(t * 0.5 + ph) * 0.05 - 0.12 * sip;
  } else if (mode == MODE_TALK) {
    let g = max(0.0, sin(ph * 1.3)) * val;
    armR = -0.25 - 0.55 * g;
    armL = -0.1 - 0.2 * max(0.0, sin(ph * 0.9 + 2.0)) * val;
    head = sin(ph * 2.1) * 0.07 * val;
    sway = sin(ph * 0.7) * 0.03 * val;
  } else if (mode == MODE_THROW) {
    // cycle: 0..0.6 wind up behind, 0.6..0.75 fast throw over the shoulder, then follow through
    let k = fract(ph / 6.2831853);
    let wind = smoothstep(0.0, 0.6, k);
    let thr = smoothstep(0.6, 0.75, k);
    armR = mix(mix(0.0, 1.1, wind), -2.3, thr) * (1.0 - smoothstep(0.85, 1.0, k)) * val;
    armL = (-0.6 - 0.3 * thr) * val;
    legL = -0.25 * val; legR = 0.2 * val;
    kneeL = 0.3 * val; kneeR = 0.15 * val;
    sway = (thr - wind) * 0.08 * val;
    bob = -0.03 * wind * val;
  } else if (mode == MODE_SING) {
    armL = -0.95; armR = -0.95;
    sway = sin(ph) * 0.07 * val;
    head = sin(ph * 2.0) * 0.06 * val - 0.05;
    bob = abs(sin(ph)) * 0.01 * val;
  } else if (mode == MODE_WAVE) {
    waveZ = (-2.5 + sin(ph * 6.0) * 0.35) * val;
    armL = -0.15;
    head = 0.05;
  }
  let knee = vec3f(0.0, KNEE_Y, 0.0);
  if (cls == 18u) { rot_part(&o, legL, hip); }
  else if (cls == 19u) { rot_part(&o, legR, hip); }
  else if (cls == 22u) { rot_part(&o, kneeL, knee); rot_part(&o, legL, hip); }
  else if (cls == 23u) { rot_part(&o, kneeR, knee); rot_part(&o, legR, hip); }
  else if (cls == 20u) { rot_part(&o, armL, shL); }
  else if (cls == 21u) {
    if (waveZ != 0.0) {
      o.p = rot_z(o.p - shR, waveZ) + shR;
      o.n = rot_z(o.n, waveZ);
    } else {
      rot_part(&o, armR, shR);
    }
  } else if (cls == 17u) { rot_part(&o, head, neck); }
  // upper body: side sway about the hips, step bob and breathing; legs stay planted
  if (cls != 18u && cls != 19u && cls != 22u && cls != 23u) {
    if (sway != 0.0) {
      o.p = rot_z(o.p - hip, sway) + hip;
      o.n = rot_z(o.n, sway);
    }
    o.p.y += bob + breath * (o.p.y - HIP_Y + 0.4);
  }
  return o;
}

fn instance_world(v: VIn, l: Local) -> vec3f {
  let c = cos(v.i0.w);
  let s = sin(v.i0.w);
  var p = l.p * v.i1.x;
  p = vec3f(c * p.x + s * p.z, p.y, -s * p.x + c * p.z);
  // gentle idle sway for foliage-like instances, proportional to height, stronger in wind gusts
  let amp = v.i1.z;
  if (amp > 0.0) {
    let t = F.camFwd.w;
    let h = max(v.pos.y, 0.0);
    let gust = 0.75 + 0.5 * sin(t * 0.21 + v.i0.x * 0.05) * sin(t * 0.13 + v.i0.z * 0.07);
    let k = amp * h * h * 0.02 * gust;
    p.x += (sin(t * 0.9 + v.i1.w * 6.28) + F.wind.x * 1.5) * k;
    p.z += (cos(t * 0.7 + v.i1.w * 4.1) * 0.6 + F.wind.y * 1.5) * k;
  }
  return p + v.i0.xyz;
}

@vertex fn vs(v: VIn) -> VOut {
  var o: VOut;
  let l = rig(v);
  let w = instance_world(v, l);
  o.clip = F.viewProj * vec4f(w, 1.0);
  o.wpos = w;
  let c = cos(v.i0.w);
  let s = sin(v.i0.w);
  o.nrm = vec3f(c * l.n.x + s * l.n.z, l.n.y, -s * l.n.x + c * l.n.z);
  o.col = v.col;
  o.emi = v.emi;
  let lp = F.lightViewProj * vec4f(w, 1.0);
  o.spos = vec3f(lp.x * 0.5 + 0.5, -lp.y * 0.5 + 0.5, lp.z);
  o.tint = srgb_to_linear(unpack4x8unorm(bitcast<u32>(v.i1.y)).rgb);
  o.cls = u32(round(v.col.a * 255.0));
  return o;
}

@vertex fn vs_shadow(v: VIn) -> @builtin(position) vec4f {
  return F.lightViewProj * vec4f(instance_world(v, rig(v)), 1.0);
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
  if (cls == 3u || cls == 8u || cls == 9u || cls == 10u) { amp = 0.0; } // glass / smoke / ice / flame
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

  if (cls == 9u) {
    // ice: sky fresnel, moon glint and warm reflections of nearby lanterns
    let V = -F.camFwd.xyz;
    let fres = pow(1.0 - clamp(dot(N, V), 0.0, 1.0), 3.0);
    // polished ice: lavender sky reflection, a little lift so it never reads as a dark hole
    let skyRefl = mix(F.skyAmb.rgb * 3.2, vec3f(0.42, 0.52, 0.86), 0.55);
    color = mix(max(color, albedo * 0.35), skyRefl, 0.45 + 0.35 * fres);
    let Rm = reflect(F.moonDir.xyz, N);
    color += F.moonColor.rgb * F.moonDir.w * pow(max(dot(Rm, V), 0.0), 90.0) * 1.5 * sh;
    for (var i = 0u; i < count; i++) {
      let lt = F.lights[i];
      let d = lt.posRadius.xyz - in.wpos;
      let dist = length(d);
      let r = lt.posRadius.w * 1.8;
      if (dist < r) {
        let H = normalize(d / max(dist, 1e-4) + V);
        let q = 1.0 - dist / r;
        color += lt.color.rgb * pow(max(dot(N, H), 0.0), 120.0) * q * 6.0;
      }
    }
  }

  // emissive (window glass, lamps, bulbs); flames flicker
  var es = in.emi.a * 255.0 / 16.0;
  if (cls == 10u) {
    let t = F.camFwd.w;
    es *= 0.72 + 0.18 * sin(t * 11.0 + in.wpos.y * 9.0) + 0.1 * sin(t * 23.0 + in.wpos.x * 13.0);
  }
  color += srgb_to_linear(in.emi.rgb) * es;

  // diorama distance fog towards the night backdrop
  let dxz = length(in.wpos.xz - F.focus.xz);
  let fog = smoothstep(F.fogParams.x, F.fogParams.y, dxz) * 0.85;
  color = mix(color, F.fogColor.rgb, fog);
  return vec4f(color, 1.0);
}
