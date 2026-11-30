// GPU snowfall + chimney smoke. Compute updates storage buffers in place (one invocation per particle,
// no cross-invocation access), render pass draws camera-facing soft billboards.
// #include common.wgsl

struct Particle { pos: vec4f, vel: vec4f };  // snow: pos.w = size, vel.w = seed | smoke: pos.w = age, vel.w = life

struct SimParams {
  center: vec4f,    // volume centre (follows camera focus), w = dt
  extent: vec4f,    // half extents, w = time
  wind: vec4f,      // x, z drift (units/s), z = horizontal rescale this frame (zoom), w fall speed scale
  fgCenter: vec4f,  // foreground volume centre, w = foreground start index
  counts: vec4f,    // x total snow, y smoke per emitter, z emitter count, w reduced motion (0/1)
  emitters: array<vec4f, 8>,
  clear: vec4f,     // a snowless climate zone (world v3 tropical island): x, z, radius, soft edge (radius 0 = none)
};

@group(0) @binding(0) var<uniform> F: Frame;
@group(0) @binding(1) var<uniform> S: SimParams;
@group(0) @binding(2) var<storage, read_write> snow: array<Particle>;
@group(0) @binding(3) var<storage, read_write> smoke: array<Particle>;
// render stages read the same buffers through read-only bindings
@group(1) @binding(0) var<storage, read> snowR: array<Particle>;
@group(1) @binding(1) var<storage, read> smokeR: array<Particle>;

fn wrap_rel(p: vec3f, c: vec3f, e: vec3f) -> vec3f {
  let r = p - c;
  return c + (r - 2.0 * e * floor((r + e) / (2.0 * e)));
}

@compute @workgroup_size(64) fn cs_snow(@builtin(global_invocation_id) gid: vec3u) {
  let i = gid.x;
  if (f32(i) >= S.counts.x) { return; }
  var p = snow[i];
  let dt = S.center.w;
  let t = S.extent.w;
  let seed = p.vel.w;
  let fg = f32(i) >= S.fgCenter.w;
  // low-frequency wind field + per-flake flutter
  let gust = 0.6 + 0.4 * sin(t * 0.21 + p.pos.x * 0.05) * sin(t * 0.13 + p.pos.z * 0.07);
  let flutter = vec2f(sin(t * (0.8 + seed * 1.3) + seed * 40.0), cos(t * (0.7 + seed) + seed * 23.0)) * (0.18 + seed * 0.2);
  var v = vec3f(S.wind.x * gust + flutter.x, -p.vel.y * S.wind.w, S.wind.y * gust + flutter.y);
  if (fg) { v *= 1.35; }
  p.pos = vec4f(p.pos.xyz + v * dt, p.pos.w);
  let c = select(S.center.xyz, S.fgCenter.xyz, fg);
  // zoom changed the volume: scale the horizontal offset so flakes stay evenly spread (and keep their screen spot)
  let k = S.wind.z;
  if (k > 0.0 && abs(k - 1.0) > 1e-5) {
    p.pos = vec4f(c.x + (p.pos.x - c.x) * k, p.pos.y, c.z + (p.pos.z - c.z) * k, p.pos.w);
  }
  let e = select(S.extent.xyz, S.extent.xyz * vec3f(0.9, 1.0, 0.9), fg);
  p.pos = vec4f(wrap_rel(p.pos.xyz, c, e), p.pos.w);
  snow[i] = p;
}

@compute @workgroup_size(64) fn cs_smoke(@builtin(global_invocation_id) gid: vec3u) {
  let i = gid.x;
  let per = u32(S.counts.y);
  let total = per * u32(S.counts.z);
  if (i >= total) { return; }
  var p = smoke[i];
  let dt = S.center.w;
  let t = S.extent.w;
  let em = S.emitters[i / per];
  var age = p.pos.w + dt;
  let life = p.vel.w;
  if (age >= life || life <= 0.0) {
    let h = hash11(f32(i) * 1.7 + floor(t * 3.0));
    let h2 = hash11(f32(i) * 3.1 + floor(t * 5.0));
    p.pos = vec4f(em.xyz + vec3f((h - 0.5) * 0.12, 0.0, (h2 - 0.5) * 0.12), 0.0);
    let newLife = 5.5 + h * 3.0;
    p.vel = vec4f((h2 - 0.5) * 0.05, 0.32 + h * 0.12, (h - 0.5) * 0.05, newLife);
    // stagger the first cycle so the column is continuous from the start
    if (life <= 0.0) { p.pos.w = f32(i % per) / f32(per) * newLife; }
    smoke[i] = p;
    return;
  }
  let k = age / life;
  let curl = vec3f(sin(t * 0.6 + f32(i) * 0.37), 0.0, cos(t * 0.5 + f32(i) * 0.29)) * 0.06;
  let drift = vec3f(S.wind.x, 0.0, S.wind.y) * (0.25 + k * 0.9);
  let vel = vec3f(p.vel.x, p.vel.y * (1.0 - k * 0.55), p.vel.z) + curl + drift;
  p.pos = vec4f(p.pos.xyz + vel * dt, age);
  smoke[i] = p;
}

struct BOut {
  @builtin(position) clip: vec4f,
  @location(0) uv: vec2f,
  @location(1) color: vec4f, // premultiplied
  @location(2) soft: f32,
};

fn quad_corner(vi: u32) -> vec2f {
  var q = array<vec2f, 6>(vec2f(-1.0, -1.0), vec2f(1.0, -1.0), vec2f(1.0, 1.0), vec2f(-1.0, -1.0), vec2f(1.0, 1.0), vec2f(-1.0, 1.0));
  return q[vi];
}

fn warm_at(w: vec3f) -> vec3f {
  var acc = vec3f(0.0);
  let count = u32(F.fogParams.w);
  for (var i = 0u; i < count; i++) {
    let lt = F.lights[i];
    let d = length(lt.posRadius.xyz - w);
    let r = lt.posRadius.w * 0.85;
    if (d < r) { let q = 1.0 - d * d / (r * r); acc += lt.color.rgb * q * q; }
  }
  return acc;
}

@vertex fn vs_snow(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> BOut {
  var o: BOut;
  let p = snowR[ii];
  let fg = f32(ii) >= S.fgCenter.w;
  let corner = quad_corner(vi);
  var size = p.pos.w * sqrt(max(1.0, S.extent.x / 15.0));
  if (fg) { size *= 2.6; }
  var w = p.pos.xyz + (F.camRight.xyz * corner.x + F.camUp.xyz * corner.y) * size;
  // strong wind: stretch flakes along their motion so a blizzard reads as driving snow
  let windy = clamp(length(S.wind.xy) - 0.4, 0.0, 2.0);
  if (windy > 0.0) {
    let dir = normalize(vec3f(S.wind.x, -0.8 * S.wind.w, S.wind.y));
    w += dir * corner.y * size * windy * 1.8;
  }
  o.clip = F.viewProj * vec4f(w, 1.0);
  o.uv = corner;
  // fade at the wrap boundaries so flakes never pop
  let c = select(S.center.xyz, S.fgCenter.xyz, fg);
  let rel = abs(p.pos.xyz - c) / S.extent.xyz;
  var a = (1.0 - smoothstep(0.8, 1.0, max(rel.x, rel.z))) * (1.0 - smoothstep(0.85, 1.0, rel.y));
  let seed = p.vel.w;
  a *= 0.55 + 0.45 * seed;
  if (fg) { a *= 0.45; }
  if (S.clear.z > 0.0) { a *= smoothstep(S.clear.z, S.clear.z + S.clear.w, length(p.pos.xz - S.clear.xy)); }
  let moon = F.moonColor.rgb * F.moonDir.w * 0.35 + F.skyAmb.rgb * 0.9;
  let base = vec3f(0.86, 0.91, 1.0) * moon + vec3f(0.12, 0.14, 0.18);
  let lit = base + warm_at(p.pos.xyz) * 0.9;
  o.color = vec4f(lit * a, a);
  o.soft = select(0.35, 0.05, fg);
  return o;
}

@vertex fn vs_smoke(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> BOut {
  var o: BOut;
  let p = smokeR[ii];
  let life = max(p.vel.w, 0.001);
  let k = clamp(p.pos.w / life, 0.0, 1.0);
  let corner = quad_corner(vi);
  let size = mix(0.14, 0.8, sqrt(k)) * (0.85 + 0.3 * hash11(f32(ii)));
  let w = p.pos.xyz + (F.camRight.xyz * corner.x + F.camUp.xyz * corner.y) * size;
  o.clip = F.viewProj * vec4f(w, 1.0);
  o.uv = corner;
  let a = smoothstep(0.0, 0.1, k) * (1.0 - smoothstep(0.4, 1.0, k)) * 0.34 * select(1.0, 0.0, p.vel.w <= 0.0);
  let shade = F.moonColor.rgb * F.moonDir.w * 0.25 + F.skyAmb.rgb * 1.1 + warm_at(p.pos.xyz) * 0.05;
  let col = vec3f(0.82, 0.84, 0.9) * shade + vec3f(0.035, 0.04, 0.05);
  o.color = vec4f(col * a, a);
  o.soft = 0.0;
  return o;
}

@fragment fn fs_billboard(in: BOut) -> @location(0) vec4f {
  let r = length(in.uv);
  let m = 1.0 - smoothstep(in.soft, 1.0, r);
  if (m <= 0.001) { discard; }
  return in.color * m;
}
