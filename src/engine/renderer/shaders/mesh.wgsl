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

fn rot_y(v: vec3f, a: f32) -> vec3f {
  let c = cos(a);
  let s = sin(a);
  return vec3f(c * v.x + s * v.z, v.y, -s * v.x + c * v.z);
}

// Character skeleton v2 (material classes 16..28; src/game/rig.ts mirrors the contract).
//   pelvis (hip) → thighs → shins (knee);  pelvis → spine (waist) → chest → neck → head → hair (secondary)
//   chest → shoulders → upper arms → forearms (elbow);  pelvis → skirt / coat tail (secondary)
const HIP_Y = 0.42;
const KNEE_Y = 0.22;
const WAIST_Y = 0.5;
const SHOULDER_Y = 0.76;
const SHOULDER_X = 0.205;
const ELBOW_Y = 0.59;
const ELBOW_X = 0.235;
const NECK_Y = 0.86;
const CROWN_Y = 1.11;

// classes
const C_BODY = 16u;   // chest / upper coat (spine)
const C_HEAD = 17u;
const C_THIGH_L = 18u;
const C_THIGH_R = 19u;
const C_ARM_L = 20u;
const C_ARM_R = 21u;
const C_SHIN_L = 22u;
const C_SHIN_R = 23u;
const C_PELVIS = 24u; // hips / lower coat; also swing seats (whole-body swing only)
const C_FORE_L = 25u;
const C_FORE_R = 26u;
const C_HAIR = 27u;
const C_SKIRT = 28u;

// Pose modes. Instance i1.z < 0 selects the rig: a = -i1.z, mode = floor(a / 4), v = a - 4 * mode,
// i1.w = phase, tint alpha = second parameter (p2).
const MODE_WALK = 0u;   // v = stride
const MODE_SIT = 1u;    // v = weight 0..1, or 2 + sip
const MODE_TALK = 2u;
const MODE_THROW = 3u;
const MODE_HOLD = 4u;   // v = stride, carrying with both hands
const MODE_SING = 5u;
const MODE_WAVE = 6u;
const MODE_SWING = 7u;  // v = pivot height (model units), p2 = amplitude
const MODE_SHOVEL = 8u;
const MODE_WARM = 9u;
const MODE_SKATE = 10u; // v = glide stride
const MODE_CHEER = 11u;
const MODE_CROUCH = 12u;
const MODE_FEED = 13u;  // seated, tossing crumbs to pigeons with the right hand (v = weight)
const MODE_LIE = 14u;   // lying on the back making a snow angel (v = weight, phase = sweep)
const MODE_PECK = 15u;  // birds: quick pecks at the ground (v = weight)
const MODE_RIDE = 16u;  // pedalling a bicycle (v = weight, phase = crank angle)
const MODE_PASSENGER = 17u; // riding side-saddle on a rear rack, one hand on the rider (v = weight)
const MODE_GALLOP = 18u; // four-legged flying gallop (reindeer): forelegs reach, hind legs push (v = intensity)
const MODE_CLIMB = 19u;  // climbing a ladder, facing it: hands on the rungs above, feet stepping (v = weight)
const MODE_CHOP = 20u;   // two-handed axe swing (v = weight, phase = one chop per 2π)

struct Pose {
  legL: f32, legR: f32, kneeL: f32, kneeR: f32, legLz: f32, legRz: f32,
  armL: f32, armR: f32, armLz: f32, armRz: f32, elbowL: f32, elbowR: f32,
  head: f32, headYaw: f32, spine: f32, spineRoll: f32, twist: f32,
  bob: f32, legBob: f32, hair: f32, skirt: f32, swing: f32, pivot: f32, lie: f32,
};

fn rot_x_about(o: ptr<function, Local>, a: f32, pivot: vec3f) {
  if (a == 0.0) { return; }
  (*o).p = rot_x((*o).p - pivot, a) + pivot;
  (*o).n = rot_x((*o).n, a);
}
fn rot_z_about(o: ptr<function, Local>, a: f32, pivot: vec3f) {
  if (a == 0.0) { return; }
  (*o).p = rot_z((*o).p - pivot, a) + pivot;
  (*o).n = rot_z((*o).n, a);
}
fn rot_y_about(o: ptr<function, Local>, a: f32, pivot: vec3f) {
  if (a == 0.0) { return; }
  (*o).p = rot_y((*o).p - pivot, a) + pivot;
  (*o).n = rot_y((*o).n, a);
}

fn pose_for(mode: u32, v: f32, ph: f32, t: f32, p2: f32, seed: f32) -> Pose {
  var P: Pose;
  // idle life shared by every pose: a continuous, low-amplitude glance. Keep both waves smooth so a head never
  // snaps from a held angle back to neutral when the old thresholded glance crossed its cutoff.
  let glanceWave = sin(t * 0.22 + seed * 9.0);
  let glanceEnvelope = 0.35 + 0.65 * (0.5 + 0.5 * sin(t * 0.075 + seed * 5.0));
  let glance = glanceWave * 0.26 * glanceEnvelope;
  let s = sin(ph);
  if (mode == MODE_WALK || mode == MODE_HOLD) {
    let walk = min(v / 0.45, 1.0);
    P.legL = s * v; P.legR = -s * v;
    P.kneeL = max(0.0, sin(ph + 1.3)) * 1.15 * v + 0.05 * walk;
    P.kneeR = max(0.0, sin(ph + 1.3 + 3.14159)) * 1.15 * v + 0.05 * walk;
    P.armL = -s * v * 0.8; P.armR = s * v * 0.8;
    P.elbowL = -0.18 - 0.45 * max(0.0, s) * walk;
    P.elbowR = -0.18 - 0.45 * max(0.0, -s) * walk;
    P.spine = -0.05 * walk;
    P.twist = s * 0.08 * walk;
    P.headYaw = -P.twist * 0.8 + glance * (1.0 - walk);
    P.head = sin(t * 0.6 + seed * 3.0) * 0.04 * (1.0 - walk) + cos(ph * 2.0) * 0.025 * walk;
    P.bob = (1.0 - abs(s)) * 0.03 * walk;
    P.hair = 0.12 * walk + sin(ph * 2.0 + 0.6) * 0.05 * walk;
    P.skirt = (abs(s) * 0.18) * walk;
    if (mode == MODE_HOLD) {
      P.armL = -0.55; P.armR = -0.55; P.elbowL = -1.25 + s * 0.04; P.elbowR = -1.25 - s * 0.04;
      P.twist *= 0.4;
    }
  } else if (mode == MODE_SIT) {
    let w = min(v, 1.0);
    let sip = clamp(v - 2.0, 0.0, 1.0);
    let cup = smoothstep(0.55, 0.9, sin(ph * 0.5)) * sip;
    P.legL = -1.45 * w; P.legR = -1.45 * w; P.kneeL = 1.45 * w; P.kneeR = 1.45 * w;
    P.spine = 0.05 * w;
    P.armL = -0.35 * w; P.armR = -0.35 * w - 0.35 * cup;
    P.elbowL = -0.95 * w; P.elbowR = -0.95 * w - 1.05 * cup;
    // A seated character is anchored to a small seat. Side-to-side idle glance makes the head look disconnected
    // from the still body, especially on Santa's sleigh, so keep yaw stable and retain only a quiet breathing motion.
    P.head = -0.06 * w + sin(t * 0.5 + seed * 4.0) * 0.015 - 0.12 * cup;
    P.headYaw = 0.0;
    P.skirt = -0.85 * w;
    P.hair = 0.02;
  } else if (mode == MODE_TALK) {
    let w = min(v, 1.0);
    let g = max(0.0, sin(ph * 1.3));
    let g2 = max(0.0, sin(ph * 0.9 + 2.0));
    P.armR = (-0.35 - 0.35 * g) * w; P.elbowR = (-1.1 - 0.55 * g) * w;
    P.armL = (-0.15 - 0.2 * g2) * w; P.elbowL = (-0.6 - 0.6 * g2) * w;
    P.head = sin(ph * 2.1) * 0.06 * w; P.headYaw = sin(ph * 0.45) * 0.22 * w;
    P.twist = sin(ph * 0.5) * 0.08 * w; P.spineRoll = sin(ph * 0.7) * 0.025 * w;
  } else if (mode == MODE_THROW) {
    let w = min(v, 1.0);
    let k = fract(ph / 6.2831853);
    let wind = smoothstep(0.0, 0.6, k);
    let thr = smoothstep(0.6, 0.75, k);
    let rec = 1.0 - smoothstep(0.82, 1.0, k);
    P.armR = (2.1 * wind * (1.0 - thr) - 1.25 * thr) * rec * w;
    P.elbowR = (-1.7 * wind * (1.0 - thr) - 0.15 * thr) * rec * w;
    P.armL = (-1.25 * wind * (1.0 - thr) - 0.5 * thr) * rec * w;
    P.elbowL = -0.3 * w;
    P.twist = (0.45 * wind * (1.0 - thr) - 0.35 * thr) * rec * w;
    P.spine = (0.06 * wind - 0.22 * thr) * rec * w;
    P.legL = -0.3 * w; P.legR = 0.25 * w; P.kneeL = 0.3 * w; P.kneeR = 0.18 * w;
    P.bob = -0.02 * wind * w;
    P.hair = (0.1 * thr - 0.05 * wind) * w;
  } else if (mode == MODE_SING) {
    let w = min(v, 1.0);
    P.armL = -0.5 * w; P.armR = -0.5 * w; P.elbowL = -1.35 * w; P.elbowR = -1.35 * w;
    P.spineRoll = s * 0.05 * w; P.head = (sin(ph * 2.0) * 0.05 - 0.06) * w; P.headYaw = sin(ph * 0.5) * 0.1 * w;
    P.bob = abs(s) * 0.01 * w; P.hair = s * 0.04 * w;
  } else if (mode == MODE_WAVE) {
    let w = min(v, 1.0);
    P.armRz = -2.35 * w; P.elbowR = (-0.55 + sin(ph * 6.0) * 0.5) * w;
    P.armL = -0.1 * w; P.head = 0.05 * w; P.headYaw = glance * 0.5;
  } else if (mode == MODE_SWING) {
    let amp = p2;
    let th = 0.7 * amp * s;
    P.swing = th; P.pivot = v;
    P.legL = -1.45 - 0.45 * s * amp; P.legR = P.legL;
    P.kneeL = 1.45 - 0.9 * max(0.0, s) * amp; P.kneeR = P.kneeL;
    P.armL = -2.35; P.armR = -2.35; P.elbowL = -0.3; P.elbowR = -0.3;
    P.armLz = 0.08; P.armRz = -0.08;
    P.spine = 0.16 * s * amp + 0.05;
    P.head = -0.06 * s * amp;
    P.hair = -0.35 * cos(ph) * amp;
    P.skirt = -0.85 + 0.25 * cos(ph) * amp;
  } else if (mode == MODE_SHOVEL) {
    let w = min(v, 1.0);
    let k = fract(ph / 6.2831853);
    let scoop = 1.0 - smoothstep(0.3, 0.5, k) + smoothstep(0.92, 1.0, k);
    let lift = smoothstep(0.35, 0.6, k) * (1.0 - smoothstep(0.85, 0.98, k));
    let toss = smoothstep(0.6, 0.75, k) * (1.0 - smoothstep(0.8, 0.95, k));
    P.spine = (-0.5 * scoop - 0.12 * lift) * w;
    P.armL = (-0.55 * scoop - 1.0 * lift) * w; P.armR = (-0.7 * scoop - 1.1 * lift) * w;
    P.elbowL = (-0.35 - 0.6 * lift) * w; P.elbowR = (-0.25 - 0.5 * lift) * w;
    P.twist = 0.5 * toss * w;
    P.legL = -0.25 * w; P.legR = 0.2 * w; P.kneeL = (0.25 + 0.3 * scoop) * w; P.kneeR = (0.2 + 0.3 * scoop) * w;
    P.bob = -0.04 * scoop * w;
  } else if (mode == MODE_CHOP) {
    let w = min(v, 1.0);
    let k = fract(ph / 6.2831853);
    let wind = smoothstep(0.0, 0.34, k) * (1.0 - smoothstep(0.5, 0.62, k));
    let strike = smoothstep(0.38, 0.55, k) * (1.0 - smoothstep(0.58, 0.72, k));
    let recover = 1.0 - smoothstep(0.7, 0.96, k);
    P.spine = (-0.08 - 0.34 * strike + 0.1 * recover) * w;
    P.armL = (0.15 + 0.8 * wind - 1.35 * strike - 0.22 * recover) * w;
    P.armR = (0.12 + 0.84 * wind - 1.4 * strike - 0.2 * recover) * w;
    P.elbowL = (-1.0 - 0.25 * wind - 0.35 * strike) * w;
    P.elbowR = (-1.02 - 0.28 * wind - 0.38 * strike) * w;
    P.armLz = 0.1 * w; P.armRz = -0.1 * w;
    P.twist = (0.12 * wind - 0.08 * strike) * w;
    P.head = (-0.05 - 0.12 * strike) * w;
    P.legL = (-0.12 - 0.18 * strike) * w; P.legR = (0.08 + 0.14 * strike) * w;
    P.kneeL = (0.14 + 0.26 * strike) * w; P.kneeR = (0.12 + 0.22 * strike) * w;
    P.bob = (-0.025 * strike + 0.018 * recover) * w;
  } else if (mode == MODE_WARM) {
    let w = min(v, 1.0);
    let rub = sin(ph * 4.0) * 0.12;
    P.armL = -1.1 * w; P.armR = -1.1 * w; P.elbowL = (-0.4 + rub) * w; P.elbowR = (-0.4 - rub) * w;
    P.armLz = -0.15 * w; P.armRz = 0.15 * w;
    P.spine = -0.12 * w; P.head = -0.06 * w; P.headYaw = glance * 0.4;
  } else if (mode == MODE_SKATE) {
    let g = min(v / 0.45, 1.0);
    P.legLz = 0.32 * max(0.0, s) * v; P.legRz = -0.32 * max(0.0, -s) * v;
    P.legL = -0.15 * g; P.legR = -0.15 * g; P.kneeL = 0.35 * g; P.kneeR = 0.35 * g;
    P.spine = -0.28 * g;
    P.armLz = 0.55 * g; P.armRz = -0.55 * g; P.armL = s * 0.3 * v; P.armR = -s * 0.3 * v;
    P.elbowL = -0.2 * g; P.elbowR = -0.2 * g;
    P.spineRoll = s * 0.07 * g; P.bob = -0.03 * g;
    P.hair = 0.18 * g; P.skirt = 0.12 * g;
  } else if (mode == MODE_CHEER) {
    let w = min(v, 1.0);
    let hop = abs(sin(ph * 2.0));
    P.armLz = 2.55 * w; P.armRz = -2.55 * w; P.elbowL = -0.35 * w; P.elbowR = -0.35 * w;
    P.bob = hop * 0.07 * w; P.legBob = P.bob;
    P.kneeL = (1.0 - hop) * 0.3 * w; P.kneeR = P.kneeL; P.legL = -P.kneeL * 0.5; P.legR = P.legL;
    P.head = 0.1 * w; P.hair = -0.1 * hop * w;
  } else if (mode == MODE_FEED) {
    let w = min(v, 1.0);
    let k = fract(ph / 6.2831853);
    let reach = smoothstep(0.0, 0.25, k) * (1.0 - smoothstep(0.35, 0.55, k));
    let toss = smoothstep(0.35, 0.5, k) * (1.0 - smoothstep(0.6, 0.85, k));
    P.legL = -1.45 * w; P.legR = -1.45 * w; P.kneeL = 1.45 * w; P.kneeR = 1.45 * w;
    P.armL = -0.45 * w; P.elbowL = -1.25 * w; // the left hand holds the bag of crumbs
    P.armR = (-0.45 - 0.35 * reach - 0.75 * toss) * w; P.elbowR = (-1.2 + 0.25 * reach + 0.95 * toss) * w;
    P.armRz = -0.25 * toss * w;
    P.spine = (-0.12 - 0.08 * toss) * w; P.head = (0.28 + 0.06 * toss) * w; P.headYaw = sin(ph * 0.3) * 0.25 * w;
    P.skirt = -0.85 * w;
  } else if (mode == MODE_LIE) {
    let w = min(v, 1.0);
    let sweep = 0.5 + 0.5 * sin(ph);
    P.lie = w;
    P.armLz = (0.35 + 2.2 * sweep) * w; P.armRz = -(0.35 + 2.2 * sweep) * w;
    P.elbowL = -0.15 * w; P.elbowR = -0.15 * w;
    P.legLz = 0.42 * sweep * w; P.legRz = -0.42 * sweep * w;
    P.head = 0.2 * w; P.headYaw = sin(ph * 0.5) * 0.25 * w;
    P.hair = -0.6 * w;
  } else if (mode == MODE_PECK) {
    let w = min(v, 1.0);
    let peck = max(0.0, sin(ph * 3.0));
    P.head = 0.9 * peck * peck * w;
    P.spine = -0.25 * peck * w;
    P.bob = -0.02 * peck * w;
    // flight (p2): wings beat on the arm bones, legs tuck back
    let fly = p2;
    P.armLz = (0.35 + 1.15 * sin(ph)) * fly; P.armRz = -P.armLz;
    P.legL = 1.0 * fly; P.legR = 1.0 * fly; P.head -= 0.2 * fly;
  } else if (mode == MODE_RIDE) {
    let w = min(v, 1.0);
    P.legL = (-0.78 - 0.38 * sin(ph)) * w; P.legR = (-0.78 - 0.38 * sin(ph + 3.14159)) * w;
    P.kneeL = (0.95 + 0.55 * max(0.0, sin(ph))) * w; P.kneeR = (0.95 + 0.55 * max(0.0, sin(ph + 3.14159))) * w;
    // Reach the bicycle grips: lean into the handlebar, lower the elbows and splay the arms outward. The previous
    // pose leaned backwards and rotated both arms inward, leaving the mittens visibly short of the grips.
    P.armL = -0.50 * w; P.armR = -0.50 * w; P.elbowL = -0.72 * w; P.elbowR = -0.72 * w;
    P.armLz = 0.18 * w; P.armRz = -0.18 * w;
    // A cyclist's head follows the road direction; the idle glance makes the head appear to shake against the bike.
    // p2 is a named rider's head-lift weight: 0 keeps the regular cycling glance, 1 raises the chin for the
    // named characters who should look cheerful rather than hunched over the handlebar.
    P.spine = 0.28 * w; P.head = (0.24 - 0.42 * p2) * w; P.headYaw = 0.0;
    P.hair = 0.25 * w; P.skirt = -0.7 * w;
  } else if (mode == MODE_PASSENGER) {
    let w = min(v, 1.0);
    P.legL = (-1.3 + 0.1 * sin(ph * 0.8)) * w; P.legR = (-1.3 + 0.1 * sin(ph * 0.8 + 1.7)) * w;
    P.kneeL = 1.2 * w; P.kneeR = 1.25 * w;
    P.armL = -0.35 * w; P.armLz = 0.75 * w; P.elbowL = -0.55 * w; // left hand on the rider's back
    P.armR = -0.4 * w; P.elbowR = -1.0 * w;                       // right hand on the lap
    // Keep the side-saddle passenger looking consistently sideways instead of oscillating with the idle glance.
    P.headYaw = 0.55 * w; P.head = 0.04 * w; P.spineRoll = 0.06 * w;
    P.hair = 0.18 * w; P.skirt = -0.85 * w;
  } else if (mode == MODE_GALLOP) {
    let w = min(v, 1.0);
    // rotary gallop: the forelegs (left bones) reach forward together, the hind legs (right bones) drive back
    P.legL = (-0.5 + 0.7 * sin(ph)) * w;
    P.legR = (0.4 + 0.7 * sin(ph + 2.4)) * w;
    P.kneeL = 0.95 * max(0.0, sin(ph + 1.2)) * w;
    P.kneeR = (0.2 + 0.75 * max(0.0, -sin(ph + 2.0))) * w;
    P.spine = 0.07 * sin(ph + 0.6) * w;
    P.head = -0.12 * sin(ph + 1.0) * w + glance * 0.15 * (1.0 - w);
    P.headYaw = glance * 0.2 * (1.0 - w);
    P.bob = 0.025 * sin(ph * 2.0) * w;
  } else if (mode == MODE_CLIMB) {
    let w = min(v, 1.0);
    let l = max(0.0, sin(ph));
    let r = max(0.0, sin(ph + 3.14159));
    P.armL = (-2.55 + 0.4 * l) * w; P.armR = (-2.55 + 0.4 * r) * w;
    P.elbowL = (-0.35 - 0.6 * r) * w; P.elbowR = (-0.35 - 0.6 * l) * w;
    P.legL = (-0.15 - 0.7 * l) * w; P.legR = (-0.15 - 0.7 * r) * w;
    P.kneeL = (0.2 + 1.2 * l) * w; P.kneeR = (0.2 + 1.2 * r) * w;
    P.spine = -0.08 * w; P.head = -0.25 * w; P.headYaw = 0.0;
  } else if (mode == MODE_CROUCH) {
    let w = min(v, 1.0);
    P.legL = -1.1 * w; P.legR = -1.0 * w; P.kneeL = 1.9 * w; P.kneeR = 1.8 * w;
    P.bob = -0.17 * w; P.legBob = P.bob;
    P.spine = -0.55 * w; P.armR = -0.95 * w; P.elbowR = -0.3 * w; P.armL = -0.45 * w; P.elbowL = -0.5 * w;
    P.head = 0.22 * w; P.skirt = -0.6 * w;
  }
  return P;
}

fn rig(v: VIn) -> Local {
  var o: Local;
  o.p = v.pos;
  o.n = v.nrm;
  let cls = u32(round(v.col.a * 255.0));
  if (v.i1.z >= 0.0 || cls < 16u || cls > 28u) { return o; }
  let a = -v.i1.z;
  let mode = u32(floor(a / 4.0));
  let val = a - 4.0 * f32(mode);
  let ph = v.i1.w;
  let t = F.camFwd.w;
  let p2 = unpack4x8unorm(bitcast<u32>(v.i1.y)).a;
  let seed = fract(sin(v.i0.x * 12.9898 + v.i0.z * 78.233) * 43758.547);
  let P = pose_for(mode, val, ph, t, p2, seed);
  let side = select(-1.0, 1.0, cls == C_THIGH_L || cls == C_SHIN_L || cls == C_ARM_L || cls == C_FORE_L);
  let hip = vec3f(0.0, HIP_Y, 0.0);
  let knee = vec3f(0.0, KNEE_Y, 0.0);
  let waist = vec3f(0.0, WAIST_Y, 0.0);
  let neck = vec3f(0.0, NECK_Y, 0.0);
  let crown = vec3f(0.0, CROWN_Y, 0.0);
  let shoulder = vec3f(side * SHOULDER_X, SHOULDER_Y, 0.0);
  let elbow = vec3f(side * ELBOW_X, ELBOW_Y, 0.0);
  let left = side > 0.0;
  // ---- local bones (child first, then parents)
  if (cls == C_THIGH_L || cls == C_THIGH_R || cls == C_SHIN_L || cls == C_SHIN_R) {
    if (cls == C_SHIN_L || cls == C_SHIN_R) { rot_x_about(&o, select(P.kneeR, P.kneeL, left), knee); }
    rot_x_about(&o, select(P.legR, P.legL, left), hip);
    rot_z_about(&o, select(P.legRz, P.legLz, left), hip);
  } else if (cls == C_ARM_L || cls == C_ARM_R || cls == C_FORE_L || cls == C_FORE_R) {
    if (cls == C_FORE_L || cls == C_FORE_R) { rot_x_about(&o, select(P.elbowR, P.elbowL, left), elbow); }
    rot_x_about(&o, select(P.armR, P.armL, left), shoulder);
    rot_z_about(&o, select(P.armRz, P.armLz, left), shoulder);
  } else if (cls == C_HAIR) {
    rot_x_about(&o, P.hair, crown);
    rot_x_about(&o, P.head, neck);
    rot_y_about(&o, P.headYaw, neck);
  } else if (cls == C_HEAD) {
    rot_x_about(&o, P.head, neck);
    rot_y_about(&o, P.headYaw, neck);
  } else if (cls == C_SKIRT) {
    rot_x_about(&o, P.skirt, hip + vec3f(0.0, 0.06, 0.0));
  }
  // ---- spine: the upper body bends, twists and leans at the waist
  let upper = cls == C_BODY || cls == C_HEAD || cls == C_HAIR || cls == C_ARM_L || cls == C_ARM_R || cls == C_FORE_L || cls == C_FORE_R;
  if (upper) {
    rot_y_about(&o, P.twist, waist);
    rot_x_about(&o, P.spine, waist);
    rot_z_about(&o, P.spineRoll, waist);
    // Bike riders and passengers are anchored to moving seats/handles. Keep the upper body stable so the
    // high-frequency idle breathing cannot read as a detached, shaking head while the bicycle moves.
    if (mode != MODE_SWING && mode != MODE_RIDE && mode != MODE_PASSENGER) {
      o.p.y += sin(t * 1.6 + seed * 6.28) * 0.005 * (o.p.y - WAIST_Y + 0.3);
    }
  }
  // ---- whole body: step bob (legs stay planted unless the pose lowers them too), then the swing arc
  let legs = cls == C_THIGH_L || cls == C_THIGH_R || cls == C_SHIN_L || cls == C_SHIN_R;
  o.p.y += select(P.bob, P.legBob, legs);
  if (P.swing != 0.0) { rot_x_about(&o, -P.swing, vec3f(0.0, P.pivot, 0.0)); }
  // lying on the back (snow angel): tip the whole body over, head away from the feet, back on the snow
  if (P.lie > 0.0) {
    rot_x_about(&o, -1.5708 * P.lie, vec3f(0.0, 0.0, 0.0));
    o.p.y += 0.13 * P.lie;
  }
  return o;
}

// Material class 13 spins about the local z axis through the mesh origin (the Ferris wheel); the CPU hangs the cabins
// at the same angle: SPIN_RATE * time + instance phase (src/game/landmarks.ts mirrors it).
const SPIN_RATE = 0.16;
fn spin(v: VIn, l: Local) -> Local {
  if (u32(round(v.col.a * 255.0)) != 13u) { return l; }
  var o = l;
  let a = F.camFwd.w * SPIN_RATE + v.i1.w;
  o.p = rot_z(l.p, a);
  o.n = rot_z(l.n, a);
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
    // wind.z = storm 0..1 (weather setting): stronger, faster gusts shake the trees
    let storm = F.wind.z;
    let gust = (0.75 + 0.5 * sin(t * 0.21 + v.i0.x * 0.05) * sin(t * 0.13 + v.i0.z * 0.07))
      * (1.0 + 1.8 * storm * (0.55 + 0.45 * sin(t * 1.3 + v.i0.x * 0.11 + v.i0.z * 0.07)));
    let k = amp * h * h * 0.02 * gust;
    let shake = 1.0 + 1.4 * storm;
    p.x += (sin(t * (0.9 + 2.4 * storm) + v.i1.w * 6.28) * shake + F.wind.x * 1.5) * k;
    p.z += (cos(t * (0.7 + 2.0 * storm) + v.i1.w * 4.1) * 0.6 * shake + F.wind.y * 1.5) * k;
  }
  return p + v.i0.xyz;
}

@vertex fn vs(v: VIn) -> VOut {
  var o: VOut;
  let l = spin(v, rig(v));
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
  return F.lightViewProj * vec4f(instance_world(v, spin(v, rig(v))), 1.0);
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
  let N = normalize(in.nrm + vec3f(0.0, 1e-6, 0.0)); // never NaN, even for a zero normal (bloom would smear it black)

  // Pixel-inspired, not pixel-locked: quantized world-space texel variation (~12 texels/unit).
  let texel = floor(in.wpos * 12.0 + N * 0.5);
  let n = hash13(texel);
  var amp = 0.07;
  if (cls == 1u) { amp = 0.025; }           // snow: calm
  if (cls == 3u || (cls >= 8u && cls <= 12u)) { amp = 0.0; } // glass / smoke / ice / flame / bulbs / water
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

  // northern lights: slow broad bands of faint green-teal light drift over the upward faces
  if (F.aurora.x > 0.0) {
    let t = F.camFwd.w;
    let band = 0.5 + 0.5 * sin(in.wpos.x * 0.035 - in.wpos.z * 0.021 + t * 0.07 + sin(in.wpos.z * 0.05 + t * 0.05) * 1.6);
    let hue = mix(vec3f(0.012, 0.05, 0.034), vec3f(0.035, 0.018, 0.05), 0.5 + 0.5 * sin(F.aurora.y + in.wpos.x * 0.01));
    light += hue * F.aurora.x * band * band * clamp(N.y * 0.7 + 0.3, 0.0, 1.0);
  }
  // a warm climate bubble (tropical island): summer-night light, peach moon, warm bounce from the sand
  var warmZone = 0.0;
  if (F.climate.z > 0.0) {
    warmZone = 1.0 - smoothstep(F.climate.z, F.climate.z + F.climate.w, length(in.wpos.xz - F.climate.xy));
    light = mix(light, light * vec3f(1.22, 1.02, 0.74) + vec3f(0.07, 0.045, 0.02), warmZone);
  }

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

  if (cls == 12u) {
    // lagoon water (tropical island) at night: dark teal depths that keep their colour, sky and moon reflection,
    // drifting caustics, and bioluminescent plankton as accents only: a glowing line where the water meets the sand
    // (emissive alpha carries the strength, highest at the shore), slow luminous swells and sparse round specks.
    let t = F.camFwd.w;
    let V = -F.camFwd.xyz;
    let p = in.wpos.xz;
    let w1 = sin(p.x * 1.9 + t * 0.8 + sin(p.y * 1.4 + t * 0.55) * 1.6);
    let w2 = sin(p.y * 2.3 - t * 0.65 + sin(p.x * 1.1 - t * 0.45) * 1.9);
    let caust = pow(clamp(0.5 + 0.25 * (w1 + w2), 0.0, 1.0), 4.0);
    let skyRefl = mix(F.skyAmb.rgb * 1.8, vec3f(0.10, 0.18, 0.34), 0.5);
    color = mix(albedo * light * 0.75, skyRefl, 0.3) + albedo * caust * 0.12;
    let Rm = reflect(F.moonDir.xyz, N);
    color += F.moonColor.rgb * F.moonDir.w * pow(max(dot(Rm, V), 0.0), 60.0) * 0.6;
    let glow = in.emi.a * 255.0 / 16.0;
    let shore = smoothstep(0.6, 1.5, glow);
    let swell = pow(0.5 + 0.5 * sin(dot(p, vec2f(0.7, 0.5)) * 1.1 - t * 0.7 + w1 * 0.5), 8.0);
    let q = p * 2.6;
    let cell = floor(q);
    let h = hash13(vec3f(cell, 7.0));
    let off = vec2f(hash13(vec3f(cell, 3.0)), hash13(vec3f(cell, 5.0))) * 0.6 + 0.2;
    let dot0 = 1.0 - smoothstep(0.03, 0.11, length(fract(q) - off));
    let speck = step(0.9, h) * dot0 * pow(max(0.0, sin(t * (0.5 + h) + h * 60.0)), 4.0);
    let plankton = vec3f(0.12, 0.80, 0.90);
    color += plankton * (shore * (0.55 + 0.45 * sin(t * 1.3 + p.x * 0.8 + p.y * 0.6)) * 0.5 + glow * swell * 0.22 + speck * 0.9);
  }

  // emissive (window glass, lamps, bulbs); flames flicker
  var es = in.emi.a * 255.0 / 16.0;
  if (cls == 12u) { es = 0.0; }
  if (cls == 13u) { es *= 0.85 + 0.15 * sin(F.camFwd.w * 1.5); } // the wheel's bulbs breathe together
  if (cls == 10u) {
    let t = F.camFwd.w;
    es *= 0.72 + 0.18 * sin(t * 11.0 + in.wpos.y * 9.0) + 0.1 * sin(t * 23.0 + in.wpos.x * 13.0);
  }
  if (cls == 11u) {
    // festive bulbs twinkle, each on its own slow beat, with a brief sparkle now and then
    let t = F.camFwd.w;
    let b = hash13(floor(in.wpos * 7.0));
    let beat = 0.5 + 0.5 * sin(t * (1.6 + b * 2.2) + b * 40.0);
    let spark = pow(max(0.0, sin(t * 0.9 + b * 91.0)), 24.0);
    es *= 0.35 + 0.8 * beat + 1.4 * spark;
  }
  color += srgb_to_linear(in.emi.rgb) * es;

  // diorama distance fog towards the night backdrop
  let dxz = length(in.wpos.xz - F.focus.xz);
  let fog = smoothstep(F.fogParams.x, F.fogParams.y, dxz) * 0.85;
  color = mix(color, F.fogColor.rgb, fog);
  return vec4f(color, 1.0);
}
