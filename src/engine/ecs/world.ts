export type Entity = number;

export const ENTITY_INDEX_BITS = 20;
export const ENTITY_GENERATION_BITS = 12;
export const ENTITY_INDEX_MASK = (1 << ENTITY_INDEX_BITS) - 1;
export const ENTITY_GENERATION_MASK = (1 << ENTITY_GENERATION_BITS) - 1;
export const MAX_ENTITIES = 1 << ENTITY_INDEX_BITS;

export type ComponentFieldType = 'f32' | 'u32' | 'u16' | 'u8' | 'i32';
export type ComponentSchema = Readonly<Record<string, ComponentFieldType>>;
export type NumericArray = Float32Array | Uint32Array | Uint16Array | Uint8Array | Int32Array;

type ArrayForField<T extends ComponentFieldType> =
  T extends 'f32' ? Float32Array :
  T extends 'u32' ? Uint32Array :
  T extends 'u16' ? Uint16Array :
  T extends 'u8' ? Uint8Array :
  Int32Array;

type ArraysForSchema<S extends ComponentSchema> = {
  -readonly [K in keyof S]: ArrayForField<S[K]>;
};

export type ComponentValues<S extends ComponentSchema> = Partial<{
  [K in keyof S]: number;
}>;

export interface ComponentStoreBase {
  readonly world: World;
  readonly name: string;
  readonly capacity: number;
  readonly dense: Uint32Array;
  readonly sparse: Uint32Array;
  count: number;
  version: number;
  readonly dirty: Uint8Array;
  removeIndex(index: number): void;
}

export type ComponentStore<S extends ComponentSchema = ComponentSchema> =
  ComponentStoreBase & ArraysForSchema<S> & {
    readonly schema: S;
    readonly defaults: ComponentValues<S>;
  };

export interface Query<S extends readonly ComponentStoreBase[] = readonly ComponentStoreBase[]> {
  readonly world: World;
  readonly stores: S;
  readonly entities: Uint32Array;
  readonly versions: Float64Array;
  count: number;
}

function makeFieldArray(type: ComponentFieldType, capacity: number): NumericArray {
  switch (type) {
    case 'f32':
      return new Float32Array(capacity);
    case 'u32':
      return new Uint32Array(capacity);
    case 'u16':
      return new Uint16Array(capacity);
    case 'u8':
      return new Uint8Array(capacity);
    case 'i32':
      return new Int32Array(capacity);
  }
}

export function entityIndex(entity: Entity): number {
  return (entity >>> 0) & ENTITY_INDEX_MASK;
}

export function entityGeneration(entity: Entity): number {
  return (entity >>> ENTITY_INDEX_BITS) & ENTITY_GENERATION_MASK;
}

function hasIndex(store: ComponentStoreBase, index: number): boolean {
  const slot = store.sparse[index];
  return slot !== undefined && slot < store.count && store.dense[slot] === index;
}

function removeIndexFromStore(store: ComponentStoreBase, index: number): void {
  const slot = store.sparse[index];
  if (slot === undefined || slot >= store.count || store.dense[slot] !== index) {
    return;
  }

  const lastSlot = store.count - 1;
  const lastIndex = store.dense[lastSlot];
  if (lastIndex === undefined) {
    return;
  }

  if (slot !== lastSlot) {
    store.dense[slot] = lastIndex;
    store.sparse[lastIndex] = slot;
    store.dirty[lastIndex] = 1;
  }
  store.count = lastSlot;
  store.sparse[index] = store.capacity;
  store.dirty[index] = 1;
  store.version += 1;
}

function ensureStoreWorld(store: ComponentStoreBase, entity: Entity, action: string): number {
  if (!store.world.isAlive(entity)) {
    throw new Error(`Cannot ${action} component '${store.name}' for stale or dead entity ${entity >>> 0}.`);
  }
  return entityIndex(entity);
}

function resetFields<S extends ComponentSchema>(store: ComponentStore<S>, index: number): void {
  for (const key of Object.keys(store.schema) as Array<keyof S>) {
    const field = store[key];
    field[index] = 0;
    const defaultValue = store.defaults[key];
    if (defaultValue !== undefined) {
      field[index] = defaultValue;
    }
  }
}

function assignValues<S extends ComponentSchema>(
  store: ComponentStore<S>,
  index: number,
  values: ComponentValues<S> | undefined,
): void {
  if (values === undefined) {
    return;
  }
  for (const key of Object.keys(values) as Array<keyof S>) {
    const value = values[key];
    if (value !== undefined) {
      store[key][index] = value;
    }
  }
}

export class World {
  readonly capacity: number;
  readonly alive: Uint8Array;
  readonly generations: Uint16Array;

  private readonly free: Uint32Array;
  private freeCount: number;
  private readonly deferred: Uint32Array;
  private deferredCount = 0;
  private readonly deferredFlags: Uint8Array;
  private readonly stores: ComponentStoreBase[] = [];
  private aliveEntities = 0;

  constructor(capacity: number) {
    if (!Number.isInteger(capacity) || capacity <= 0 || capacity > MAX_ENTITIES) {
      throw new Error(`World capacity must be an integer between 1 and ${MAX_ENTITIES}.`);
    }

    this.capacity = capacity;
    this.alive = new Uint8Array(capacity);
    this.generations = new Uint16Array(capacity);
    this.free = new Uint32Array(capacity);
    this.deferred = new Uint32Array(capacity);
    this.deferredFlags = new Uint8Array(capacity);
    this.freeCount = capacity;

    for (let index = 0; index < capacity; index += 1) {
      this.free[index] = capacity - 1 - index;
    }
  }

  create(): Entity {
    if (this.freeCount === 0) {
      throw new Error(`World capacity exhausted: no free entity slots remain (capacity ${this.capacity}).`);
    }

    const index = this.free[--this.freeCount];
    if (index === undefined) {
      throw new Error('World free-list corrupted.');
    }
    const generation = this.generations[index];
    if (generation === undefined) {
      throw new Error('World generation table corrupted.');
    }
    this.alive[index] = 1;
    this.aliveEntities += 1;
    return ((generation * (1 << ENTITY_INDEX_BITS)) + index) >>> 0;
  }

  isAlive(entity: Entity): boolean {
    if (!Number.isInteger(entity) || entity < 0 || entity > 0xffffffff) {
      return false;
    }
    const handle = entity >>> 0;
    const index = entityIndex(handle);
    return index < this.capacity && this.alive[index] === 1 && this.generations[index] === entityGeneration(handle);
  }

  destroy(entity: Entity): void {
    if (!this.isAlive(entity)) {
      return;
    }

    const index = entityIndex(entity);
    for (const store of this.stores) {
      store.removeIndex(index);
    }

    this.alive[index] = 0;
    const generation = this.generations[index];
    if (generation === undefined) {
      throw new Error('World generation table corrupted.');
    }
    this.generations[index] = (generation + 1) & ENTITY_GENERATION_MASK;
    this.deferredFlags[index] = 0;
    this.free[this.freeCount++] = index;
    this.aliveEntities -= 1;
  }

  destroyDeferred(entity: Entity): void {
    if (!this.isAlive(entity)) {
      return;
    }

    const index = entityIndex(entity);
    if (this.deferredFlags[index] === 1) {
      return;
    }
    this.deferredFlags[index] = 1;
    this.deferred[this.deferredCount++] = entity >>> 0;
  }

  flush(): void {
    for (let i = 0; i < this.deferredCount; i += 1) {
      const entity = this.deferred[i];
      if (entity !== undefined) {
        this.deferredFlags[entityIndex(entity)] = 0;
        this.destroy(entity);
      }
    }
    this.deferredCount = 0;
  }

  registerStore(store: ComponentStoreBase): void {
    if (store.world !== this) {
      throw new Error(`Cannot register component '${store.name}' with a different world.`);
    }
    this.stores.push(store);
  }

  get aliveCount(): number {
    return this.aliveEntities;
  }
}

export function defineComponent<S extends ComponentSchema>(
  world: World,
  name: string,
  schema: S,
  defaults: ComponentValues<S> = {},
): ComponentStore<S> {
  const dense = new Uint32Array(world.capacity);
  const sparse = new Uint32Array(world.capacity);
  sparse.fill(world.capacity);
  const dirty = new Uint8Array(world.capacity);
  const fields = {} as ArraysForSchema<S>;

  for (const key of Object.keys(schema) as Array<keyof S>) {
    fields[key] = makeFieldArray(schema[key]!, world.capacity) as ArraysForSchema<S>[typeof key];
  }

  let store!: ComponentStore<S>;
  const base: ComponentStoreBase & { readonly schema: S; readonly defaults: ComponentValues<S> } = {
    world,
    name,
    capacity: world.capacity,
    dense,
    sparse,
    count: 0,
    version: 0,
    dirty,
    schema,
    defaults,
    removeIndex: (index: number) => removeIndexFromStore(store, index),
  };

  store = Object.assign(base, fields) as ComponentStore<S>;
  world.registerStore(store);
  return store;
}

export function hasComponent<S extends ComponentSchema>(store: ComponentStore<S>, entity: Entity): boolean {
  if (!store.world.isAlive(entity)) {
    return false;
  }
  return hasIndex(store, entityIndex(entity));
}

export function addComponent<S extends ComponentSchema>(
  store: ComponentStore<S>,
  entity: Entity,
  values?: ComponentValues<S>,
): ComponentStore<S> {
  const index = ensureStoreWorld(store, entity, 'add');
  if (hasIndex(store, index)) {
    assignValues(store, index, values);
    if (values !== undefined) {
      store.dirty[index] = 1;
      store.version += 1;
    }
    return store;
  }

  resetFields(store, index);
  store.dense[store.count] = index;
  store.sparse[index] = store.count;
  store.count += 1;
  store.dirty[index] = 1;
  store.version += 1;
  assignValues(store, index, values);
  return store;
}

export function getComponent<S extends ComponentSchema>(store: ComponentStore<S>, entity: Entity): ComponentStore<S> {
  const index = ensureStoreWorld(store, entity, 'get');
  if (!hasIndex(store, index)) {
    throw new Error(`Entity ${entity >>> 0} does not have component '${store.name}'.`);
  }
  return store;
}

export function removeComponent<S extends ComponentSchema>(store: ComponentStore<S>, entity: Entity): void {
  const index = ensureStoreWorld(store, entity, 'remove');
  removeIndexFromStore(store, index);
}

export function markChanged<S extends ComponentSchema>(store: ComponentStore<S>, entity: Entity): void {
  const index = ensureStoreWorld(store, entity, 'mark changed');
  if (!hasIndex(store, index)) {
    throw new Error(`Entity ${entity >>> 0} does not have component '${store.name}'.`);
  }
  store.dirty[index] = 1;
  store.version += 1;
}

export function createQuery<T extends readonly ComponentStoreBase[]>(world: World, stores: T): Query<T> {
  for (const store of stores) {
    if (store.world !== world) {
      throw new Error(`Query component '${store.name}' belongs to a different world.`);
    }
  }

  const versions = new Float64Array(stores.length);
  versions.fill(-1);
  return {
    world,
    stores,
    entities: new Uint32Array(world.capacity),
    versions,
    count: 0,
  };
}

export function updateQuery<T extends readonly ComponentStoreBase[]>(query: Query<T>): void {
  let changed = false;
  for (let i = 0; i < query.stores.length; i += 1) {
    const store = query.stores[i];
    if (store !== undefined && query.versions[i] !== store.version) {
      changed = true;
      break;
    }
  }
  if (!changed) {
    return;
  }

  if (query.stores.length === 0) {
    query.count = 0;
  } else {
    let smallest = query.stores[0];
    if (smallest === undefined) {
      query.count = 0;
    } else {
      for (let i = 1; i < query.stores.length; i += 1) {
        const store = query.stores[i];
        if (store !== undefined && store.count < smallest.count) {
          smallest = store;
        }
      }

      let resultCount = 0;
      for (let i = 0; i < smallest.count; i += 1) {
        const index = smallest.dense[i];
        if (index === undefined) {
          continue;
        }
        let matches = true;
        for (let storeIndex = 0; storeIndex < query.stores.length; storeIndex += 1) {
          const store = query.stores[storeIndex];
          if (store !== undefined && !hasIndex(store, index)) {
            matches = false;
            break;
          }
        }
        if (matches) {
          query.entities[resultCount++] = index;
        }
      }
      query.count = resultCount;
    }
  }

  for (let i = 0; i < query.stores.length; i += 1) {
    const store = query.stores[i];
    if (store !== undefined) {
      query.versions[i] = store.version;
    }
  }
}
