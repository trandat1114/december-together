/**
 * Character skeleton v2 — pose encoding shared with the mesh shader (shaders/mesh.wgsl, fn rig).
 * Written per entity: Sway.amplitude = rigAmplitude(mode, value) (always < 0), Sway.phase = animation phase,
 * Renderable.tint alpha = second pose parameter (rigTint(p2)); rgb stays white.
 *
 * Skeleton (model space, before instance scale; bones are evaluated procedurally on the GPU):
 *   pelvis (hip 0.42) → thighs → shins (knee 0.22)
 *   pelvis → spine (waist 0.5) → chest → neck (0.86) → head → hair (secondary, lags behind)
 *   chest → shoulders (0.76, ±0.205) → upper arms → forearms (elbow 0.59)
 *   pelvis → skirt / coat tail (secondary, flares with the legs)
 *
 * Blending rule (no pops): for every mode except WALK/HOLD/SKATE the value is a weight 0..1 blended from the
 * neutral standing pose. Change mode only when the current value has ramped down to ~0, then ramp the new one up
 * (≥ 0.25 s each way). WALK/HOLD/SKATE value is the stride; 0 is the neutral standing pose.
 */
export const RIG = {
  WALK: 0, // value = stride 0..0.75 (0 = idle: breathing, looking around)
  SIT: 1, // value 0..1 = sit weight; value 2..3 = seated and sipping a drink (sip strength = value − 2)
  TALK: 2, // value = weight; hands gesture with the phase
  THROW: 3, // value = weight; phase: one throw per 2π (wind-up 0..0.6, release 0.6..0.75, follow-through)
  HOLD: 4, // value = stride while carrying something in both hands
  SING: 5, // value = weight (songbook held in both hands, swaying with the phase)
  WAVE: 6, // value = weight (right forearm waves with the phase)
  SWING: 7, // value = swing pivot height above the entity origin in MODEL units; tint alpha = amplitude 0..1;
  //           angle = 0.7·amplitude·sin(phase). Legs pump with the swing. Swing seats use the same encoding.
  SHOVEL: 8, // value = weight; phase: one scoop-lift-toss per 2π
  WARM: 9, // value = weight: hands held out to a fire, rubbing with the phase
  SKATE: 10, // value = glide stride 0..0.75; phase: one push per π (legs alternate)
  CHEER: 11, // value = weight: arms up, little hops with the phase
  CROUCH: 12, // value = weight: crouch and scoop snow (reload in a snowball fight)
  FEED: 13, // value = weight: seated on a bench, tossing crumbs to pigeons (one toss per 2π)
  LIE: 14, // value = weight: lying on the back in the snow making a snow angel (arms/legs sweep with the phase)
  PECK: 15, // value = weight: pigeons pecking at crumbs
  RIDE: 16, // value = weight: pedalling a bicycle (phase = crank angle)
  PASSENGER: 17, // value = weight: riding side-saddle on a rear rack, left hand on the rider
  GALLOP: 18, // value = intensity: four-legged flying gallop (reindeer), phase = stride
  CLIMB: 19, // value = weight: climbing a ladder facing it (phase = one rung per π)
  CHOP: 20, // value = weight: two-handed axe swing (phase = one chop per 2π)
} as const;
export type RigMode = (typeof RIG)[keyof typeof RIG];

/** Modes whose value is a stride (0 = neutral) rather than a weight. */
export const STRIDE_MODES: ReadonlySet<number> = new Set([RIG.WALK, RIG.HOLD, RIG.SKATE]);

/** Joint heights in model space (before instance scale); keep in sync with the shader constants. */
export const RIG_JOINTS = { hipY: 0.42, kneeY: 0.22, waistY: 0.5, shoulderY: 0.76, shoulderX: 0.205, elbowY: 0.59, neckY: 0.86 } as const;

/** Encode a pose. Never returns >= 0 (non-negative amplitudes mean foliage sway, not the rig). */
export function rigAmplitude(mode: RigMode, value: number): number {
  const v = Math.min(3.9, Math.max(0, Number.isFinite(value) ? value : 0));
  return -(mode * 4 + v) - 1e-4;
}

export function decodeRig(amplitude: number): { mode: number; value: number } | null {
  if (!(amplitude < 0)) return null;
  const a = -amplitude;
  const mode = Math.floor(a / 4);
  return { mode, value: a - mode * 4 };
}

/** Pack an RGB appearance tint plus the second pose parameter (0..1) in alpha. */
export function rigTintColor(rgb: number, p2: number): number {
  const a = Math.round(Math.min(1, Math.max(0, Number.isFinite(p2) ? p2 : 0)) * 255);
  return ((rgb & 0x00ffffff) | (a << 24)) >>> 0;
}

/** White tint carrying the second pose parameter (0..1) in its alpha byte. */
export function rigTint(p2: number): number {
  return rigTintColor(0x00ffffff, p2);
}

/** Swing pivot height in model units for an entity standing at originY with the given scale. */
export function swingPivot(pivotY: number, originY: number, scale: number): number {
  return (pivotY - originY) / Math.max(1e-3, scale);
}
