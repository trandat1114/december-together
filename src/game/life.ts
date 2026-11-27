import type { FirstSnowScene } from './firstSnow';
import { buildTown } from './town';
import { Vehicles, type CarSpec } from './vehicles';
import { Villagers, type Person, type VillageCast } from './villagers';

/** Village life: townsfolk with Christmas activities and a few vehicles on the ring road. */
export interface VillageLife {
  villagers: Villagers;
  vehicles: Vehicles | null;
}

export function installLife(scene: FirstSnowScene): VillageLife | null {
  const mesh = (id: string): number | undefined => scene.meshId(id);
  const looks = ['a', 'b', 'c', 'd', 'e'].map((k) => mesh(`villager_${k}`));
  const snowball = mesh('snowball_a');
  const cup = mesh('cup_a');
  if (looks.some((m) => m === undefined) || snowball === undefined || cup === undefined) return null;
  let seed = 101;
  const adult = (i: number): Person => ({ mesh: looks[i % 5]!, scale: 0.72, seed: seed++, kind: 'adult' });
  const child = (i: number): Person => ({ mesh: looks[(i + 2) % 5]!, scale: 0.5, seed: seed++, kind: 'child' });
  const cast: VillageCast = {
    wanderers: Array.from({ length: 10 }, (_, i) => adult(i)),
    carolers: Array.from({ length: 4 }, (_, i) => adult(i + 3)),
    snowballKids: Array.from({ length: 5 }, (_, i) => child(i)),
    skaters: [adult(2), { ...child(4), scale: 0.55 }],
    vendor: adult(1),
  };
  const town = buildTown(scene);
  const ground = (x: number, z: number): number => scene.walkHeight(x, z);
  const villagers = new Villagers(scene.world, scene.c, ground, town, cast, { snowball, cup });

  const cars: CarSpec[] = [];
  const van = mesh('van_a');
  const car = mesh('car_a');
  const bus = mesh('bus_a');
  if (van !== undefined) cars.push({ mesh: van, speed: 1.7, seed: 7, startT: 0 });
  if (car !== undefined) cars.push({ mesh: car, speed: 1.9, seed: 9, startT: 0.36 });
  if (bus !== undefined) cars.push({ mesh: bus, speed: 1.4, seed: 11, bus: true, startT: 0.68 });
  const vehicles = cars.length
    ? new Vehicles(scene.world, scene.c, ground, {
        loop: scene.streets.roadLoop(),
        crosswalks: scene.streets.crosswalkSegments(),
        busStop: scene.spots.busStop,
      }, cars)
    : null;

  const positions = new Float32Array(2 * 64);
  scene.tickers.push((dt, time, reducedMotion) => {
    villagers.update(dt, time, reducedMotion);
    const n = villagers.positions(positions);
    vehicles?.update(dt, time, positions, n);
  });
  return { villagers, vehicles };
}
