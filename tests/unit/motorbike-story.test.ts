import { describe, expect, it } from 'vitest';
import { registerCoreComponents, World } from '../../src/engine/ecs';
import { Bicycles } from '../../src/game/bicycles';
import { buildMotorbikeMesh, buildMotorbikeWheelieMesh } from '../../src/game/motorbikes';
import { MotorbikeRideStory } from '../../src/game/motorbikeStory';

const dt = 1 / 60;

function makeRide(): Bicycles {
  const world = new World(64);
  const c = registerCoreComponents(world);
  const outer: [number, number][] = [[-30, 1], [30, 1], [30, 30], [-30, 30]];
  const inner: [number, number][] = [[-30, -1], [30, -1], [30, 30], [-30, 30]];
  return new Bicycles(world, c, () => 0, [
    {
      id: 'thanh-hung-bike',
      bike: 1,
      rider: { mesh: 2, scale: 0.8 },
      passenger: { mesh: 3, scale: 0.78 },
      lane: outer,
      speed: 1.35,
      startT: 0.3,
    },
    {
      id: 'nhanle01-motorbike',
      vehicle: 'motorbike',
      bike: 4,
      rider: { mesh: 5, scale: 0.8 },
      saddleY: 0.59,
      passengerOffset: 0.34,
      lane: inner,
      speed: 1.35,
      fastSpeed: 2.9,
      exhaustSmoke: 6,
      exhaustFlame: 8,
      exhaustTargetId: 'thanh-hung-bike',
      wheelieBike: 7,
      overtake: true,
      startT: 0.3,
    },
  ]);
}

describe('nhanle01 motorbike story', () => {
  it('stops both rides and transfers cô Năm to the motorbike', () => {
    const rides = makeRide();
    const notices: string[] = [];
    const story = new MotorbikeRideStory(rides, (message) => notices.push(message));
    let sawExhaust = false;
    let sawFlame = false;
    for (let step = 0; step < 60 * 8; step += 1) {
      rides.update(dt, new Float32Array(0), 0, new Float32Array(0), 0, false);
      story.update(dt);
      sawExhaust ||= (rides.exhaustDebug()[1] ?? 0) > 0;
      sawFlame ||= (rides.flameDebug()[1] ?? 0) > 0;
    }

    expect(story.debug()).toMatchObject({ state: 'complete', passengerTransferred: true });
    expect(sawExhaust).toBe(true);
    expect(sawFlame).toBe(true);
    expect(rides.debug().at(-1)?.[2]).toBeGreaterThan(rides.debug()[0]?.[2] ?? 0);
    expect(notices[0]).toContain('dừng xe');
    expect(notices[1]).toContain('bước sang');
    expect(notices[2]).toContain('đã chuyển sang xe nhanle01');

    const poses = rides.poseDebug();
    expect(poses[0]?.[2]).toBe(-1);
    expect(poses[1]?.[2]).toBe(17);
  });

  it('keeps the procedural PKL model compact and grounded', () => {
    const mesh = buildMotorbikeMesh();
    const wheelie = buildMotorbikeWheelieMesh();
    expect(mesh.triangleCount).toBeGreaterThan(80);
    expect(mesh.triangleCount).toBeLessThan(800);
    expect(wheelie.triangleCount).toBe(mesh.triangleCount);
    expect(mesh.bounds.min[1]).toBeGreaterThanOrEqual(0);
    expect(mesh.bounds.max[1]).toBeLessThan(1.1);
    expect(wheelie.bounds.min[1]).toBeGreaterThanOrEqual(-0.01);
    // The stunt mesh intentionally lifts the front fairing above the cruise silhouette.
    expect(wheelie.bounds.max[1]).toBeLessThan(1.3);
    expect([...mesh.bounds.min, ...mesh.bounds.max].every(Number.isFinite)).toBe(true);
    expect([...wheelie.bounds.min, ...wheelie.bounds.max].every(Number.isFinite)).toBe(true);
  });

  it('weaves into a clear side gap and lifts the front wheel when a car is ahead', () => {
    const rides = makeRide();
    const pose = rides.ridePose('nhanle01-motorbike');
    expect(pose).not.toBeNull();
    const fx = Math.sin(pose!.heading);
    const fz = Math.cos(pose!.heading);
    const car = new Float32Array([pose!.x + fx * 2.3, pose!.z + fz * 2.3]);
    expect(rides.setFastSpeed('nhanle01-motorbike')).toBe(true);
    for (let step = 0; step < 20; step += 1) rides.update(dt, car, 1, new Float32Array(0), 0, false);
    const stunt = rides.stuntDebug()[1]!;
    expect(Math.abs(stunt[0]!)).toBeGreaterThan(0.28);
    expect(stunt[1]).toBe(1);
    expect(stunt[2]).toBeGreaterThanOrEqual(1);
  });
});
