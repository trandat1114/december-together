/**
 * Hot-air balloons drifting over the archipelago (world v3 sky life): each follows its own slow, wide, slightly
 * eccentric loop between the islands, rising and sinking a little as the burner breathes, and turning lazily.
 * Pure and deterministic so tests and screenshots can rely on it.
 */
export interface BalloonRoute {
  /** loop centre and radii (world) */
  cx: number;
  cz: number;
  rx: number;
  rz: number;
  /** angular speed (rad/s) and phase */
  speed: number;
  phase: number;
  /** cruising height and bob */
  height: number;
  bob: number;
}

export const BALLOON_ROUTES: BalloonRoute[] = [
  { cx: 10, cz: -8, rx: 92, rz: 74, speed: 0.0065, phase: 0.6, height: 34, bob: 1.1 },
  { cx: -6, cz: 12, rx: 118, rz: 96, speed: -0.0048, phase: 2.4, height: 41, bob: 1.4 },
  { cx: 18, cz: 6, rx: 64, rz: 82, speed: 0.0057, phase: 4.1, height: 30, bob: 0.9 },
  { cx: -14, cz: -16, rx: 104, rz: 112, speed: -0.0041, phase: 5.3, height: 46, bob: 1.6 },
];

/** Position (x, y, z) and heading of balloon k at `time` seconds. */
export function balloonPose(route: BalloonRoute, time: number): [number, number, number, number] {
  const a = route.phase + time * route.speed;
  // a little wobble so the loops do not read as perfect ellipses
  const wob = 1 + 0.06 * Math.sin(a * 3 + route.phase);
  const x = route.cx + Math.cos(a) * route.rx * wob;
  const z = route.cz + Math.sin(a) * route.rz * wob;
  const y = route.height + Math.sin(time * 0.16 + route.phase * 2) * route.bob + Math.sin(time * 0.043 + route.phase) * route.bob * 0.6;
  const rot = route.phase + time * 0.02;
  return [x, y, z, rot];
}
