import { describe, expect, it } from 'vitest';
import { addComponent, entityIndex, registerCoreComponents, World } from '../../src/engine/ecs';
import { Villagers, type NavGraph, type Person, type Town, type VillagerSpec } from '../../src/game/villagers';
import { RIG } from '../../src/game/rig';
import { decodeRig } from '../../src/game/rig';

const dt = 1 / 60;

function makeVillagers(specs: VillagerSpec[], graph: NavGraph = { nodes: [], edges: [] }, ground = (_x: number, _z: number) => 0): Villagers {
  const world = new World(64);
  const components = registerCoreComponents(world);
  return new Villagers(world, components, ground, graph, specs);
}

function transform(villagers: Villagers, i: number, components: ReturnType<typeof registerCoreComponents>): [number, number, number, number] {
  const index = entityIndex(villagers.entities[i]!);
  return [components.Transform.x[index]!, components.Transform.y[index]!, components.Transform.z[index]!, components.Transform.rotY[index]!];
}

function distanceToSegment(x: number, z: number, ax: number, az: number, bx: number, bz: number): number {
  const dx = bx - ax;
  const dz = bz - az;
  const length2 = dx * dx + dz * dz;
  const t = length2 > 0 ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / length2)) : 0;
  return Math.hypot(x - (ax + dx * t), z - (az + dz * t));
}

function headingError(actual: number, expected: number): number {
  return Math.abs(Math.atan2(Math.sin(actual - expected), Math.cos(actual - expected)));
}

describe('Villagers', () => {
  it('keeps strollers on graph edges and dwells while facing a POI', () => {
    const graph: NavGraph = {
      nodes: [
        { id: 'a', x: 0, z: 0 },
        { id: 'poi', x: 1, z: 0, dwell: [1, 1.5], face: [1, 1] },
        { id: 'b', x: 2, z: 0 },
      ],
      edges: [['a', 'poi'], ['poi', 'b']],
    };
    const world = new World(8);
    const components = registerCoreComponents(world);
    const villagers = new Villagers(world, components, () => 0, graph, [{ mesh: 1, role: { kind: 'stroller', start: 'a' }, seed: 4 }]);
    let closestPoi = Number.POSITIVE_INFINITY;
    let stoppedSeconds = 0;
    let dwellStoppedSeconds = 0;
    let facedPoi = false;
    let lastDirection = 0;
    let sameDirectionFrames = 0;
    let lastX = 0;
    let lastZ = 0;
    for (let step = 0; step < 60 * 12; step += 1) {
      villagers.update(dt, step * dt, false);
      const [x, , z] = transform(villagers, 0, components);
      expect(Math.min(
        distanceToSegment(x, z, 0, 0, 1, 0),
        distanceToSegment(x, z, 1, 0, 2, 0),
      )).toBeLessThan(0.05);
      if (Math.hypot(x - lastX, z - lastZ) < 0.00001) stoppedSeconds += dt;
      if (Math.abs(x - 1) < 0.05 && Math.abs(z) < 0.05) {
        closestPoi = Math.min(closestPoi, step * dt);
        if (Math.hypot(x - lastX, z - lastZ) < 0.00001) {
          dwellStoppedSeconds += dt;
          facedPoi ||= headingError(transform(villagers, 0, components)[3], 0) < 0.2;
        }
      }
      const movement = Math.hypot(x - lastX, z - lastZ);
      if (movement >= 0.00001) {
        const direction = Math.sign(x - lastX || z - lastZ);
        sameDirectionFrames = direction === lastDirection ? sameDirectionFrames + 1 : 1;
        lastDirection = direction;
        if (sameDirectionFrames >= 60 && x < 0.95) {
          const error = headingError(transform(villagers, 0, components)[3], Math.atan2(x - lastX, z - lastZ));
          expect(error).toBeLessThan(0.35);
        }
      } else {
        sameDirectionFrames = 0;
        lastDirection = 0;
      }
      lastX = x;
      lastZ = z;
    }
    expect(closestPoi).toBeLessThan(8);
    expect(stoppedSeconds).toBeGreaterThan(0.5);
    expect(dwellStoppedSeconds).toBeGreaterThan(0.8);
    expect(facedPoi).toBe(true);
  });

  it('uses negative rig sway, honors reduced motion, and stays deterministic', () => {
    const specs: VillagerSpec[] = [
      { mesh: 1, role: { kind: 'child', center: [0, 0], radius: 0.6 }, seed: 10 },
      { mesh: 2, role: { kind: 'skater', center: [2, 1], radii: [1.1, 0.7] }, seed: 11 },
      { mesh: 3, role: { kind: 'idler', at: [-1, 0], face: [0, 0] }, seed: 12 },
    ];
    const worldA = new World(16);
    const componentsA = registerCoreComponents(worldA);
    const a = new Villagers(worldA, componentsA, (x, z) => x * 0.1 + z * 0.2, { nodes: [], edges: [] }, specs);
    const worldB = new World(16);
    const componentsB = registerCoreComponents(worldB);
    const b = new Villagers(worldB, componentsB, (x, z) => x * 0.1 + z * 0.2, { nodes: [], edges: [] }, specs);
    for (let step = 0; step < 600; step += 1) {
      a.update(dt, step * dt, true);
      b.update(dt, step * dt, true);
    }
    for (let i = 0; i < specs.length; i += 1) {
      expect(transform(a, i, componentsA)).toEqual(transform(b, i, componentsB));
      const index = entityIndex(a.entities[i]!);
      expect(componentsA.Sway.amplitude[index]!).toBeLessThan(0);
      expect(Number.isFinite(componentsA.Transform.x[index]!)).toBe(true);
      expect(Number.isFinite(componentsA.Transform.y[index]!)).toBe(true);
      expect(Number.isFinite(componentsA.Transform.z[index]!)).toBe(true);
    }
  });

  it('keeps a pair of opposing strollers separated', () => {
    const graph: NavGraph = {
      nodes: [{ id: 'a', x: -2, z: 0 }, { id: 'b', x: 2, z: 0 }],
      edges: [['a', 'b']],
    };
    const world = new World(8);
    const components = registerCoreComponents(world);
    const villagers = new Villagers(world, components, () => 0, graph, [
      { mesh: 1, role: { kind: 'stroller', start: 'a' }, seed: 1 },
      { mesh: 1, role: { kind: 'stroller', start: 'b' }, seed: 2 },
    ]);
    let below = 0;
    for (let step = 0; step < 60 * 20; step += 1) {
      villagers.update(dt, step * dt, false);
      const a = transform(villagers, 0, components);
      const b = transform(villagers, 1, components);
      if (Math.hypot(a[0] - b[0], a[2] - b[2]) < 0.45) below += dt;
    }
    expect(below).toBeLessThanOrEqual(0.5);
  });

  it('creates the required ECS components', () => {
    const world = new World(2);
    const c = registerCoreComponents(world);
    const villagers = new Villagers(world, c, () => 0, { nodes: [], edges: [] }, [{ mesh: 7, role: { kind: 'idler', at: [0, 0], face: [0, 1] }, seed: 5 }]);
    const entity = villagers.entities[0]!;
    const index = entityIndex(entity);
    expect(c.Transform.scale[index]).toBe(1);
    expect(c.Renderable.mesh[index]).toBe(7);
    expect(c.Renderable.flags[index]).toBe(0b11);
    expect(c.Renderable.tint[index]).toBe(0xffffffff);
    expect(c.Sway.amplitude[index]).toBeCloseTo(-0.0001);
    addComponent(c.Sway, entity, { amplitude: -0.2 });
    expect(c.Sway.amplitude[index]).toBeCloseTo(-0.2);
  });

  it('keeps child and skater paths, ground height, and reduced-motion swing bounded', () => {
    const specs: VillagerSpec[] = [
      { mesh: 1, role: { kind: 'child', center: [0.5, -0.5], radius: 0.8 }, seed: 40 },
      { mesh: 2, role: { kind: 'skater', center: [3, 1], radii: [1.4, 0.7] }, seed: 41 },
    ];
    const world = new World(8);
    const c = registerCoreComponents(world);
    const ground = (x: number, z: number): number => x * 0.2 - z * 0.1;
    const villagers = new Villagers(world, c, ground, { nodes: [], edges: [] }, specs);
    for (let step = 0; step < 60 * 20; step += 1) villagers.update(dt, step * dt, true);

    const child = transform(villagers, 0, c);
    const skater = transform(villagers, 1, c);
    expect(Math.hypot(child[0] - 0.5, child[2] + 0.5)).toBeCloseTo(0.8, 3);
    expect(Math.hypot((skater[0] - 3) / 1.4, (skater[2] - 1) / 0.7)).toBeCloseTo(1, 3);
    expect(child[1]).toBeCloseTo(ground(child[0], child[2]), 5);
    expect(skater[1]).toBeCloseTo(ground(skater[0], skater[2]), 5);
    for (let i = 0; i < specs.length; i += 1) {
      const index = entityIndex(villagers.entities[i]!);
      expect(c.Sway.amplitude[index]!).toBeLessThan(0);
      expect(c.Sway.amplitude[index]!).toBeGreaterThanOrEqual(-0.450001);
      expect(Number.isNaN(c.Transform.x[index]!)).toBe(false);
      expect(Number.isNaN(c.Transform.y[index]!)).toBe(false);
      expect(Number.isNaN(c.Transform.z[index]!)).toBe(false);
      expect(Number.isNaN(c.Transform.rotY[index]!)).toBe(false);
    }
  });
});

function modernTown(): Town {
  const graph: NavGraph = {
    nodes: [
      { id: 'home', x: -3, z: 0 }, { id: 'stall', x: 0, z: 0 }, { id: 'fire', x: 3, z: 0 },
      { id: 'seat0', x: 0, z: 2 }, { id: 'seat1', x: 0.8, z: 2 }, { id: 'shop', x: 3, z: 2 },
    ],
    edges: [['home', 'stall'], ['stall', 'fire'], ['stall', 'seat0'], ['seat0', 'seat1'], ['fire', 'shop']],
  };
  return {
    graph,
    nodeFor: { stall: 'stall', fire: 'fire', carol: 'stall', snowball: 'fire', pond: 'fire', 'seat:0': 'seat0', 'seat:1': 'seat1', 'shop:gift': 'shop' },
    seats: [{ x: 0, z: 2, rotY: Math.PI, seatY: 0.1 }, { x: 0.8, z: 2, rotY: Math.PI, seatY: 0.1 }],
    stall: { queue: [[-0.8, 0], [-1.4, 0]], face: [0, 1], vendor: [0.4, 0] },
    fire: { x: 3, z: 0, radius: 1 }, carol: { x: 0, z: -1, face: [0, 1], spacing: 0.7 },
    snowball: { teamA: [2, 2], teamB: [4, 2] }, pond: { cx: -2, cz: 2, rx: 1, rz: 0.7 },
    shops: [{ id: 'gift', x: 3, z: 2, face: [0, -1] }],
  };
}

function people(count: number, kind: Person['kind'] = 'adult'): Person[] {
  return Array.from({ length: count }, (_, i) => ({ mesh: i + 1, scale: kind === 'child' ? 0.5 : 0.72, seed: 100 + i, kind }));
}

describe('Villagers v2 contract', () => {
  it('does not double-book seats and keeps villager sway negative', () => {
    const world = new World(128);
    const c = registerCoreComponents(world);
    const villagers = new Villagers(world, c, () => 0, modernTown(), { wanderers: people(12), carolers: people(4), snowballKids: people(4, 'child'), skaters: people(2, 'child'), vendor: { mesh: 99, scale: 0.72, seed: 99, kind: 'adult' } }, { snowball: 200, cup: 201 });
    for (let step = 0; step < 60 * 300; step += 1) {
      villagers.update(dt, step * dt, false);
      const seated: number[] = [];
      for (let i = 0; i < 12; i += 1) if (villagers.debug(i).mode === RIG.SIT) {
        const index = entityIndex(villagers.entities[i]!);
        const seat = modernTown().seats.findIndex((candidate) => Math.hypot(c.Transform.x[index]! - candidate.x, c.Transform.z[index]! - candidate.z) < 0.05);
        if (seat >= 0) seated.push(seat);
        expect(c.Sway.amplitude[index]!).toBeLessThan(0);
      }
      expect(new Set(seated).size).toBe(seated.length);
    }
  });

  it('is deterministic for a long fixed-step run', () => {
    const town = modernTown();
    const cast = { wanderers: people(3), carolers: people(3), snowballKids: people(4, 'child'), skaters: people(1, 'child'), vendor: null };
    const aWorld = new World(64); const aComponents = registerCoreComponents(aWorld); const a = new Villagers(aWorld, aComponents, () => 0, town, cast, { snowball: 200, cup: 201 });
    const bWorld = new World(64); const bComponents = registerCoreComponents(bWorld); const b = new Villagers(bWorld, bComponents, () => 0, town, cast, { snowball: 200, cup: 201 });
    for (let step = 0; step < 3600; step += 1) { a.update(dt, step * dt, false); b.update(dt, step * dt, false); }
    const aPositions = new Float32Array(a.entities.length * 2); const bPositions = new Float32Array(b.entities.length * 2); a.positions(aPositions); b.positions(bPositions);
    expect(Array.from(aPositions)).toEqual(Array.from(bPositions));
    for (const entity of a.entities) expect(aComponents.Sway.amplitude[entityIndex(entity)]!).toBeLessThan(0);
  });

  it('throws repeatedly with visible full-size snowballs and lands them on targets', () => {
    const town = modernTown();
    const cast = { wanderers: [], carolers: [], snowballKids: people(4, 'child'), skaters: [], vendor: null };
    const world = new World(128); const c = registerCoreComponents(world); const villagers = new Villagers(world, c, () => 0, town, cast, { snowball: 200, cup: 201 });
    const internals = villagers as unknown as { projectiles: Array<{ entity: number; active: boolean; owner: number; sx: number; sy: number; sz: number; tx: number; ty: number; tz: number }> };
    const launches = new Uint32Array(4); const previous = new Uint8Array(internals.projectiles.length); let hadVisibleArc = false;
    for (let step = 0; step < 60 * 20; step += 1) {
      villagers.update(dt, step * dt, false);
      for (let p = 0; p < internals.projectiles.length; p += 1) {
        const projectile = internals.projectiles[p]!; const index = entityIndex(projectile.entity); const active = projectile.active ? 1 : 0;
        if (active && previous[p] === 0) launches[projectile.owner - 0] = (launches[projectile.owner - 0] ?? 0) + 1;
        if (active) { expect(c.Renderable.flags[index]).toBe(0b11); expect(c.Transform.scale[index]!).toBeGreaterThanOrEqual(0.9); if (c.Transform.y[index]! > projectile.sy + 0.7) hadVisibleArc = true }
        if (!active && previous[p] === 1) expect(Math.hypot(c.Transform.x[index]! - projectile.tx, c.Transform.z[index]! - projectile.tz)).toBeLessThan(0.001);
        previous[p] = active;
      }
    }
    for (let i = 0; i < launches.length; i += 1) expect(launches[i]).toBeGreaterThanOrEqual(3);
    expect(hadVisibleArc).toBe(true);
  });

  it('does not use treadmill swing while a villager is standing and projects unsafe points', () => {
    const town = modernTown(); town.walkable = (x) => Math.abs(x) > 0.5; town.graph.nodes = [{ id: 'a', x: 0, z: 0 }]; town.graph.edges = [];
    const world = new World(16); const c = registerCoreComponents(world); const villagers = new Villagers(world, c, () => 0, town, { wanderers: people(1), carolers: [], snowballKids: [], skaters: [], vendor: null }, { snowball: 200, cup: 201 });
    for (let step = 0; step < 120; step += 1) {
      const before = transform(villagers, 0, c); villagers.update(dt, step * dt, false); const after = transform(villagers, 0, c); const index = entityIndex(villagers.entities[0]!); const actualSpeed = Math.hypot(after[0] - before[0], after[2] - before[2]) / dt;
      expect(Math.abs(after[0])).toBeGreaterThan(0.5);
      if (villagers.debug(0).mode === RIG.WALK || villagers.debug(0).mode === RIG.HOLD) { const decoded = decodeRig(c.Sway.amplitude[index]!); if (actualSpeed < 0.03) expect(decoded?.value ?? 99).toBeLessThan(0.05) }
    }
  });
});
