import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseGlb } from '../../src/engine/assets/glb';
import { packGlb, type PackedMesh } from '../../src/engine/assets/pack';
import type { MeshData } from '../../src/engine/renderer/meshBuilder';
import type { Renderer } from '../../src/engine/renderer/renderer';
import type { WeatherEffects } from '../../src/engine/effects/particles';
import { FirstSnowScene, SCENE_ASSETS } from '../../src/game/firstSnow';
import { buildTowns } from '../../src/game/town';
import type { Town } from '../../src/game/villagers';

/**
 * The towns' walk graphs hold together (2026-11-30: the main island's walk was 23 separate parts, the plaza
 * promenade, the market fire and stall, café seats and every bridge sidewalk among them; anyone sent to another part
 * had no route, set off in a straight line and stuck against a kerb or a wall). Built from the real scene.
 */
function scene(): FirstSnowScene {
  const meshes: Record<string, PackedMesh> = {};
  for (const id of SCENE_ASSETS) {
    const file = path.join(process.cwd(), 'assets', 'runtime', `${id}.glb`);
    if (!fs.existsSync(file)) continue;
    const b = fs.readFileSync(file);
    meshes[id] = packGlb(parseGlb(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer));
  }
  const renderer = { addMesh(m: MeshData | PackedMesh) { void m; return 0; }, setInstances() {}, frame: { setVec() {}, setLightData() {}, lightCount: 0 } } as unknown as Renderer;
  const weather = { wind: [0, 0], setSmokeEmitters() {}, setClearZone() {} } as unknown as WeatherEffects;
  return new FirstSnowScene(renderer, weather, meshes);
}

/** Connected parts of a town's walk, largest first. */
function parts(t: Town): string[][] {
  const parent = new Map(t.graph.nodes.map((n) => [n.id, n.id]));
  const find = (a: string): string => {
    let r = a;
    while (parent.get(r) !== r) r = parent.get(r)!;
    return r;
  };
  for (const [a, b] of t.graph.edges) {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent.set(ra, rb);
  }
  const groups = new Map<string, string[]>();
  for (const n of t.graph.nodes) {
    const r = find(n.id);
    (groups.get(r) ?? groups.set(r, []).get(r)!).push(n.id);
  }
  return [...groups.values()].sort((a, b) => b.length - a.length);
}

describe('town walk graphs', () => {
  const s = scene();
  const towns = buildTowns(s);

  it('the main island is one walk', () => {
    console.log('main-parts', parts(towns.main).map((p) => p[0]));
    console.log('main-part-sizes', parts(towns.main).map((p) => [p.length, p.slice(0, 8)]));
    console.log('west-part-sizes', parts(towns.west).map((p) => [p.length, p.slice(0, 8)]));
    console.log('east-queue', towns.east.stall.queue, towns.east.stall.queue.map(([x, z]) => [x, z, s.walkable(x, z)]));
    console.log('market-spots', s.islandSpots.market);
    console.log('farm-doors', towns.west.doors?.filter((d) => d.node.includes('greenhouse') || d.node.includes('barn')));
    console.log('farm-door-nodes', towns.west.graph.nodes.filter((n) => n.id.includes('greenhouse') || n.id.includes('barn')).map((n) => [n.id, n.x, n.z]));
    expect(parts(towns.main).length).toBe(1);
  });

  it('gives satellite towns legal zebra crossings on their local roads', () => {
    const crossingEdges = (town: Town | null): number => town?.graph.edges.filter(([a, b]) => town.crossing?.(a, b)).length ?? 0;

    expect(crossingEdges(towns.east)).toBeGreaterThan(0);
    expect(crossingEdges(towns.west)).toBeGreaterThan(0);
    expect(crossingEdges(towns.mall)).toBeGreaterThan(0);
    expect(crossingEdges(towns.eco)).toBeGreaterThan(0);
  });

  it('every activity spot, seat and door is on a walk with sidewalks, on walkable ground', () => {
    console.log('east-queue', towns.east.stall.queue, towns.east.stall.queue.map(([x, z]) => [x, z, s.walkable(x, z)]));
    console.log('market-spots', s.islandSpots.market);
    console.log('farm-doors', towns.west.doors?.filter((d) => d.node.includes('greenhouse') || d.node.includes('barn')));
    console.log('farm-door-nodes', towns.west.graph.nodes.filter((n) => n.id.includes('greenhouse') || n.id.includes('barn')).map((n) => [n.id, n.x, n.z]));
    const lone: string[] = [];
    for (const [name, t] of Object.entries(towns)) {
      if (!t) continue;
      for (const part of parts(t)) {
        const hasWalk = part.some((id) => id.startsWith('w_'));
        // only the sidewalk on the far side of a road with no zebra (and a roundabout's inner ring) may stand apart
        if (!hasWalk || part.length < 4) lone.push(...part.map((id) => `${name}:${id}`));
      }
      for (const id of Object.values(t.nodeFor)) {
        const n = t.graph.nodes.find((m) => m.id === id)!;
        if (!id.startsWith('seat') && !s.walkable(n.x, n.z)) lone.push(`${name}:${id} (not walkable)`);
      }
      for (const q of t.stall.queue) if (!s.walkable(q[0], q[1])) lone.push(`${name}:queue ${q[0].toFixed(1)},${q[1].toFixed(1)} (not walkable)`);
    }
    // a parking aisle's own sidewalk stubs (walk 0 roads) are the only leftovers allowed
    expect(lone.filter((id) => !/:w_aisle_/.test(id))).toEqual([]);
  });
}, 120_000);
