import { updateQuery } from './world';
import type { ComponentStoreBase, Query, World } from './world';
import type { CoreComponents, LightStore, RenderableStore, SwayStore, TransformStore } from './components';

function storeHasIndex(store: ComponentStoreBase, index: number): boolean {
  const slot = store.sparse[index]!;
  return slot < store.count && store.dense[slot] === index;
}

export const INSTANCE_FLOATS = 8;
/** Renderable flag bit reserved for world-scale meshes that must survive local distance culling. */
export const RENDERABLE_FLAG_ALWAYS_VISIBLE = 1 << 2;
/** Renderable flag bit for meshes that only render while the interior camera is active. */
export const RENDERABLE_FLAG_INTERIOR = 1 << 3;

const tintBits = new Uint32Array(1);
const tintFloats = new Float32Array(tintBits.buffer);

export interface UppercaseRenderStores {
  readonly Transform: TransformStore;
  readonly Renderable: RenderableStore;
}

export interface LowercaseRenderStores {
  readonly transform: TransformStore;
  readonly renderable: RenderableStore;
}

export type RenderStores = UppercaseRenderStores | LowercaseRenderStores;

export interface UppercaseLightStores {
  readonly Transform: TransformStore;
  readonly Light: LightStore;
}

export interface LowercaseLightStores {
  readonly transform: TransformStore;
  readonly light: LightStore;
}

export type LightStores = UppercaseLightStores | LowercaseLightStores;

export class InstanceBatches {
  readonly maxInstances: number;
  readonly maxMeshes: number;
  readonly data: Float32Array;
  readonly instances: Float32Array;
  readonly offset: Uint32Array;
  readonly count: Uint32Array;

  constructor(maxInstances: number, maxMeshes: number) {
    if (!Number.isInteger(maxInstances) || maxInstances < 0) {
      throw new Error('InstanceBatches maxInstances must be a non-negative integer.');
    }
    if (!Number.isInteger(maxMeshes) || maxMeshes < 0) {
      throw new Error('InstanceBatches maxMeshes must be a non-negative integer.');
    }

    this.maxInstances = maxInstances;
    this.maxMeshes = maxMeshes;
    this.data = new Float32Array(maxInstances * INSTANCE_FLOATS);
    this.instances = this.data;
    this.offset = new Uint32Array(maxMeshes);
    this.count = new Uint32Array(maxMeshes);
  }
}

function ensureQueryWorld(world: World, query: Query<readonly ComponentStoreBase[]>): void {
  if (query.world !== world) {
    throw new Error('Render extraction query belongs to a different world.');
  }
}

export function extractRenderables(
  world: World,
  stores: RenderStores | CoreComponents,
  query: Query<readonly ComponentStoreBase[]>,
  batches: InstanceBatches,
  cullCenterX = 0,
  cullCenterZ = 0,
  cullRadius = Number.POSITIVE_INFINITY,
  interiorOnly = false,
): number {
  ensureQueryWorld(world, query);
  updateQuery(query);

  const transform = 'Transform' in stores ? stores.Transform : stores.transform;
  const renderable: RenderableStore = 'Renderable' in stores ? stores.Renderable : stores.renderable;
  const useCulling = Number.isFinite(cullRadius) && cullRadius > 0;
  const cullRadiusSquared = cullRadius * cullRadius;
  // Optional idle sway (foliage): amplitude -> slot 6, phase -> slot 7 (read by the mesh vertex shader).
  const sway: SwayStore | undefined = 'Sway' in stores ? stores.Sway : undefined;
  batches.offset.fill(0);
  batches.count.fill(0);

  let total = 0;
  for (let i = 0; i < query.count; i += 1) {
    const index = query.entities[i];
    if (
      index === undefined ||
      (renderable.flags[index]! & 1) === 0 ||
      (((renderable.flags[index]! & RENDERABLE_FLAG_INTERIOR) !== 0) !== interiorOnly) ||
      (useCulling && (renderable.flags[index]! & RENDERABLE_FLAG_ALWAYS_VISIBLE) === 0 &&
        (transform.x[index]! - cullCenterX) ** 2 + (transform.z[index]! - cullCenterZ) ** 2 > cullRadiusSquared)
    ) {
      continue;
    }
    const mesh = renderable.mesh[index];
    if (mesh === undefined || mesh >= batches.maxMeshes) {
      throw new Error(`Renderable mesh ${mesh ?? -1} exceeds InstanceBatches maxMeshes ${batches.maxMeshes}.`);
    }
    batches.count[mesh] = batches.count[mesh]! + 1;
    total += 1;
  }

  if (total > batches.maxInstances) {
    throw new Error(`Renderable extraction needs ${total} instances, but the batch capacity is ${batches.maxInstances}.`);
  }

  let start = 0;
  for (let mesh = 0; mesh < batches.maxMeshes; mesh += 1) {
    const meshCount = batches.count[mesh]!;
    batches.offset[mesh] = start;
    batches.count[mesh] = start;
    start += meshCount;
  }

  for (let i = 0; i < query.count; i += 1) {
    const index = query.entities[i];
    if (
      index === undefined ||
      (renderable.flags[index]! & 1) === 0 ||
      (((renderable.flags[index]! & RENDERABLE_FLAG_INTERIOR) !== 0) !== interiorOnly) ||
      (useCulling && (renderable.flags[index]! & RENDERABLE_FLAG_ALWAYS_VISIBLE) === 0 &&
        (transform.x[index]! - cullCenterX) ** 2 + (transform.z[index]! - cullCenterZ) ** 2 > cullRadiusSquared)
    ) {
      continue;
    }

    const mesh = renderable.mesh[index];
    if (mesh === undefined) {
      continue;
    }
    const instanceIndex = batches.count[mesh]!;
    const base = instanceIndex * INSTANCE_FLOATS;
    batches.count[mesh] = instanceIndex + 1;
    batches.data[base] = transform.x[index]!;
    batches.data[base + 1] = transform.y[index]!;
    batches.data[base + 2] = transform.z[index]!;
    batches.data[base + 3] = transform.rotY[index]!;
    batches.data[base + 4] = transform.scale[index]!;
    tintBits[0] = renderable.tint[index]!;
    batches.data[base + 5] = tintFloats[0]!;
    if (sway !== undefined && storeHasIndex(sway, index)) {
      batches.data[base + 6] = sway.amplitude[index]!;
      batches.data[base + 7] = sway.phase[index]!;
    } else {
      batches.data[base + 6] = 0;
      batches.data[base + 7] = 0;
    }
  }

  for (let mesh = 0; mesh < batches.maxMeshes; mesh += 1) {
    batches.count[mesh] = batches.count[mesh]! - batches.offset[mesh]!;
  }

  return total;
}

export function extractLights(
  stores: LightStores | CoreComponents,
  query: Query<readonly ComponentStoreBase[]>,
  out: Float32Array,
  max: number,
): number {
  if (!Number.isInteger(max) || max < 0) {
    throw new Error('Light extraction max must be a non-negative integer.');
  }
  updateQuery(query);

  const transform = 'Transform' in stores ? stores.Transform : stores.transform;
  const light = 'Light' in stores ? stores.Light : stores.light;
  const limit = Math.min(max, Math.floor(out.length / INSTANCE_FLOATS));
  let count = 0;

  for (let i = 0; i < query.count && count < limit; i += 1) {
    const index = query.entities[i];
    if (index === undefined) {
      continue;
    }
    const base = count * INSTANCE_FLOATS;
    const intensity = light.intensity[index]!;
    out[base] = transform.x[index]!;
    out[base + 1] = transform.y[index]! + light.offsetY[index]!;
    out[base + 2] = transform.z[index]!;
    out[base + 3] = light.radius[index]!;
    out[base + 4] = light.r[index]! * intensity;
    out[base + 5] = light.g[index]! * intensity;
    out[base + 6] = light.b[index]! * intensity;
    out[base + 7] = 0;
    count += 1;
  }

  return count;
}
