/**
 * Small, local-only interior design model.
 *
 * The first interior slice deliberately stays data-oriented: the HUD can render the same room on every
 * supported device, while the design remains ready to move into a 3D interior renderer later.
 */

export const INTERIOR_STORAGE_KEY = 'dt.interiors.v1';
export const INTERIOR_VERSION = 1 as const;
export const ROOM_SIZE = { width: 10, height: 7 } as const;

export type FurnitureKind = 'fireplace' | 'rug' | 'table' | 'armchair' | 'tree' | 'bed' | 'bookshelf' | 'lamp';

export interface FurnitureDefinition {
  readonly kind: FurnitureKind;
  readonly label: string;
  readonly width: number;
  readonly height: number;
  readonly accent: 'amber' | 'cranberry' | 'pine' | 'wood' | 'snow' | 'brass';
}

export interface FurnitureItem {
  readonly id: string;
  readonly kind: FurnitureKind;
  readonly x: number;
  readonly y: number;
  /** Quarter turns clockwise. */
  readonly rotation: 0 | 1 | 2 | 3;
}

export interface InteriorDesign {
  readonly version: typeof INTERIOR_VERSION;
  readonly items: readonly FurnitureItem[];
}

/** Render-facing snapshot shared by the HUD and the 3D room layer. */
export interface InteriorRenderState {
  readonly mode: 'play' | 'decorate';
  readonly design: InteriorDesign;
  readonly selectedItemId: string | null;
  readonly selection: FurnitureKind;
}

export interface HouseIdentity {
  readonly id: string;
  readonly island: string;
  readonly x: number;
  readonly z: number;
}

/** Stable local key so two cottages using the same asset keep separate interiors. */
export function interiorHouseKey(house: HouseIdentity): string {
  return `${house.island}:${house.id}:${house.x.toFixed(2)}:${house.z.toFixed(2)}`;
}

const DEFINITIONS: readonly FurnitureDefinition[] = [
  { kind: 'fireplace', label: 'Lò sưởi', width: 1.35, height: 0.65, accent: 'amber' },
  { kind: 'rug', label: 'Thảm len', width: 3.15, height: 2.05, accent: 'cranberry' },
  { kind: 'table', label: 'Bàn trà', width: 1.55, height: 1.15, accent: 'wood' },
  { kind: 'armchair', label: 'Ghế bành', width: 1.15, height: 1.1, accent: 'pine' },
  { kind: 'tree', label: 'Cây thông', width: 1.25, height: 1.25, accent: 'pine' },
  { kind: 'bed', label: 'Giường nhỏ', width: 2.35, height: 1.35, accent: 'snow' },
  { kind: 'bookshelf', label: 'Kệ sách', width: 1.85, height: 0.6, accent: 'wood' },
  { kind: 'lamp', label: 'Đèn bàn', width: 0.7, height: 0.7, accent: 'brass' },
];

const definitionMap = new Map(DEFINITIONS.map((definition) => [definition.kind, definition]));

export function furnitureDefinitions(): readonly FurnitureDefinition[] {
  return DEFINITIONS;
}

export function furnitureDefinition(kind: FurnitureKind): FurnitureDefinition {
  return definitionMap.get(kind) ?? DEFINITIONS[0]!;
}

function cloneDesign(design: InteriorDesign): InteriorDesign {
  return { version: INTERIOR_VERSION, items: design.items.map((item) => ({ ...item })) };
}

function defaultDesign(): InteriorDesign {
  return {
    version: INTERIOR_VERSION,
    items: [
      { id: 'fireplace-1', kind: 'fireplace', x: 2.05, y: 0.65, rotation: 0 },
      { id: 'bookshelf-1', kind: 'bookshelf', x: 7.75, y: 0.52, rotation: 0 },
      { id: 'rug-1', kind: 'rug', x: 5.05, y: 3.5, rotation: 0 },
      { id: 'table-1', kind: 'table', x: 5.05, y: 3.55, rotation: 0 },
      { id: 'armchair-1', kind: 'armchair', x: 3.15, y: 4.65, rotation: 1 },
      { id: 'tree-1', kind: 'tree', x: 8.4, y: 5.55, rotation: 0 },
    ],
  };
}

function storageOrNull(): Storage | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch {
    return null;
  }
}

function isFurnitureKind(value: unknown): value is FurnitureKind {
  return typeof value === 'string' && definitionMap.has(value as FurnitureKind);
}

function quarterTurn(value: unknown): 0 | 1 | 2 | 3 {
  const n = typeof value === 'number' && Number.isFinite(value) ? Math.round(value) : 0;
  return ((n % 4) + 4) % 4 as 0 | 1 | 2 | 3;
}

function itemFromUnknown(value: unknown, index: number): FurnitureItem | null {
  if (typeof value !== 'object' || value === null) return null;
  const raw = value as Partial<Record<keyof FurnitureItem, unknown>>;
  if (!isFurnitureKind(raw.kind)) return null;
  if (typeof raw.x !== 'number' || !Number.isFinite(raw.x) || typeof raw.y !== 'number' || !Number.isFinite(raw.y)) return null;
  const id = typeof raw.id === 'string' && /^[a-z0-9-]{1,48}$/i.test(raw.id) ? raw.id : `${raw.kind}-${index + 1}`;
  return {
    id,
    kind: raw.kind,
    x: Math.min(ROOM_SIZE.width, Math.max(0, raw.x)),
    y: Math.min(ROOM_SIZE.height, Math.max(0, raw.y)),
    rotation: quarterTurn(raw.rotation),
  };
}

function designFromUnknown(value: unknown): InteriorDesign | null {
  if (typeof value !== 'object' || value === null) return null;
  const raw = value as { version?: unknown; items?: unknown };
  if (raw.version !== INTERIOR_VERSION || !Array.isArray(raw.items)) return null;
  const items = raw.items.slice(0, 32).map(itemFromUnknown).filter((item): item is FurnitureItem => item !== null);
  return { version: INTERIOR_VERSION, items };
}

export function furnitureFootprint(item: Pick<FurnitureItem, 'kind' | 'rotation'>): { width: number; height: number } {
  const definition = furnitureDefinition(item.kind);
  return item.rotation % 2 === 0
    ? { width: definition.width, height: definition.height }
    : { width: definition.height, height: definition.width };
}

function overlaps(a: FurnitureItem, b: FurnitureItem): boolean {
  if (a.kind === 'rug' || b.kind === 'rug') return false;
  const af = furnitureFootprint(a);
  const bf = furnitureFootprint(b);
  return Math.abs(a.x - b.x) < (af.width + bf.width) / 2 + 0.08 && Math.abs(a.y - b.y) < (af.height + bf.height) / 2 + 0.08;
}

function insideRoom(item: FurnitureItem): boolean {
  const f = furnitureFootprint(item);
  return item.x >= f.width / 2 + 0.18 && item.x <= ROOM_SIZE.width - f.width / 2 - 0.18 && item.y >= f.height / 2 + 0.18 && item.y <= ROOM_SIZE.height - f.height / 2 - 0.18;
}

/** Versioned local store for one design per house. It never sends house data over the network. */
export class InteriorStore {
  private readonly designs = new Map<string, InteriorDesign>();

  constructor(private readonly storage: Storage | null = storageOrNull()) {}

  get(houseKey: string): InteriorDesign {
    const cached = this.designs.get(houseKey);
    if (cached) return cloneDesign(cached);
    const loaded = this.read(houseKey) ?? defaultDesign();
    this.commit(houseKey, loaded);
    return cloneDesign(loaded);
  }

  place(houseKey: string, kind: FurnitureKind, x: number, y: number, rotation: 0 | 1 | 2 | 3 = 0): FurnitureItem | null {
    const design = this.get(houseKey);
    const item: FurnitureItem = {
      id: this.nextId(design.items, kind),
      kind,
      x: Number.isFinite(x) ? x : 0,
      y: Number.isFinite(y) ? y : 0,
      rotation: quarterTurn(rotation),
    };
    if (!insideRoom(item) || design.items.some((existing) => overlaps(item, existing))) return null;
    const next = { version: INTERIOR_VERSION, items: [...design.items, item] };
    this.commit(houseKey, next);
    return { ...item };
  }

  rotate(houseKey: string, itemId: string): boolean {
    const design = this.get(houseKey);
    const index = design.items.findIndex((item) => item.id === itemId);
    if (index < 0) return false;
    const item = design.items[index]!;
    const nextItem: FurnitureItem = { ...item, rotation: ((item.rotation + 1) % 4) as 0 | 1 | 2 | 3 };
    if (!insideRoom(nextItem) || design.items.some((existing, candidate) => candidate !== index && overlaps(nextItem, existing))) return false;
    const items = design.items.slice();
    items[index] = nextItem;
    this.commit(houseKey, { version: INTERIOR_VERSION, items });
    return true;
  }

  remove(houseKey: string, itemId: string): boolean {
    const design = this.get(houseKey);
    const items = design.items.filter((item) => item.id !== itemId);
    if (items.length === design.items.length) return false;
    this.commit(houseKey, { version: INTERIOR_VERSION, items });
    return true;
  }

  itemAt(houseKey: string, x: number, y: number): FurnitureItem | null {
    const items = this.get(houseKey).items;
    for (let index = items.length - 1; index >= 0; index -= 1) {
      const item = items[index]!;
      const f = furnitureFootprint(item);
      if (Math.abs(item.x - x) <= f.width / 2 && Math.abs(item.y - y) <= f.height / 2) return item;
    }
    return null;
  }

  reset(houseKey: string): InteriorDesign {
    const next = defaultDesign();
    this.commit(houseKey, next);
    return cloneDesign(next);
  }

  private nextId(items: readonly FurnitureItem[], kind: FurnitureKind): string {
    let n = 1;
    while (items.some((item) => item.id === `${kind}-${n}`)) n += 1;
    return `${kind}-${n}`;
  }

  private read(houseKey: string): InteriorDesign | null {
    if (!this.storage) return null;
    try {
      const raw = this.storage.getItem(INTERIOR_STORAGE_KEY);
      if (!raw) return null;
      const all = JSON.parse(raw) as unknown;
      if (typeof all !== 'object' || all === null) return null;
      const value = (all as Record<string, unknown>)[houseKey];
      return designFromUnknown(value);
    } catch {
      return null;
    }
  }

  private commit(houseKey: string, design: InteriorDesign): void {
    const safe = cloneDesign(design);
    this.designs.set(houseKey, safe);
    if (!this.storage) return;
    try {
      const raw = this.storage.getItem(INTERIOR_STORAGE_KEY);
      const all = raw ? JSON.parse(raw) as unknown : {};
      const map = typeof all === 'object' && all !== null ? { ...(all as Record<string, unknown>) } : {};
      map[houseKey] = safe;
      this.storage.setItem(INTERIOR_STORAGE_KEY, JSON.stringify(map));
    } catch {
      // Private browsing and blocked storage still leave the in-memory editor usable.
    }
  }
}

