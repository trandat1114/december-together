import { describe, expect, it } from 'vitest';
import { addComponent, createQuery, entityIndex, World } from '../../src/engine/ecs/world';
import { registerCoreComponents } from '../../src/engine/ecs/components';
import {
  INSTANCE_FLOATS,
  InstanceBatches,
  RENDERABLE_FLAG_ALWAYS_VISIBLE,
  RENDERABLE_FLAG_INTERIOR,
  extractLights,
  extractRenderables,
} from '../../src/engine/ecs/extract';

describe('render extraction', () => {
  it('groups visible renderables by mesh and preserves tint bit patterns', () => {
    const world = new World(8);
    const stores = registerCoreComponents(world);
    const first = world.create();
    const second = world.create();
    const invisible = world.create();
    const fourth = world.create();

    addComponent(stores.Transform, first, { x: 1, y: 2, z: 3, rotY: 0.1, scale: 1 });
    addComponent(stores.Renderable, first, { mesh: 2, flags: 1, tint: 0x11223344 });
    addComponent(stores.Transform, second, { x: 4, y: 5, z: 6, rotY: 0.2, scale: 2 });
    addComponent(stores.Renderable, second, { mesh: 1, flags: 1, tint: 0xaabbccdd });
    addComponent(stores.Transform, invisible, { x: 7, y: 8, z: 9, scale: 3 });
    addComponent(stores.Renderable, invisible, { mesh: 2, flags: 0, tint: 0x01020304 });
    addComponent(stores.Transform, fourth, { x: 10, y: 11, z: 12, scale: 4 });
    addComponent(stores.Renderable, fourth, { mesh: 2, flags: 1, tint: 0x55667788 });

    const query = createQuery(world, [stores.Transform, stores.Renderable] as const);
    const batches = new InstanceBatches(8, 4);
    const total = extractRenderables(world, stores, query, batches);

    expect(total).toBe(3);
    expect(batches.offset[1]).toBe(0);
    expect(batches.count[1]).toBe(1);
    expect(batches.offset[2]).toBe(1);
    expect(batches.count[2]).toBe(2);
    expect(batches.data[0]).toBe(4);
    expect(batches.data[INSTANCE_FLOATS]).toBe(1);
    expect(batches.data[INSTANCE_FLOATS + 1]).toBe(2);
    expect(batches.data[INSTANCE_FLOATS + 4]).toBe(1);

    const tintView = new Uint32Array(batches.data.buffer);
    expect(tintView[5]).toBe(0xaabbccdd);
    expect(tintView[INSTANCE_FLOATS + 5]).toBe(0x11223344);
    expect(tintView[INSTANCE_FLOATS * 2 + 5]).toBe(0x55667788);
  });

  it('uses the standard Renderable tint default', () => {
    const world = new World(1);
    const stores = registerCoreComponents(world);
    const entity = world.create();
    addComponent(stores.Renderable, entity);
    expect(stores.Renderable.tint[entityIndex(entity)]).toBe(0xffffffff);
  });

  it('culls distant instances while retaining world-scale meshes', () => {
    const world = new World(3);
    const stores = registerCoreComponents(world);
    const near = world.create();
    const far = world.create();
    const worldScale = world.create();

    addComponent(stores.Transform, near, { x: 3, z: 4, scale: 1 });
    addComponent(stores.Renderable, near, { mesh: 0, flags: 1 });
    addComponent(stores.Transform, far, { x: 20, z: 0, scale: 1 });
    addComponent(stores.Renderable, far, { mesh: 0, flags: 1 });
    addComponent(stores.Transform, worldScale, { x: 100, z: 100, scale: 1 });
    addComponent(stores.Renderable, worldScale, { mesh: 0, flags: 1 | RENDERABLE_FLAG_ALWAYS_VISIBLE });

    const query = createQuery(world, [stores.Transform, stores.Renderable] as const);
    const batches = new InstanceBatches(3, 1);

    expect(extractRenderables(world, stores, query, batches, 0, 0, 5)).toBe(2);
    expect(batches.count[0]).toBe(2);
    expect(batches.data[0]).toBe(3);
    expect(batches.data[INSTANCE_FLOATS]).toBe(100);
  });

  it('keeps the interior render layer isolated from the village layer', () => {
    const world = new World(2);
    const stores = registerCoreComponents(world);
    const village = world.create();
    const room = world.create();
    addComponent(stores.Transform, village, { x: 0, z: 0, scale: 1 });
    addComponent(stores.Renderable, village, { mesh: 0, flags: 1 });
    addComponent(stores.Transform, room, { x: 0, z: 0, scale: 1 });
    addComponent(stores.Renderable, room, { mesh: 1, flags: 1 | RENDERABLE_FLAG_INTERIOR });
    const query = createQuery(world, [stores.Transform, stores.Renderable] as const);
    const batches = new InstanceBatches(2, 2);

    expect(extractRenderables(world, stores, query, batches)).toBe(1);
    expect(batches.count[0]).toBe(1);
    expect(extractRenderables(world, stores, query, batches, 0, 0, Number.POSITIVE_INFINITY, true)).toBe(1);
    expect(batches.count[1]).toBe(1);
  });

  it('extracts capped point lights with intensity and offset', () => {
    const world = new World(3);
    const stores = registerCoreComponents(world);
    const entity = world.create();
    addComponent(stores.Transform, entity, { x: 1, y: 2, z: 3 });
    addComponent(stores.Light, entity, {
      r: 0.5,
      g: 0.25,
      b: 1,
      intensity: 4,
      radius: 6,
      offsetY: 0.75,
    });
    const query = createQuery(world, [stores.Transform, stores.Light] as const);
    const out = new Float32Array(16);

    expect(extractLights(stores, query, out, 1)).toBe(1);
    expect(Array.from(out.slice(0, 8))).toEqual([1, 2.75, 3, 6, 2, 1, 4, 0]);
  });

  it('extracts 100k Transform and Renderable entities correctly', { timeout: 20_000 }, () => {
    const entityCount = 100_000;
    const world = new World(entityCount);
    const stores = registerCoreComponents(world);
    for (let i = 0; i < entityCount; i += 1) {
      const entity = world.create();
      addComponent(stores.Transform, entity, { x: i, scale: 1 });
      addComponent(stores.Renderable, entity, { mesh: i % 8, flags: 1 });
    }

    const query = createQuery(world, [stores.Transform, stores.Renderable] as const);
    const batches = new InstanceBatches(entityCount, 8);
    const start = performance.now();
    const extracted = extractRenderables(world, stores, query, batches);
    const elapsed = performance.now() - start;
    console.log(`100k extraction: ${elapsed.toFixed(2)} ms`);

    expect(extracted).toBe(entityCount);
    let counted = 0;
    for (let mesh = 0; mesh < 8; mesh += 1) {
      counted += batches.count[mesh]!;
    }
    expect(counted).toBe(entityCount);
    expect(batches.data[0]).toBe(0);
    expect(batches.data[(entityCount - 1) * INSTANCE_FLOATS]).toBe(entityCount - 1);
  });
});
