import { describe, expect, it } from 'vitest';
import {
  World,
  addComponent,
  createQuery,
  defineComponent,
  entityGeneration,
  entityIndex,
  getComponent,
  hasComponent,
  markChanged,
  removeComponent,
  updateQuery,
} from '../../src/engine/ecs/world';

const schema = { value: 'i32' } as const;

function nextRandom(state: { value: number }): number {
  state.value = (state.value * 1664525 + 1013904223) >>> 0;
  return state.value / 0x100000000;
}

describe('World and typed-array ECS', () => {
  it('reuses indices with a new generation and rejects stale handles', () => {
    const world = new World(2);
    const store = defineComponent(world, 'Test', schema);
    const first = world.create();
    addComponent(store, first, { value: 7 });
    world.destroy(first);

    const replacement = world.create();
    expect(entityIndex(replacement)).toBe(entityIndex(first));
    expect(entityGeneration(replacement)).toBe((entityGeneration(first) + 1) & 0xfff);
    expect(world.isAlive(first)).toBe(false);
    expect(world.isAlive(replacement)).toBe(true);
    expect(hasComponent(store, first)).toBe(false);
    expect(() => addComponent(store, first)).toThrow(/stale or dead/);
    expect(() => getComponent(store, first)).toThrow(/stale or dead/);
  });

  it('throws a clear error when capacity is exhausted', () => {
    const world = new World(1);
    world.create();
    expect(() => world.create()).toThrow(/capacity exhausted/);
  });

  it('applies deferred destruction only at flush', () => {
    const world = new World(2);
    const store = defineComponent(world, 'Test', schema);
    const entity = world.create();
    addComponent(store, entity, { value: 10 });

    world.destroyDeferred(entity);
    expect(world.isAlive(entity)).toBe(true);
    expect(hasComponent(store, entity)).toBe(true);
    expect(world.aliveCount).toBe(1);

    world.flush();
    expect(world.isAlive(entity)).toBe(false);
    expect(hasComponent(store, entity)).toBe(false);
    expect(store.count).toBe(0);
    expect(world.aliveCount).toBe(0);
  });

  it('keeps sparse and dense membership consistent through 10k fixed-seed operations', () => {
    const capacity = 64;
    const world = new World(capacity);
    const store = defineComponent(world, 'Test', schema);
    const active: number[] = [];
    const activeSlot = new Map<number, number>();
    const reference = new Map<number, number>();
    const random = { value: 0xdec0de };

    const chooseEntity = (): number | undefined => {
      if (active.length === 0) {
        return undefined;
      }
      return active[Math.floor(nextRandom(random) * active.length)];
    };

    const removeActive = (entity: number): void => {
      const slot = activeSlot.get(entity);
      if (slot === undefined) {
        return;
      }
      const last = active.pop();
      if (last !== undefined && slot < active.length) {
        active[slot] = last;
        activeSlot.set(last, slot);
      }
      activeSlot.delete(entity);
    };

    for (let operation = 0; operation < 10_000; operation += 1) {
      const action = nextRandom(random);
      if (action < 0.2 && active.length < capacity) {
        const entity = world.create();
        activeSlot.set(entity, active.length);
        active.push(entity);
      } else if (action < 0.42) {
        const entity = chooseEntity();
        if (entity !== undefined) {
          reference.delete(entityIndex(entity));
          world.destroy(entity);
          removeActive(entity);
        }
      } else if (action < 0.72) {
        const entity = chooseEntity();
        if (entity !== undefined) {
          const value = operation;
          addComponent(store, entity, { value });
          reference.set(entityIndex(entity), value);
        }
      } else if (action < 0.94) {
        const entity = chooseEntity();
        if (entity !== undefined) {
          removeComponent(store, entity);
          reference.delete(entityIndex(entity));
        }
      } else {
        const entity = chooseEntity();
        if (entity !== undefined && reference.has(entityIndex(entity))) {
          markChanged(store, entity);
        }
      }

      expect(store.count).toBe(reference.size);
      const seen = new Set<number>();
      for (let denseSlot = 0; denseSlot < store.count; denseSlot += 1) {
        const index = store.dense[denseSlot];
        expect(index).toBeDefined();
        if (index === undefined) {
          continue;
        }
        expect(seen.has(index)).toBe(false);
        seen.add(index);
        expect(reference.has(index)).toBe(true);
        expect(store.sparse[index]).toBe(denseSlot);
        expect(store.value[index]).toBe(reference.get(index));
      }
      expect(seen.size).toBe(reference.size);
      for (const [index] of reference) {
        const denseSlot = store.sparse[index];
        expect(denseSlot).toBeDefined();
        expect(store.dense[denseSlot!]).toBe(index);
      }
    }
    // about 4 s alone; the scene-building tests (world overlap, walk graph) run beside it and slow it past 5 s
  }, 20_000);

  it('invalidates a query only when an included store version changes', () => {
    const world = new World(4);
    const firstStore = defineComponent(world, 'First', schema);
    const secondStore = defineComponent(world, 'Second', schema);
    const entity = world.create();
    addComponent(firstStore, entity);
    addComponent(secondStore, entity);
    const query = createQuery(world, [firstStore, secondStore] as const);

    updateQuery(query);
    expect(query.count).toBe(1);
    const entitiesBuffer = query.entities;
    query.entities[3] = 99;
    updateQuery(query);
    expect(query.entities).toBe(entitiesBuffer);
    expect(query.entities[3]).toBe(99);

    markChanged(firstStore, entity);
    updateQuery(query);
    expect(query.count).toBe(1);
    expect(query.entities[0]).toBe(entityIndex(entity));

    removeComponent(secondStore, entity);
    updateQuery(query);
    expect(query.count).toBe(0);
  });
});
