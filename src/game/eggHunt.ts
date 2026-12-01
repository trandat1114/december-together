import { addComponent, entityIndex, type Entity } from '../engine/ecs';
import { MATERIAL, MeshBuilder, type MeshData } from '../engine/renderer/meshBuilder';
import { mulberry32 } from '../engine/math/random';
import { ISLANDS, type IslandKind } from './islands';
import type { FirstSnowScene } from './firstSnow';

export const EASTER_EGG_COUNT = 60;
export const EASTER_EGG_PALETTE = [
  0xff815bf4, // pink
  0xff466fde, // coral
  0xff36a4f5, // orange
  0xff4bd3fa, // yellow
  0xff91c764, // mint
  0xff72b55a, // green
  0xffd9b456, // cyan
  0xffd17858, // blue
  0xffd67aa7, // lavender
  0xff8078d0, // berry
] as const;

const EGG_BASE_COLOR: readonly [number, number, number] = [255, 252, 236];
const STORAGE_KEY = 'december-together:easter-eggs:v1';
const EGG_ISLAND_QUOTAS: readonly [IslandKind, number][] = [
  ['main', 24],
  ['market', 4],
  ['hamlet', 4],
  ['workshop', 4],
  ['forest', 4],
  ['lake', 4],
  ['farm', 4],
  ['mall', 4],
  ['eco', 4],
  ['tropical', 4],
];

interface EggSpot {
  entity: Entity;
  x: number;
  z: number;
  groundY: number;
  scale: number;
  rotation: number;
  phase: number;
  collected: boolean;
}

function buildEggPoint(y: number, radius: number, angle: number): [number, number, number] {
  return [Math.cos(angle) * radius, y, Math.sin(angle) * radius];
}

/** A small flat-shaded egg, deliberately procedural so the hunt adds no network assets. */
export function buildEggMesh(): MeshData {
  const builder = new MeshBuilder();
  const segments = 12;
  const rings: readonly [number, number][] = [
    [0.04, 0.15],
    [0.12, 0.27],
    [0.34, 0.37],
    [0.64, 0.35],
    [0.91, 0.25],
    [1.10, 0.10],
  ];
  const points = rings.map(([y, radius]) => Array.from({ length: segments }, (_, i) => buildEggPoint(y, radius, (i / segments) * Math.PI * 2)));
  const top: [number, number, number] = [0, 1.22, 0];
  const bottom: [number, number, number] = [0, 0.02, 0];

  for (let r = 0; r < points.length - 1; r += 1) {
    const lower = points[r]!;
    const upper = points[r + 1]!;
    for (let i = 0; i < segments; i += 1) {
      const next = (i + 1) % segments;
      const a = lower[i]!;
      const b = lower[next]!;
      const c = upper[next]!;
      const d = upper[i]!;
      builder.flatTri(a, b, c, EGG_BASE_COLOR, MATERIAL.default);
      builder.flatTri(a, c, d, EGG_BASE_COLOR, MATERIAL.default);
    }
  }
  const last = points[points.length - 1]!;
  const first = points[0]!;
  for (let i = 0; i < segments; i += 1) {
    const next = (i + 1) % segments;
    builder.flatTri(last[i]!, last[next]!, top, EGG_BASE_COLOR, MATERIAL.default);
    builder.flatTri(bottom, first[next]!, first[i]!, EGG_BASE_COLOR, MATERIAL.default);
  }
  return builder.build();
}

export interface EggHuntProgress {
  found: number;
  total: number;
  remaining: number;
}

/** Find-and-collect game for 60 eggs distributed across the archipelago. */
export class EggHunt {
  readonly total = EASTER_EGG_COUNT;
  private readonly spots: EggSpot[] = [];
  private readonly mesh: number;
  private found = 0;

  constructor(private readonly scene: FirstSnowScene) {
    this.mesh = scene.addMesh(buildEggMesh(), 'easter-egg');
    this.placeEggs();
    this.restoreProgress();
    scene.tickers.push((_dt, time, reducedMotion) => this.update(time, reducedMotion));
  }

  get progress(): EggHuntProgress {
    return { found: this.found, total: this.total, remaining: this.total - this.found };
  }

  /** Dev-only inspection data; it contains only numeric world state. */
  debugSpots(): number[][] {
    return this.spots.map((spot) => [spot.x, spot.z, spot.collected ? 0 : 1, spot.scale]);
  }

  /** Collect the nearest visible egg under the clicked ground point. */
  collectAt(x: number, z: number): boolean {
    let hit: EggSpot | undefined;
    let best = Infinity;
    for (const spot of this.spots) {
      if (spot.collected) continue;
      const distance = Math.hypot(x - spot.x, z - spot.z);
      const hitRadius = Math.max(0.55, spot.scale * 0.82);
      if (distance <= hitRadius && distance < best) {
        best = distance;
        hit = spot;
      }
    }
    if (!hit) return false;
    hit.collected = true;
    this.found += 1;
    this.scene.c.Renderable.flags[entityIndex(hit.entity)] = 0;
    this.saveProgress();
    return true;
  }

  private placeEggs(): void {
    const random = mulberry32(20261225);
    const placed: [number, number][] = [];
    for (const [island, quota] of EGG_ISLAND_QUOTAS) {
      const spec = ISLANDS.find((item) => item.id === island);
      if (!spec) continue;
      this.fillIsland(spec.id, spec.cx, spec.cz, spec.radius, quota, random, placed, true);
    }
    // Keep the contract at exactly 60 even if a future map decoration blocks a preferred island spot.
    if (this.spots.length < this.total) {
      for (let attempt = 0; attempt < 24000 && this.spots.length < this.total; attempt += 1) {
        const spec = ISLANDS[Math.floor(random() * ISLANDS.length)]!;
        this.tryPlace(spec.id, spec.cx, spec.cz, spec.radius, random, placed, false);
      }
    }
  }

  private fillIsland(island: IslandKind, cx: number, cz: number, radius: number, quota: number, random: () => number, placed: [number, number][], strict: boolean): void {
    const start = this.spots.length;
    for (let attempt = 0; attempt < 7000 && this.spots.length - start < quota; attempt += 1) {
      this.tryPlace(island, cx, cz, radius, random, placed, strict);
    }
  }

  private tryPlace(island: IslandKind, cx: number, cz: number, radius: number, random: () => number, placed: [number, number][], strict: boolean): void {
    const angle = random() * Math.PI * 2;
    const distance = (strict ? 0.18 : 0.08) * radius + Math.sqrt(random()) * radius * (strict ? 0.72 : 0.88);
    const x = cx + Math.cos(angle) * distance;
    const z = cz + Math.sin(angle) * distance;
    const spacing = strict ? 1.25 : 0.76;
    if (!this.validSpot(x, z, spacing, strict) || placed.some(([px, pz]) => Math.hypot(px - x, pz - z) < spacing)) return;
    placed.push([x, z]);
    const scale = 0.42 + random() * 0.34;
    const groundY = this.scene.walkHeight(x, z);
    const entity = this.scene.world.create();
    addComponent(this.scene.c.Transform, entity, { x, y: groundY, z, rotY: random() * Math.PI * 2, scale });
    addComponent(this.scene.c.Renderable, entity, { mesh: this.mesh, flags: 0b11, tint: EASTER_EGG_PALETTE[Math.floor(random() * EASTER_EGG_PALETTE.length)]! });
    this.spots.push({ entity, x, z, groundY, scale, rotation: random() * Math.PI * 2, phase: random() * Math.PI * 2, collected: false });
  }

  private validSpot(x: number, z: number, _spacing: number, strict: boolean): boolean {
    if (!this.scene.islandAt(x, z, strict ? 1.1 : 0.55)) return false;
    if (this.scene.onSpan(x, z, strict ? 1.0 : 0.35)) return false;
    if (this.scene.net.onRoad(x, z, strict ? 0.55 : 0.2) || this.scene.net.onJunctionAsphalt(x, z)) return false;
    if (this.scene.net.paved(x, z, strict ? 0.5 : 0.1)) return false;
    return !strict || this.scene.walkable(x, z);
  }

  private update(time: number, reducedMotion: boolean): void {
    const T = this.scene.c.Transform;
    for (const spot of this.spots) {
      if (spot.collected) continue;
      const i = entityIndex(spot.entity);
      T.y[i] = spot.groundY + (reducedMotion ? 0.015 : 0.06 * Math.sin(time * 1.7 + spot.phase));
      T.rotY[i] = spot.rotation + (reducedMotion ? 0 : time * 0.28);
    }
  }

  private restoreProgress(): void {
    let saved: unknown;
    try {
      if (typeof window === 'undefined') return;
      saved = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? 'null') as unknown;
    } catch {
      return;
    }
    if (!Array.isArray(saved)) return;
    for (const value of saved) {
      if (!Number.isInteger(value) || value < 0 || value >= this.spots.length) continue;
      const spot = this.spots[value];
      if (!spot || spot.collected) continue;
      spot.collected = true;
      this.scene.c.Renderable.flags[entityIndex(spot.entity)] = 0;
      this.found += 1;
    }
  }

  private saveProgress(): void {
    try {
      if (typeof window === 'undefined') return;
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(this.spots.flatMap((spot, index) => spot.collected ? [index] : [])));
    } catch {
      // Private browsing or blocked storage must not disable the minigame.
    }
  }
}
