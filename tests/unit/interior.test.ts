import { describe, expect, it } from 'vitest';
import { InteriorStore, INTERIOR_STORAGE_KEY } from '../../src/game/interior';

class MemoryStorage implements Storage {
  private readonly values = new Map<string, string>();

  get length(): number {
    return this.values.size;
  }

  clear(): void {
    this.values.clear();
  }

  getItem(key: string): string | null {
    return this.values.get(key) ?? null;
  }

  key(index: number): string | null {
    return [...this.values.keys()][index] ?? null;
  }

  removeItem(key: string): void {
    this.values.delete(key);
  }

  setItem(key: string, value: string): void {
    this.values.set(key, value);
  }
}

describe('InteriorStore', () => {
  it('creates a cozy starter room and persists separate houses locally', () => {
    const storage = new MemoryStorage();
    const store = new InteriorStore(storage);
    const starter = store.get('main:cottage:1:2');
    expect(starter.version).toBe(1);
    expect(starter.items.length).toBeGreaterThanOrEqual(5);

    const secondHouse = store.get('main:cottage:3:4');
    expect(secondHouse.items).toEqual(starter.items);
    expect(storage.getItem(INTERIOR_STORAGE_KEY)).toContain('main:cottage:1:2');
  });

  it('places, rotates, removes and reloads valid furniture without allowing overlap', () => {
    const storage = new MemoryStorage();
    const store = new InteriorStore(storage);
    const house = 'main:cottage:1:2';
    const placed = store.place(house, 'lamp', 6.8, 5.4);
    expect(placed?.kind).toBe('lamp');
    expect(store.place(house, 'bed', 5.05, 3.55)).toBeNull();
    expect(store.rotate(house, placed!.id)).toBe(true);
    expect(store.itemAt(house, 6.8, 5.4)?.id).toBe(placed!.id);
    expect(store.remove(house, placed!.id)).toBe(true);
    expect(store.itemAt(house, 6.8, 5.4)).toBeNull();

    const reloaded = new InteriorStore(storage).get(house);
    expect(reloaded.items.some((item) => item.id === placed!.id)).toBe(false);
  });
});
