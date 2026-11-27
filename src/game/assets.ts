import type { SceneAssets } from './firstSnow';

/** Runtime asset ids (GLB under assets/runtime, copied to the build by Vite's public handling). */
export const ASSET_IDS = ['cottage_golden'] as const;

/** Loads and packs the Golden Scene GLBs. Missing or invalid assets are reported and skipped. */
export async function loadAssets(_base: string): Promise<SceneAssets> {
  // GLB subset loader lands with DT-06a; until then the scene renders terrain-only.
  return { meshes: {} };
}
