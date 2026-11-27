/**
 * Villager pose encoding shared with the mesh shader (shaders/mesh.wgsl, fn rig).
 * Written to the Sway component: amplitude = rigAmplitude(mode, value) (always < 0), phase = animation phase.
 */
export const RIG = {
  WALK: 0, // value = stride swing (rad), 0..~0.6
  SIT: 1, // value = drink amount 0..1 (sips from a cup)
  TALK: 2, // value = gesture intensity 0..1
  THROW: 3, // value = intensity; phase advances one throw per 2π
  HOLD: 4, // value = stride swing while carrying a cup / gift in both hands
  SING: 5, // value = intensity (carolling sway with a songbook)
  WAVE: 6, // value = intensity (waves with the right arm)
} as const;
export type RigMode = (typeof RIG)[keyof typeof RIG];

/** Joint heights in model space (before instance scale); keep in sync with the shader constants. */
export const RIG_JOINTS = { hipY: 0.42, shoulderY: 0.76, shoulderX: 0.205, neckY: 0.86 } as const;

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
