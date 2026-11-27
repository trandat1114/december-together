import { addComponent, entityIndex, type Entity } from '../engine/ecs';
import { hexLinear } from '../engine/renderer/frame';
import { NET, type FirstSnowScene } from './firstSnow';
import type { NameTag } from './nameTags';
import { SantaFlight, type Rooftop } from './santa';
import { buildTowns } from './town';
import { Vehicles, type CarSpec, type Road } from './vehicles';
import { Villagers, type Person, type VillageCast } from './villagers';

/** Village life: townsfolk on every island, traffic on roads that cross the bridges, Santa's sleigh in the sky. */
export interface VillageLife {
  villagers: Villagers;
  islanders: Villagers[];
  vehicles: Vehicles | null;
  santa: SantaFlight | null;
  tags: NameTag[];
}

// Vietnamese names (owner request: Mỹ Ngọc and Thùy Trang must be in the village). Looks f/g are unique to them.
const MEN = ['Gia Huy', 'Quốc Bảo', 'Đức Minh', 'Tuấn Kiệt', 'Hoàng Nam', 'Đăng Khoa', 'Văn Long', 'Trọng Nhân', 'Hải Đăng', 'Quang Vinh', 'Nhật Minh', 'Việt Hoàng', 'Thành Đạt', 'Minh Khang', 'Bảo Long', 'Anh Tuấn'];
const WOMEN = ['Minh Anh', 'Bảo Châu', 'Khánh Linh', 'Hà My', 'Ngọc Hân', 'Phương Vy', 'Lan Chi', 'Thu Hà', 'Kim Ngân', 'Mai Anh', 'Diệu Linh', 'Tường Vi', 'Anh Thư', 'Yến Nhi', 'Cẩm Tú', 'Hồng Nhung'];
const GRANDMAS = ['Bà Tư', 'Bà Sáu', 'Bà Năm', 'Bà Hai', 'Bà Bảy'];
const GRANDPAS = ['Ông Ba', 'Ông Bảy', 'Ông Hai', 'Ông Tám', 'Ông Chín'];
const BOYS = ['Tí', 'Bin', 'Cốm', 'Bơ', 'Nấm', 'Su', 'Tũn', 'Bi'];
const GIRLS = ['Bé Na', 'Bông', 'Mít', 'Kem', 'Thỏ', 'Mây', 'Sóc', 'Na Na'];
const HEAD_TOP = 1.62;
const LANE = 0.62;

/** Santa's sky loop: low enough to stay in view, a figure of eight that crosses the main village twice. */
const SANTA_ROUTE: [number, number, number][] = [
  [6, 7.5, 6], [26, 8.5, 18], [44, 8, 4], [36, 8.5, -26], [14, 7.5, -16], [-6, 7, -6], [-30, 8.5, -16], [-40, 8.5, 14], [-14, 8, 30], [2, 7.5, 18],
];

export function installLife(scene: FirstSnowScene): VillageLife | null {
  const mesh = (id: string): number | undefined => scene.meshId(id);
  const lookIds = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j'];
  const look: Record<string, number> = {};
  for (const k of lookIds) {
    const m = mesh(`villager_${k}`);
    if (m !== undefined) look[k] = m;
  }
  const snowball = mesh('snowball_a');
  const cup = mesh('cup_a');
  if (['a', 'b', 'c', 'd', 'e'].some((k) => look[k] === undefined) || snowball === undefined || cup === undefined) return null;
  const pick = (k: string): number => look[k] ?? look.a!;
  let seed = 101;
  const adult = (k: string): Person => ({ mesh: pick(k), scale: k === 'i' || k === 'j' ? 0.69 : 0.72, seed: seed++, kind: 'adult' });
  const child = (k: string, scale = 0.5): Person => ({ mesh: pick(k), scale, seed: seed++, kind: 'child' });
  const ground = (x: number, z: number): number => scene.walkHeight(x, z);
  const towns = buildTowns(scene);

  // ---- main island
  const villagers = new Villagers(scene.world, scene.c, ground, towns.main, {
    wanderers: ['f', 'g', 'i', 'j', 'a', 'b', 'c', 'd', 'e', 'h', 'a', 'c'].map((k) => adult(k)),
    carolers: ['d', 'a', 'h', 'b'].map((k) => adult(k)),
    snowballKids: ['a', 'b', 'c', 'd', 'h'].map((k) => child(k)),
    skaters: [adult('e'), child('c', 0.55)],
    vendor: adult('a'),
  }, { snowball, cup });

  // ---- east islands (market, hamlet, workshop) and west islands (forest, lake, farm)
  const islanders: Villagers[] = [];
  const casts: [typeof towns.east, VillageCast, number][] = [
    [towns.east, {
      wanderers: ['a', 'h', 'b', 'i', 'c', 'd', 'j', 'e', 'b', 'h'].map((k) => adult(k)),
      carolers: ['h', 'd', 'a', 'c'].map((k) => adult(k)),
      snowballKids: ['b', 'e', 'd', 'h'].map((k) => child(k)),
      skaters: [],
      vendor: adult('c'),
    }, 501],
    [towns.west, {
      wanderers: ['c', 'd', 'j', 'a', 'h', 'e', 'i', 'b'].map((k) => adult(k)),
      carolers: [],
      snowballKids: ['a', 'h', 'c'].map((k) => child(k)),
      skaters: [adult('a'), adult('d'), adult('h'), child('e', 0.55)],
      vendor: adult('e'),
    }, 701],
  ];
  for (const [town, cast] of casts) {
    try {
      islanders.push(new Villagers(scene.world, scene.c, ground, town, cast, { snowball, cup }));
    } catch (e) {
      console.warn('[life] island town failed', e);
    }
  }

  // ---- traffic: both directions of the two island loops, and a bus round the roundabout
  const R1 = NET.road('R1');
  const R2 = NET.road('R2');
  const ring = NET.road('ring');
  const roads: Road[] = [];
  const cars: CarSpec[] = [];
  const van = mesh('van_a');
  const car = mesh('car_a');
  const bus = mesh('bus_a');
  const addRoad = (loop: [number, number][], busStop?: [number, number]): number => {
    roads.push({ loop, crosswalks: [], busStop });
    return roads.length - 1;
  };
  if (R1 && R2 && ring) {
    const r1f = addRoad(R1.lane(LANE, 1));
    const r1b = addRoad(R1.lane(LANE, -1));
    const r2f = addRoad(R2.lane(LANE, 1));
    const r2b = addRoad(R2.lane(LANE, -1));
    const rg = addRoad(ring.lane(LANE, -1), scene.spots.busStop);
    const push = (m: number | undefined, road: number, startT: number, speed: number, s: number, isBus = false): void => {
      if (m !== undefined) cars.push({ mesh: m, speed, seed: s, startT, road, bus: isBus });
    };
    push(van, r1f, 0.05, 1.8, 7);
    push(car, r1f, 0.55, 2.0, 9);
    push(car, r1b, 0.3, 2.0, 13);
    push(van, r1b, 0.8, 1.7, 15);
    push(car, r2f, 0.15, 2.0, 17);
    push(van, r2f, 0.65, 1.8, 19);
    push(car, r2b, 0.42, 2.0, 21);
    push(bus, rg, 0.0, 1.4, 11, true);
  }
  const vehicles = cars.length ? new Vehicles(scene.world, scene.c, ground, roads, cars) : null;

  // ---- Santa, eight reindeer (Rudolph leads) and the sleigh; visits chimneys all over the archipelago
  let santa: SantaFlight | null = null;
  const sleigh = mesh('sleigh_a');
  const reindeer = mesh('reindeer_a');
  const santaMesh = mesh('santa_a');
  const sparkle = mesh('sparkle_a');
  if (sleigh !== undefined && reindeer !== undefined && santaMesh !== undefined && sparkle !== undefined && scene.chimneys.length) {
    const rooftops: Rooftop[] = scene.chimneys.map(([x, y, z]) => ({ x: x + 0.9, z: z + 0.9, roofY: y - 0.7, chimney: [x, y, z] }));
    santa = new SantaFlight(scene.world, scene.c, { sleigh, reindeer, santa: santaMesh, sparkle, route: SANTA_ROUTE, rooftops, seed: 2512 });
    const rudolph = mesh('reindeer_b');
    const firstDeer = santa.entities.find((e) => scene.c.Renderable.mesh[entityIndex(e)] === reindeer);
    if (rudolph !== undefined && firstDeer !== undefined) scene.c.Renderable.mesh[entityIndex(firstDeer)] = rudolph;
  }
  const santaLights = santa ? [dynamicLight(scene, '#FF5040', 2.6, 2.0), dynamicLight(scene, '#FFC27A', 3.4, 1.8)] : [];
  const lightPos = new Float32Array(6);

  // ---- name tags
  const tags: NameTag[] = [];
  const used = new Set<string>();
  const take = (pool: string[], i: number): string => {
    for (let k = 0; k < pool.length; k++) {
      const n = pool[(i + k) % pool.length]!;
      if (!used.has(n)) return n;
    }
    return pool[i % pool.length]!;
  };
  let counter = 0;
  for (const v of [villagers, ...islanders]) {
    for (const e of v.entities) {
      const i = entityIndex(e);
      const m = scene.c.Renderable.mesh[i];
      const kid = scene.c.Transform.scale[i]! < 0.6;
      const k = lookIds.find((id) => look[id] === m) ?? 'a';
      let name: string;
      let accent = false;
      if (k === 'f' && !used.has('Mỹ Ngọc')) {
        name = 'Mỹ Ngọc';
        accent = true;
      } else if (k === 'g' && !used.has('Thùy Trang')) {
        name = 'Thùy Trang';
        accent = true;
      } else if (kid) name = take(/[dfgh]/.test(k) ? GIRLS : BOYS, counter);
      else if (k === 'i') name = take(GRANDMAS, counter);
      else if (k === 'j') name = take(GRANDPAS, counter);
      else name = take(/[dfgh]/.test(k) ? WOMEN : MEN, counter * 3);
      used.add(name);
      counter++;
      tags.push({ entity: e, name, height: HEAD_TOP, accent });
    }
  }
  if (santa && santaMesh !== undefined) {
    const s = santa.entities.find((e) => scene.c.Renderable.mesh[entityIndex(e)] === santaMesh);
    if (s !== undefined) tags.push({ entity: s, name: 'Ông già Noel', height: 1.6, accent: true });
  }

  const everyone = [villagers, ...islanders];
  const positions = new Float32Array(2 * 256);
  const scratch = new Float32Array(2 * 128);
  const carXZ = new Float32Array(2 * 16);
  const carHeading = new Float32Array(16);
  scene.tickers.push((dt, time, reducedMotion) => {
    const nc = vehicles ? vehicles.positions(carXZ, carHeading) : 0;
    let n = 0;
    for (const v of everyone) {
      v.setTraffic(carXZ, carHeading, nc);
      v.update(dt, time, reducedMotion);
      const k = Math.min(v.positions(scratch), (positions.length >> 1) - n);
      positions.set(scratch.subarray(0, k * 2), n * 2);
      n += k;
    }
    vehicles?.update(dt, time, positions, n);
    if (santa) {
      santa.update(dt, time, reducedMotion);
      santa.lights(lightPos);
      for (let k = 0; k < santaLights.length; k++) {
        const i = entityIndex(santaLights[k]!);
        scene.c.Transform.x[i] = lightPos[k * 3]!;
        scene.c.Transform.y[i] = lightPos[k * 3 + 1]!;
        scene.c.Transform.z[i] = lightPos[k * 3 + 2]!;
      }
    }
  });
  return { villagers, islanders, vehicles, santa, tags };
}

function dynamicLight(scene: FirstSnowScene, hex: string, radius: number, intensity: number): Entity {
  const e = scene.world.create();
  const [r, g, b] = hexLinear(hex);
  addComponent(scene.c.Transform, e, { x: 0, y: -50, z: 0, rotY: 0, scale: 1 });
  addComponent(scene.c.Light, e, { r, g, b, intensity, radius, offsetY: 0 });
  return e;
}
