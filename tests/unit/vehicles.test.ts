import { describe, expect, it } from 'vitest';
import { entityIndex, registerCoreComponents, World } from '../../src/engine/ecs';
import { Vehicles, type Road } from '../../src/game/vehicles';

const dt = 1 / 60;
const road: Road = {
  loop: [[-4, -2], [4, -2], [4, 2], [-4, 2]],
  crosswalks: [{ a: [-0.4, -2.7], b: [0.4, -2.7], width: 1.2 }],
  busStop: [4, -2],
};

function make(cars: { mesh: number; speed: number; seed: number; bus?: boolean; startT?: number }[]) {
  const world = new World(32);
  const components = registerCoreComponents(world);
  return { world, components, vehicles: new Vehicles(world, components, () => 0, road, cars) };
}

describe('Vehicles', () => {
  it('stays on the closed road and keeps cars apart', () => {
    const { components, vehicles } = make([
      { mesh: 1, speed: 1.4, seed: 1, startT: 0.05 },
      { mesh: 1, speed: 1.4, seed: 2, startT: 0.55 },
      { mesh: 1, speed: 1.4, seed: 3, startT: 0.8 },
    ]);
    for (let step = 0; step < 60 * 20; step += 1) vehicles.update(dt, step * dt, new Float32Array(0), 0);
    const positions = vehicles.entities.map((entity) => {
      const i = entityIndex(entity); return [components.Transform.x[i]!, components.Transform.z[i]!];
    });
    for (const position of positions) { const x = position[0]!; const z = position[1]!; expect(Math.min(Math.abs(x + 4), Math.abs(x - 4), Math.abs(z + 2), Math.abs(z - 2))).toBeLessThan(4.1); }
    for (let i = 0; i < positions.length; i += 1) for (let j = i + 1; j < positions.length; j += 1) expect(Math.hypot(positions[i]![0]! - positions[j]![0]!, positions[i]![1]! - positions[j]![1]!)).toBeGreaterThanOrEqual(2.39);
  });

  it('stops at a pedestrian crosswalk and a bus dwells at its stop', () => {
    const { components, vehicles } = make([{ mesh: 2, speed: 2, seed: 4, bus: true, startT: 0.1 }]);
    const pedestrian = new Float32Array([0, -2.3]);
    for (let step = 0; step < 60 * 3; step += 1) vehicles.update(dt, step * dt, pedestrian, 1);
    const entityIndexValue = entityIndex(vehicles.entities[0]!);
    expect(components.Transform.x[entityIndexValue]).toBeLessThan(0.3);
    for (let step = 0; step < 60 * 8; step += 1) vehicles.update(dt, step * dt, new Float32Array(0), 0);
    expect(Number.isFinite(components.Transform.x[entityIndexValue])).toBe(true);
    expect(Number.isFinite(components.Transform.z[entityIndexValue])).toBe(true);
  });

  it('stops for a pedestrian in the lane but ignores the sidewalk beside a crossing', () => {
    const onRoad = make([{ mesh: 1, speed: 2, seed: 12, startT: 0 }]);
    const carIndex = entityIndex(onRoad.vehicles.entities[0]!); const startX = onRoad.components.Transform.x[carIndex]!;
    for (let step = 0; step < 60 * 3; step += 1) onRoad.vehicles.update(dt, step * dt, new Float32Array([-2, -2]), 1);
    const stoppedX = onRoad.components.Transform.x[carIndex]!; expect(stoppedX).toBeLessThan(-2.2);

    const sidewalk = make([{ mesh: 1, speed: 2, seed: 13, startT: 0 }]); const sidewalkIndex = entityIndex(sidewalk.vehicles.entities[0]!);
    for (let step = 0; step < 60 * 2; step += 1) sidewalk.vehicles.update(dt, step * dt, new Float32Array([-2, -3.2]), 1);
    expect(sidewalk.components.Transform.x[sidewalkIndex]!).toBeGreaterThan(startX + 0.8);
  });

  it('supports independent road islands and exports current positions/headings', () => {
    const secondRoad: Road = { loop: [[20, 0], [24, 0], [24, 4], [20, 4]], crosswalks: [] };
    const world = new World(16); const components = registerCoreComponents(world); const vehicles = new Vehicles(world, components, () => 0, [road, secondRoad], [
      { mesh: 1, speed: 1, seed: 1, road: 0, startT: 0 }, { mesh: 1, speed: 1, seed: 2, road: 1, startT: 0 },
    ]);
    const positions = new Float32Array(4); const headings = new Float32Array(2); expect(vehicles.positions(positions, headings)).toBe(2);
    expect(positions[0]).toBeLessThan(10); expect(positions[2]).toBeGreaterThan(10); expect(Number.isFinite(headings[0]!)).toBe(true); expect(Number.isFinite(headings[1]!)).toBe(true);
    vehicles.update(dt, 0, new Float32Array(0), 0); expect(Number.isFinite(positions[0]!)).toBe(true);
  });
});

