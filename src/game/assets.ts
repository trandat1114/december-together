import { parseGlb } from '../engine/assets/glb';
import { packGlb, type PackedMesh } from '../engine/assets/pack';

/** All runtime GLBs exported by the asset factory (tools/asset-factory), resolved to hashed build URLs. */
// Archived blockouts (cottage_a/c) stay out of the build; cottage_b is the rebuilt timber cottage.
const GLB_URLS = import.meta.glob(['../../assets/runtime/*.glb', '!../../assets/runtime/cottage_[ac].glb'], {
  query: '?url',
  import: 'default',
  eager: true,
}) as Record<string, string>;

export interface LoadedAssets {
  meshes: Record<string, PackedMesh>;
  errors: string[];
}

const assetId = (path: string): string => path.slice(path.lastIndexOf('/') + 1).replace(/\.glb$/, '');

/** Fetch, validate (supported glTF subset) and pack the requested assets. Failures are reported, not fatal. */
export async function loadAssets(ids: readonly string[], onProgress?: (loaded: number, total: number) => void): Promise<LoadedAssets> {
  const byId = new Map(Object.entries(GLB_URLS).map(([path, url]) => [assetId(path), url]));
  const meshes: Record<string, PackedMesh> = {};
  const errors: string[] = [];
  let loaded = 0;
  onProgress?.(0, ids.length);
  await Promise.all(
    ids.map(async (id) => {
      try {
        const url = byId.get(id);
        if (!url) throw new Error('no runtime GLB');
        const res = await fetch(url);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const packed = packGlb(parseGlb(await res.arrayBuffer()));
        for (const w of packed.warnings) console.warn(`[assets] ${id}: ${w}`);
        meshes[id] = packed;
      } catch (e) {
        errors.push(`${id}: ${String(e)}`);
      } finally {
        loaded += 1;
        onProgress?.(loaded, ids.length);
      }
    }),
  );
  for (const e of errors) console.warn(`[assets] ${e}`);
  return { meshes, errors };
}
