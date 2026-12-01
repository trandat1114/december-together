import { describe, expect, it } from 'vitest';
import { registerCoreComponents, World } from '../../src/engine/ecs';
import { RoadNet } from '../../src/game/roads';
import { ISLANDS, ROADS } from '../../src/game/islands';
import { ISLAND_LINE, LINE_Y, inLineStation, nearIslandLine } from '../../src/game/rail/islandLine';
import { RailSystem } from '../../src/game/rail/rail';
import { Commuters, type CommuterStation } from '../../src/game/commuters';

describe('Island Line', () => {
  it('is one smooth loop round the archipelago with a station on every satellite but the hamlet', () => {
    const P = ISLAND_LINE.points;
    expect(ISLAND_LINE.length).toBeGreaterThan(400);
    expect(ISLAND_LINE.length).toBeLessThan(800);
    for (const [x, z] of P) expect(Math.hypot(x, z)).toBeLessThan(110);
    // no kinks: the tightest curve (the loop into the main island) keeps a radius of at least 7 m
    for (let k = 0; k < P.length; k += 1) {
      const a = P[k]!;
      const b = P[(k + 1) % P.length]!;
      const c = P[(k + 2) % P.length]!;
      const h0 = Math.atan2(b[1] - a[1], b[0] - a[0]);
      const h1 = Math.atan2(c[1] - b[1], c[0] - b[0]);
      let d = h1 - h0;
      d -= Math.round(d / (Math.PI * 2)) * Math.PI * 2;
      expect(Math.abs(d)).toBeLessThan(0.6 / 7);
    }
    const ids = ISLAND_LINE.stations.map((s) => s.island).sort();
    expect(ids).toEqual(ISLANDS.filter((i) => i.id !== 'hamlet' && i.id !== 'main').map((i) => i.id).sort());
  });

  it('lands every station stair on open ground of its own island, off the roads', () => {
    const net = new RoadNet(ROADS);
    for (const st of ISLAND_LINE.stations) {
      const I = ISLANDS.find((i) => i.id === st.island)!;
      expect(Math.hypot(st.foot[0] - I.cx, st.foot[1] - I.cz)).toBeLessThan(I.radius);
      if (net.paved(st.foot[0], st.foot[1], 0.4)) console.log('station-on-road', st.island, st.foot);
      expect(net.paved(st.foot[0], st.foot[1], 0.4)).toBe(false);
      expect(net.onJunctionAsphalt(st.foot[0], st.foot[1])).toBe(false);
      // the stairs footprint reaches the foot (a point just inside it)
      expect(inLineStation(st.foot[0] - st.nx * 0.3, st.foot[1] - st.nz * 0.3)).toBe(true);
      expect(nearIslandLine(st.x, st.z, 0.7)).toBe(true);
    }
  });
});

describe('Commuters', () => {
  it('walk up, board a standing train, ride to another station and come down there', () => {
    const world = new World(256);
    const c = registerCoreComponents(world);
    // a 120 m square loop with two stations
    const pts: [number, number][] = [];
    for (let k = 0; k < 200; k += 1) {
      const a = (k / 200) * Math.PI * 2;
      pts.push([Math.cos(a) * 20, Math.sin(a) * 20]);
    }
    const rail = new RailSystem(world, c, () => 0, [{ id: 'loop', points: pts, closed: true, blocks: 8, height: LINE_Y }], [
      { id: 'A', track: 'loop', distance: 10, dwell: 9 },
      { id: 'B', track: 'loop', distance: 70, dwell: 9 },
    ], [{ mesh: 1, speed: 3.6, seed: 1, track: 'loop', startT: 0, cars: [{ mesh: 1, length: 3.4 }, { mesh: 1, length: 3.6 }] }]);
    const station = (id: string, s: number): CommuterStation => {
      const a = s / 20;
      const x = Math.cos(a) * 20;
      const z = Math.sin(a) * 20;
      const nx = -Math.cos(a);
      const nz = -Math.sin(a);
      const top: [number, number] = [x + nx * 2.8, z + nz * 2.8];
      const foot: [number, number] = [top[0] + nx * 6, top[1] + nz * 6];
      return { id, x, z, ux: nz, uz: -nx, nx, nz, edge: 1.15, floorY: LINE_Y + 0.34, top, foot, footY: 0, spots: [[foot[0] + nx * 2, foot[1] + nz * 2]] };
    };
    const commuters = new Commuters(world, c, () => 0, [station('A', 10), station('B', 70)], rail, Array.from({ length: 6 }, (_, k) => ({ mesh: 2, scale: 0.8, home: k % 2 })), 7);
    let rode = 0;
    let maxRiding = 0;
    for (let step = 0; step < 60 * 240; step += 1) {
      rail.update(1 / 60, step / 60);
      commuters.update(1 / 60, false);
      maxRiding = Math.max(maxRiding, commuters.riding);
      if (commuters.riding > 0) rode += 1;
    }
    expect(maxRiding).toBeGreaterThan(0);
    expect(rode).toBeGreaterThan(60);
    // nobody is lost: everyone is either riding or standing somewhere finite
    const out = new Float32Array(32);
    const n = commuters.positions(out);
    expect(n + commuters.riding).toBe(6);
    for (let k = 0; k < n * 2; k += 1) expect(Number.isFinite(out[k]!)).toBe(true);
  });
});
