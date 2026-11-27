import { describe, expect, it } from 'vitest';
import { addComponent, entityIndex, registerCoreComponents, World } from '../../src/engine/ecs';
import { Villagers, type NavGraph, type VillagerSpec } from '../../src/game/villagers';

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
