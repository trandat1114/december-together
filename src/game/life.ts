import { addComponent, entityIndex, type Entity } from '../engine/ecs';
import { hexLinear } from '../engine/renderer/frame';
import { NET, railCrossings, type FirstSnowScene } from './firstSnow';
import { SignalHeads, TrafficSignals, townLaneGraph, townSignals } from './traffic/signals';
import { buildSignalLens } from './traffic/signalMesh';
import { Traffic, type TrafficSpec } from './traffic/traffic';
import { spurLoopLane } from './roads';
import { LaneGraph } from './traffic/laneGraph';
import { RailSystem } from './rail/rail';
import { RAIL_ROUTE, RAIL_ROUTE_INNER, RAIL_STATION_DISTANCE, RAIL_STATION_DISTANCE_INNER } from './rail/railMesh';
import { buildBarrierArm, buildCrossingLamp } from './rail/railMesh';
import { CROSSING_LAYOUT, CROSSING_SOON, CrossingGates, CrossingStates, type LevelCrossing } from './rail/crossings';
import type { NameTag } from './nameTags';
import { Bicycles, buildBikeLightMesh, type BikeSpec } from './bicycles';
import { buildExhaustFlameMesh, buildExhaustSmokeMesh, buildMotorbikeMesh, buildMotorbikeWheelieMesh } from './motorbikes';
import { MotorbikeRideStory } from './motorbikeStory';
import type { Road } from './roads';
import { Pigeons } from './pigeons';
import { RIG, decodeRig } from './rig';
import { SantaFlight, buildLadderSegment, buildReinBead, type Rooftop } from './santa';
import { buildTowns } from './town';
import { Audience } from './audience';
import { Promenade } from './promenade';
import { CampfireCircle } from './campfire';
import { LeafFall, buildLeaf } from './leaves';
import { Villagers, type Person, type Role, type VillageCast } from './villagers';
import { ISLAND_LINE, LINE_Y } from './rail/islandLine';
import { Commuters } from './commuters';
import { CatDecor } from './catDecor';

/** Village life: local island towns, train commuters, traffic on the planned roads, and Santa's sleigh in the sky. */
export interface VillageLife {
  villagers: Villagers;
  /** Click-to-follow cast; NPCs in the other groups remain ordinary background life. */
  mainCharacters: readonly Entity[];
  islanders: Villagers[];
  audience: Audience | null;
  promenade: Promenade | null;
  vehicles: Traffic | null;
  rail: RailSystem | null;
  /** the level crossings on the town railway (state machines; their booms and lamps are entities) */
  crossings: CrossingStates | null;
  /** the traffic lights at the street junctions (controllers; their lit lenses are entities) */
  signals: TrafficSignals | null;
  /** the elevated Island Line (its own system: road traffic never waits for it) and its passengers */
  islandRail: RailSystem | null;
  commuters: Commuters | null;
  santa: SantaFlight | null;
  bikes: Bicycles | null;
  motorbikeStory: MotorbikeRideStory | null;
  catDecor: CatDecor | null;
  tags: NameTag[];
  /** set by the app: a bicycle bell rang at (x, z) */
  onBikeBell?: (x: number, z: number) => void;
}

// Vietnamese names (owner request: Mỹ Ngọc and Thùy Trang must be in the village). Looks f/g are unique to them.
const MEN = ['Gia Huy', 'Quốc Bảo', 'Đức Minh', 'Tuấn Kiệt', 'Hoàng Nam', 'Đăng Khoa', 'Văn Long', 'Trọng Nhân', 'Hải Đăng', 'Quang Vinh', 'Nhật Minh', 'Việt Hoàng', 'Thành Đạt', 'Minh Khang', 'Bảo Long', 'Anh Tuấn'];
const WOMEN = ['Minh Anh', 'Bảo Châu', 'Khánh Linh', 'Hà My', 'Ngọc Hân', 'Phương Vy', 'Lan Chi', 'Thu Hà', 'Kim Ngân', 'Mai Anh', 'Diệu Linh', 'Tường Vi', 'Anh Thư', 'Yến Nhi', 'Hồng Nhung'];
const GRANDMAS = ['Bà Tư', 'Bà Sáu', 'Bà Hai', 'Bà Bảy'];
// named cyclists (owner request): Thanh Hưng gives cô Năm a ride, Minh Wang gives Cẩm Tú a ride
// more riders (owner): some alone, some giving someone a lift; names drawn from the village pools
const GREEN_BIKE_TINT = 0xff78d65c;
type CycleCast = {
  id?: string;
  vehicle?: 'bicycle' | 'motorbike';
  rider: [string, string];
  passenger?: [string, string];
  bike: string;
  tint?: number;
  sparkle?: boolean;
  lights?: boolean;
  exhaustSmoke?: boolean;
  exhaustTargetId?: string;
  headLift?: number;
  saddleY?: number;
  passengerOffset?: number;
  laneOffset?: number;
  road: string;
  dir: 1 | -1;
  startT: number;
  speed: number;
  fastSpeed?: number;
  overtake?: boolean;
};

const CYCLISTS: CycleCast[] = [
  {
    id: 'thanh-hung-bike', rider: ['Thanh Hưng', 'a'], passenger: ['cô Năm', 'd'], bike: 'bicycle_a', road: 'ring', dir: -1,
    startT: 0.3, speed: 1.35,
  },
  { rider: ['Minh Wang', 'e'], passenger: ['Cẩm Tú', 'h'], bike: 'bicycle_b', road: 'ring_farm', dir: 1, startT: 0.02, speed: 1.6 },
  // Mỹ Ngọc and Thùy Trang are the two named walking heroes. Do not spawn second copies of them as bicycle riders;
  // the anonymous cyclists below keep cycling alive while each named character remains a single entity.
  { rider: ['', 'f'], bike: 'bicycle_b', tint: GREEN_BIKE_TINT, sparkle: true, lights: true, headLift: 1, road: 'ring', dir: 1, startT: 0.58, speed: 1.45 },
  { rider: ['', 'g'], bike: 'bicycle_a', sparkle: true, lights: true, headLift: 1, road: 'ring_market', dir: -1, startT: 0.62, speed: 1.45 },
  { rider: ['', 'c'], bike: 'bicycle_b', road: 'ring', dir: -1, startT: 0.75, speed: 1.55 },
  { rider: ['', 'h'], passenger: ['', 'b'], bike: 'bicycle_a', road: 'ring_hamlet', dir: 1, startT: 0.4, speed: 1.4 },
  { rider: ['', 'b'], bike: 'bicycle_a', road: 'ring_workshop', dir: -1, startT: 0.15, speed: 1.7 },
  { rider: ['', 'd'], passenger: ['', 'a'], bike: 'bicycle_b', road: 'ring_forest', dir: -1, startT: 0.55, speed: 1.35 },
  { rider: ['', 'j'], bike: 'bicycle_a', road: 'ring_lake', dir: 1, startT: 0.7, speed: 1.2 },
];
const MOTORBIKE_RIDE: CycleCast = {
  id: 'nhanle01-motorbike',
  vehicle: 'motorbike',
  rider: ['nhanle01', 'e'],
  bike: 'motorbike-pkl',
  road: 'ring',
  dir: -1,
  startT: 0.3,
  speed: 1.35,
  fastSpeed: 2.9,
  laneOffset: 1.1,
  saddleY: 0.59,
  passengerOffset: 0.34,
  exhaustSmoke: true,
  exhaustTargetId: 'thanh-hung-bike',
  overtake: true,
};
const GRANDPAS = ['Ông Ba', 'Ông Bảy', 'Ông Hai', 'Ông Tám', 'Ông Chín'];
const BOYS = ['Tí', 'Bin', 'Cốm', 'Bơ', 'Nấm', 'Su', 'Tũn', 'Bi'];
const GIRLS = ['Bé Na', 'Bông', 'Mít', 'Kem', 'Thỏ', 'Mây', 'Sóc', 'Na Na'];
const HEAD_TOP = 1.62;
/** outer lane of the wide roundabout (bikes ride further out, at half - 0.35) */
export const RING_LANE = 0.95;
const MOTORBIKE_LANE_OFFSET = 1.1;
let motorbikeGraph: LaneGraph | null = null;

function appendLane(out: [number, number][], points: readonly [number, number][]): void {
  for (const point of points) {
    const last = out[out.length - 1];
    if (!last) {
      out.push([point[0], point[1]]);
      continue;
    }
    const dx = point[0] - last[0];
    const dz = point[1] - last[1];
    const d = Math.hypot(dx, dz);
    if (d < 0.08) continue;
    // Junction sample spacing differs between the ring, boulevard and avenues. Fill only the small transition so
    // the motorbike follows a continuous asphalt line instead of visibly jumping between two road splines.
    const steps = Math.ceil(d / 0.35);
    for (let k = 1; k < steps; k += 1) out.push([last[0] + (dx * k) / steps, last[1] + (dz * k) / steps]);
    out.push([point[0], point[1]]);
  }
}

function roadLanePoint(road: Road, s: number, dir: 1 | -1, offset: number): [number, number] {
  const p = road.at(s);
  return [p.x - p.tz * offset * dir, p.z + p.tx * offset * dir];
}

function townMotorbikeGraph(): LaneGraph {
  return motorbikeGraph ?? (motorbikeGraph = new LaneGraph(NET, MOTORBIKE_LANE_OFFSET));
}

function nearestRoadNode(graph: LaneGraph, road: Road, s: number, dir: 1 | -1, offset: number): number {
  const [x, z] = roadLanePoint(road, s, dir, offset);
  let best = -1;
  let distance = Infinity;
  for (const node of graph.nodes) {
    if (node.road !== road.index || node.dir !== dir || !graph.routableNode(node.id)) continue;
    const d = (node.x - x) ** 2 + (node.z - z) ** 2;
    if (d < distance) {
      distance = d;
      best = node.id;
    }
  }
  return best >= 0 ? best : graph.nearest(x, z, dir);
}

function appendGraphLeg(out: [number, number][], graph: LaneGraph, from: number, to: number): boolean {
  const route = graph.route(from, to);
  if (route.length < 2) return false;
  for (const id of route) {
    const node = graph.node(id);
    appendLane(out, [[node.x, node.z]]);
  }
  return true;
}

function rotatedRoadLoop(road: Road, offset: number, dir: 1 | -1, s: number): [number, number][] {
  const points = road.lane(offset, dir);
  const p = road.at(s);
  const tx = p.x - p.tz * offset * dir;
  const tz = p.z + p.tx * offset * dir;
  let start = 0;
  let best = Infinity;
  for (let i = 0; i < points.length; i += 1) {
    const d = Math.hypot(points[i]![0] - tx, points[i]![1] - tz);
    if (d < best) {
      best = d;
      start = i;
    }
  }
  return [...points.slice(start), ...points.slice(0, start)];
}

/** Main-town tour: ring, both avenues, and the full boulevard, with real spline transitions at every junction. */
function fallbackTownMotorbikeLane(offset: number, dir: 1 | -1, startT: number): [number, number][] {
  const ring = NET.road('ring');
  const boulevard = NET.road('boulevard');
  const east = NET.road('avenueEast');
  const west = NET.road('avenueWest');
  if (!ring || !boulevard || !east || !west) return ring?.lane(offset, dir) ?? [];
  // Road.lane reverses the sampled array for dir -1, so the same authored startT is measured from the opposite end.
  // Keep nhanle01 beside Thanh Hưng at the opening beat while still touring the full network in that direction.
  const normalizedStart = Math.max(0, Math.min(1, startT));
  const ringStart = ring.length * (dir === 1 ? normalizedStart : 1 - normalizedStart);
  const ringEast = ring.nearestS(east.samples[0]!.x, east.samples[0]!.z);
  const ringWest = ring.nearestS(west.samples[0]!.x, west.samples[0]!.z);
  const boulevardEast = boulevard.nearestS(east.samples[east.samples.length - 1]!.x, east.samples[east.samples.length - 1]!.z);
  const boulevardWest = boulevard.nearestS(west.samples[west.samples.length - 1]!.x, west.samples[west.samples.length - 1]!.z);
  const out: [number, number][] = [];
  appendLane(out, ring.laneRange(offset, dir, ringStart, ringEast));
  appendLane(out, east.laneRange(offset, 1, 0, east.length));
  appendLane(out, rotatedRoadLoop(boulevard, offset, 1, boulevardEast));
  appendLane(out, east.laneRange(offset, -1, east.length, 0));
  appendLane(out, rotatedRoadLoop(ring, offset, -1, ringEast));
  appendLane(out, west.laneRange(offset, 1, 0, west.length));
  appendLane(out, rotatedRoadLoop(boulevard, offset, -1, boulevardWest));
  appendLane(out, west.laneRange(offset, -1, west.length, 0));
  appendLane(out, ring.laneRange(offset, 1, ringWest, ringStart));
  const first = out[0];
  const last = out[out.length - 1];
  if (first && last) {
    const dx = first[0] - last[0];
    const dz = first[1] - last[1];
    const steps = Math.ceil(Math.hypot(dx, dz) / 0.35);
    for (let k = 1; k < steps; k += 1) out.push([last[0] + (dx * k) / steps, last[1] + (dz * k) / steps]);
  }
  return out;
}

/** Main-town tour through the same curved junction connectors used by cars, so a PKL does not cut across T-junctions. */
function townMotorbikeLane(offset: number, dir: 1 | -1, startT: number): [number, number][] {
  const ring = NET.road('ring');
  const boulevard = NET.road('boulevard');
  const east = NET.road('avenueEast');
  const west = NET.road('avenueWest');
  if (!ring || !boulevard || !east || !west) return fallbackTownMotorbikeLane(offset, dir, startT);

  const normalizedStart = Math.max(0, Math.min(1, startT));
  const ringStart = ring.length * (dir === 1 ? normalizedStart : 1 - normalizedStart);
  const ringEast = ring.nearestS(east.samples[0]!.x, east.samples[0]!.z);
  const ringWest = ring.nearestS(west.samples[0]!.x, west.samples[0]!.z);
  const boulevardEast = boulevard.nearestS(east.samples[east.samples.length - 1]!.x, east.samples[east.samples.length - 1]!.z);
  const boulevardWest = boulevard.nearestS(west.samples[west.samples.length - 1]!.x, west.samples[west.samples.length - 1]!.z);
  const graph = townMotorbikeGraph();
  const start = nearestRoadNode(graph, ring, ringStart, dir, offset);
  const goals = [
    nearestRoadNode(graph, east, 0, 1, offset),
    nearestRoadNode(graph, boulevard, boulevardEast, 1, offset),
    nearestRoadNode(graph, boulevard, boulevardWest, 1, offset),
    nearestRoadNode(graph, west, west.length, -1, offset),
    nearestRoadNode(graph, ring, ringStart, dir, offset),
  ];
  if (start < 0 || goals.some((goal) => goal < 0)) return fallbackTownMotorbikeLane(offset, dir, startT);
  const out: [number, number][] = [];
  let current = start;
  for (const goal of goals) {
    if (!appendGraphLeg(out, graph, current, goal)) return fallbackTownMotorbikeLane(offset, dir, startT);
    current = goal;
  }
  const first = out[0];
  const last = out[out.length - 1];
  if (first && last && Math.hypot(first[0] - last[0], first[1] - last[1]) < 0.08) out.pop();
  return out.length > 8 ? out : fallbackTownMotorbikeLane(offset, dir, startT);
}

export function installLife(
  scene: FirstSnowScene,
  onScenarioNotice: (message: string, seconds: number) => void = () => {},
): VillageLife | null {
  const mesh = (id: string): number | undefined => scene.meshId(id);
  const lookIds = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j', 'k', 'l', 'm', 'n', 'o', 'p', 'q'];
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
  const rgb = (r: number, g: number, b: number): number => (r | (g << 8) | (b << 16)) >>> 0;
  // Each imported villager source already has its own silhouette. These restrained palette shifts make the cast read
  // as separate winter outfits instead of one duplicated base model; heroes get the more saturated signature tones.
  const npcTints = [rgb(255, 250, 244), rgb(240, 248, 255), rgb(255, 244, 229), rgb(245, 238, 255), rgb(236, 252, 242), rgb(255, 239, 244), rgb(244, 244, 255), rgb(255, 248, 226)];
  const heroTints = [rgb(255, 224, 190), rgb(190, 231, 255), rgb(255, 211, 130), rgb(220, 196, 255)];
  /** one person with a role (DT-17a needs-driven AI); elders are looks i/j */
  const person = (k: string, role: Role, kind: 'adult' | 'child' = 'adult', scale?: number): Person => ({
    mesh: pick(k),
    scale: scale ?? (kind === 'child' ? 0.56 : k === 'i' || k === 'j' ? 0.77 : 0.8),
    seed: seed++,
    kind,
    role,
    tint: npcTints[Math.max(0, lookIds.indexOf(k)) % npcTints.length],
  });
  let heroStyle = 0;
  const hero = (k: string, role: Role, kind: 'adult' | 'child' = 'adult', scale?: number): Person => {
    const p = person(k, role, kind, scale);
    p.hero = true;
    p.tint = heroTints[heroStyle++ % heroTints.length];
    return p;
  };
  /** friends do things together (snowball duels, swings, walks) */
  const friends = (list: Person[], a: number, b: number): void => {
    list[a]!.friend = b;
    list[b]!.friend = a;
  };
  /** someone added by the lively pass: own seeds (3001…), so nobody else's seed or choices change */
  let newSeed = 3001;
  const newcomer = (k: string, role: Role, kind: 'adult' | 'child' = 'adult'): Person => {
    const p = person(k, role, kind);
    seed -= 1;
    p.seed = newSeed++;
    return p;
  };
  const ground = (x: number, z: number): number => scene.walkHeight(x, z);
  const towns = buildTowns(scene);

  // ---- main island: named riders are created in CYCLISTS; carolers on the stage, kids, skaters, a shoveller
  const mainPeople: Person[] = [
    hero('f', 'stroller'), hero('g', 'stroller'),
    person('i', 'elder'), person('j', 'elder'),
    ...['a', 'b', 'c', 'd', 'e', 'h', 'a', 'c'].map((k) => person(k, 'stroller')),
    ...['n', 'o', 'p', 'q'].map((k) => person(look[k] !== undefined ? k : 'a', 'caroler')),
    ...['a', 'b', 'c', 'd', 'h'].map((k) => person(k, 'kid', 'child')),
    hero('l', 'skater'), person('m', 'skater', 'child', 0.6),
    hero('k', 'shoveler'),
    person('a', 'vendor'),
    ...['e', 'b', 'h', 'c', 'd', 'a'].map((k) => person(k, 'kid', 'child')),
  ];
  friends(mainPeople, 25, 26);
  friends(mainPeople, 27, 28);
  friends(mainPeople, 29, 30);
  friends(mainPeople, 0, 1);
  friends(mainPeople, 2, 3);
  friends(mainPeople, 16, 17);
  friends(mainPeople, 18, 19);
  friends(mainPeople, 21, 22);
  // the lively pass: two more strollers and two friends out playing
  mainPeople.push(...['d', 'h'].map((k) => newcomer(k, 'stroller')), newcomer('c', 'kid', 'child'), newcomer('a', 'kid', 'child'));
  friends(mainPeople, mainPeople.length - 2, mainPeople.length - 1);
  const villagers = new Villagers(scene.world, scene.c, ground, towns.main, { people: mainPeople }, { snowball, cup });

  // ---- east islands (market, hamlet, workshop) and west islands (forest, lake, farm)
  const eastPeople: Person[] = [
    ...['a', 'h', 'b', 'c', 'd', 'e', 'b', 'h'].map((k) => person(k, 'stroller')),
    person('i', 'elder'), person('j', 'elder'),
    ...['p', 'q', 'n', 'o'].map((k) => person(look[k] !== undefined ? k : 'a', 'caroler')),
    ...['b', 'e', 'd', 'h'].map((k) => person(k, 'kid', 'child')),
    person('c', 'vendor'),
  ];
  friends(eastPeople, 8, 9);
  friends(eastPeople, 14, 15);
  friends(eastPeople, 16, 17);
  const westPeople: Person[] = [
    ...['c', 'd', 'a', 'h', 'e', 'b'].map((k) => person(k, 'stroller')),
    person('j', 'elder'), person('i', 'elder'),
    ...['a', 'h', 'c'].map((k) => person(k, 'kid', 'child')),
    person('l', 'skater'), person('m', 'skater'), person('l', 'skater'), person('m', 'skater', 'child', 0.6),
    person('e', 'vendor'),
  ];
  friends(westPeople, 6, 7);
  friends(westPeople, 8, 9);
  friends(westPeople, 11, 12);
  // the lively pass: more people on the satellites, and the mall and eco islands' own towns (town.ts): shoppers at
  // the Christmas market and the Ferris wheel, hikers at the ranger lodge, the cocoa hut and the lookout
  eastPeople.push(newcomer('h', 'kid', 'child'), newcomer('b', 'kid', 'child'));
  friends(eastPeople, eastPeople.length - 2, eastPeople.length - 1);
  westPeople.push(newcomer('b', 'stroller'), newcomer('i', 'elder'));
  const mallPeople: Person[] = [
    ...['e', 'a', 'h', 'c', 'k'].map((k) => newcomer(k, 'stroller')),
    newcomer('j', 'elder'),
    ...['d', 'a'].map((k) => newcomer(k, 'kid', 'child')),
    newcomer('b', 'vendor'),
  ];
  friends(mallPeople, 6, 7);
  const ecoPeople: Person[] = [
    ...['l', 'c', 'm', 'e'].map((k) => newcomer(k, 'stroller')),
    ...['b', 'e'].map((k) => newcomer(k, 'kid', 'child')),
    newcomer('h', 'vendor'),
  ];
  friends(ecoPeople, 4, 5);
  const islanders: Villagers[] = [];
  const casts: [typeof towns.east, VillageCast, number][] = [
    [towns.east, { people: eastPeople }, 501],
    [towns.west, { people: westPeople }, 701],
    ...(towns.mall ? [[towns.mall, { people: mallPeople }, 901] as [typeof towns.east, VillageCast, number]] : []),
    ...(towns.eco ? [[towns.eco, { people: ecoPeople }, 1101] as [typeof towns.east, VillageCast, number]] : []),
  ];
  for (const [town, cast] of casts) {
    try {
      islanders.push(new Villagers(scene.world, scene.c, ground, town, cast, { snowball, cup }));
    } catch (e) {
      console.warn('[life] island town failed', e);
    }
  }

  // ---- traffic: graph-routed cars over every authored road; the old fixed-loop
  // implementation remains available in vehicles.ts for regression coverage.
  // the lane graph the scene already built for the traffic-light plan (same lane offset)
  const trafficGraph = townLaneGraph(NET);
  // body sizes from the models (half length along +z, half width), so queues keep real gaps and the bus fits
  const trafficKinds = (['car_a', 'van_a', 'bus_a'] as const)
    .map((id) => ({ mesh: mesh(id), b: scene.meshBounds(id) }))
    .filter((k): k is { mesh: number; b: { min: number[]; max: number[] } | undefined } => k.mesh !== undefined);
  const trafficSpecs: TrafficSpec[] = [];
  if (trafficKinds.length > 0 && trafficGraph.size > 0) {
    for (let i = 0; i < 40; i += 1) {
      const seed = 700 + i * 19;
      const kind = trafficKinds[i % trafficKinds.length]!;
      trafficSpecs.push({
        mesh: kind.mesh,
        halfLength: kind.b ? (kind.b.max[2]! - kind.b.min[2]!) / 2 : undefined,
        halfWidth: kind.b ? (kind.b.max[0]! - kind.b.min[0]!) / 2 : undefined,
        speed: 1.35 + (i % 5) * 0.12,
        seed,
        start: trafficGraph.destination(seed),
        destination: trafficGraph.destination(seed + 131),
      });
    }
  }
  const vehicles = trafficSpecs.length ? new Traffic(scene.world, scene.c, ground, trafficGraph, trafficSpecs) : null;
  const trainMesh = scene.meshId('train_red');
  // two red trains: a locomotive and three cars each (Blender train_a / train_b), each on its own track
  const loco = scene.meshId('train_a');
  const coach = scene.meshId('train_b');
  const consist = loco !== undefined && coach !== undefined ? [{ mesh: loco, length: 3.4 }, { mesh: coach, length: 3.6 }, { mesh: coach, length: 3.6 }, { mesh: coach, length: 3.6 }] : undefined;
  const rail = trainMesh === undefined ? null : new RailSystem(scene.world, scene.c, ground, [
    { id: 'town-loop-outer', points: RAIL_ROUTE, closed: true, blocks: 12 },
    { id: 'town-loop-inner', points: RAIL_ROUTE_INNER, closed: true, blocks: 12 },
  ], [
    { id: 'main-station-outer', track: 'town-loop-outer', distance: RAIL_STATION_DISTANCE, dwell: 7 },
    { id: 'main-station-inner', track: 'town-loop-inner', distance: RAIL_STATION_DISTANCE_INNER, dwell: 7 },
  ], [
    { mesh: trainMesh, speed: 3.2, seed: 901, track: 'town-loop-outer', startT: 0.1, cars: consist, gap: 0.35 },
    { mesh: trainMesh, speed: 3.0, seed: 907, track: 'town-loop-inner', startT: 0.58, cars: consist, gap: 0.35 },
  ]);
  // ---- level crossings: booms that come down, flashing lamps, and everyone waiting for the train (rail/crossings.ts)
  const levelCrossings: LevelCrossing[] = rail ? railCrossings().map(([x, z, rx, rz, half, road]) => ({ x, z, rx, rz, half, road })) : [];
  const crossings = rail && levelCrossings.length ? new CrossingStates(levelCrossings, rail) : null;
  const gateMeshes = crossings
    ? { arm: scene.addMesh(buildBarrierArm(), 'barrier-arm'), lamp: scene.addMesh(buildCrossingLamp(), 'crossing-lamp') }
    : null;
  const gates = gateMeshes ? new CrossingGates(scene.world, scene.c, levelCrossings, gateMeshes) : null;
  const crossingFlags = new Uint8Array(levelCrossings.length);
  const walkWait = new Uint8Array(levelCrossings.length);
  vehicles?.setCrossings(levelCrossings);
  // ---- traffic lights at the street junctions (traffic/signals.ts): controllers, lit lenses, and vehicles obeying
  const signalPlan = townSignals(NET);
  const signals = vehicles && signalPlan.approaches.length ? new TrafficSignals(signalPlan) : null;
  const lensMeshes = [0, 1, 2].map((k) => scene.addMesh(buildSignalLens(k), `signal-lens-${k}`)) as [number, number, number];
  const signalHeads = signals ? new SignalHeads(scene.world, scene.c, signalPlan, lensMeshes) : null;
  const signalDemand = new Uint8Array(signalPlan.approaches.length);
  if (signals) vehicles?.setSignals(signalPlan.approaches);
  const walkZones = levelCrossings.map((c) => ({ x: c.x, z: c.z, rx: c.rx, rz: c.rz, waitU: CROSSING_LAYOUT.walkU, halfV: c.half + 0.4 }));
  for (const v of [villagers, ...islanders]) v.setRailCrossings(walkZones, walkWait);

  // ---- the Island Line: two cream-and-pine trains round the archipelago, stopping at every island's station
  const lineConsist = loco !== undefined && coach !== undefined ? [{ mesh: loco, length: 3.4 }, { mesh: coach, length: 3.6 }, { mesh: coach, length: 3.6 }] : undefined;
  // a train stops with its middle car at the platform centre (its front is 3.9 m on)
  const islandRail = trainMesh === undefined || !scene.lineStations.length ? null : new RailSystem(scene.world, scene.c, ground,
    [{ id: 'island-line', points: ISLAND_LINE.points, closed: true, blocks: 36, height: LINE_Y }],
    ISLAND_LINE.stations.map((st) => ({ id: st.id, track: 'island-line', distance: st.s + 3.9, dwell: 9 })),
    [
      { mesh: trainMesh, speed: 3.6, seed: 951, track: 'island-line', startT: 0.05, cars: lineConsist, gap: 0.35 },
      { mesh: trainMesh, speed: 3.6, seed: 957, track: 'island-line', startT: 0.55, cars: lineConsist, gap: 0.35 },
    ]);
  // three commuters live by each station and ride the line to the other islands
  const commuterLooks = ['a', 'b', 'c', 'd', 'e', 'h', 'k', 'l', 'm', 'i', 'j'];
  const commuters = islandRail ? new Commuters(scene.world, scene.c, ground, scene.lineStations, islandRail,
    scene.lineStations.flatMap((_, home) => [0, 1, 2].map((k) => {
      const look = commuterLooks[(home * 3 + k) % commuterLooks.length]!;
      return { mesh: pick(look), scale: look === 'i' || look === 'j' ? 0.77 : 0.8, home };
    })), 2207) : null;

  // ---- Santa, eight reindeer (Rudolph leads) and the sleigh; visits chimneys all over the archipelago
  let santa: SantaFlight | null = null;
  const sleigh = mesh('sleigh_a');
  const reindeer = mesh('reindeer_a');
  const santaMesh = mesh('santa_a');
  const sparkle = mesh('sparkle_a');
  const bikeLights = scene.addMesh(buildBikeLightMesh(), 'my-ngoc-bike-lights');
  const motorbikeMesh = scene.addMesh(buildMotorbikeMesh(), 'motorbike-pkl');
  const motorbikeWheelieMesh = scene.addMesh(buildMotorbikeWheelieMesh(), 'motorbike-pkl-wheelie');
  const exhaustSmoke = scene.addMesh(buildExhaustSmokeMesh(), 'motorbike-exhaust-smoke');
  const exhaustFlame = scene.addMesh(buildExhaustFlameMesh(), 'motorbike-exhaust-flame');
  if (sleigh !== undefined && reindeer !== undefined && santaMesh !== undefined && sparkle !== undefined && scene.rooftops.length) {
    const rooftops: Rooftop[] = scene.rooftops.map((r) => ({ ...r }));
    const gifts = ['gift_a', 'gift_b', 'gift_c'].map(mesh).filter((m): m is number => m !== undefined);
    const rein = scene.addMesh(buildReinBead(), 'rein-bead');
    const ladder = scene.addMesh(buildLadderSegment(), 'ladder-segment');
    santa = new SantaFlight(scene.world, scene.c, { sleigh, reindeer, santa: santaMesh, sparkle, rein, ladder, gifts, rooftops, obstacles: scene.tall, start: [4, 7.5, 18], seed: 2512 });
    const rudolph = mesh('reindeer_b');
    const firstDeer = santa.entities.find((e) => scene.c.Renderable.mesh[entityIndex(e)] === reindeer);
    if (rudolph !== undefined && firstDeer !== undefined) scene.c.Renderable.mesh[entityIndex(firstDeer)] = rudolph;
  }
  // ---- bicycles near the curb (cars give way to them)
  const boulevard = NET.road('boulevard');
  const lifeRef: { onBikeBell?: (x: number, z: number) => void } = {};
  const cycleRoster = [...CYCLISTS, MOTORBIKE_RIDE];
  const bikeSpecs: BikeSpec[] = cycleRoster.flatMap((cy) => {
    const road = NET.road(cy.road);
    const bm = cy.vehicle === 'motorbike' ? motorbikeMesh : mesh(cy.bike);
    if (!road || bm === undefined) return [];
    return [{
      id: cy.id,
      vehicle: cy.vehicle,
      bike: bm,
      tint: cy.tint,
      sparkle: cy.sparkle ? sparkle : undefined,
      lights: cy.lights ? bikeLights : undefined,
      exhaustSmoke: cy.exhaustSmoke ? exhaustSmoke : undefined,
      exhaustFlame: cy.vehicle === 'motorbike' ? exhaustFlame : undefined,
      exhaustTargetId: cy.exhaustTargetId,
      wheelieBike: cy.vehicle === 'motorbike' ? motorbikeWheelieMesh : undefined,
      overtake: cy.overtake,
      rider: { mesh: pick(cy.rider[1]), scale: 0.8, headLift: cy.headLift },
      passenger: cy.passenger ? { mesh: pick(cy.passenger[1]), scale: 0.78 } : undefined,
      saddleY: cy.saddleY,
      passengerOffset: cy.passengerOffset,
      lane: cy.vehicle === 'motorbike'
        ? townMotorbikeLane(cy.laneOffset ?? 1.1, cy.dir, cy.startT)
        : road.spec.id === 'ring'
        ? road.lane(cy.laneOffset ?? road.half - 0.35, cy.dir)
        : boulevard && !road.spec.closed ? spurLoopLane(road, boulevard, 1.3, cy.dir) : road.lane(0.98, cy.dir),
      speed: cy.speed,
      fastSpeed: cy.fastSpeed,
      startT: cy.vehicle === 'motorbike' ? 0 : cy.startT,
    }];
  });
  const bikes = bikeSpecs.length ? new Bicycles(scene.world, scene.c, ground, bikeSpecs, (x, z) => lifeRef.onBikeBell?.(x, z)) : null;
  const motorbikeStory = bikes ? new MotorbikeRideStory(bikes, onScenarioNotice) : null;
  const catDecor = new CatDecor(scene);
  // the zebras, where cyclists stop while someone crosses
  bikes?.setZebras(NET.crossings.flatMap((cr) => {
    const r = NET.road(cr.road);
    if (!r) return [];
    const p = r.at(cr.s);
    return [{ x: p.x, z: p.z, tx: p.tx, tz: p.tz, half: r.half }];
  }));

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
      const kid = scene.c.Transform.scale[i]! < 0.65;
      const k = lookIds.find((id) => look[id] === m) ?? 'a';
      let name: string;
      let accent = false;
      if (k === 'f' && !used.has('Mỹ Ngọc')) {
        name = 'Mỹ Ngọc';
        accent = true;
      } else if (k === 'g' && !used.has('Thùy Trang')) {
        name = 'Thùy Trang';
        accent = true;
      } else if (kid) name = take(/[dfghlnp]/.test(k) ? GIRLS : BOYS, counter);
      else if (k === 'i') name = take(GRANDMAS, counter);
      else if (k === 'j') name = take(GRANDPAS, counter);
      else name = take(/[dfghlnp]/.test(k) ? WOMEN : MEN, counter * 3);
      used.add(name);
      counter++;
      tags.push({ entity: e, name, height: HEAD_TOP, accent });
    }
  }
  if (bikes) {
    const riding = cycleRoster.filter((cy) =>
      NET.road(cy.road) && (cy.vehicle === 'motorbike' ? motorbikeMesh !== undefined : mesh(cy.bike) !== undefined));
    const nameFor = (who: [string, string], i: number): string => who[0] || take(/[dfghlnp]/.test(who[1]) ? WOMEN : MEN, counter++ * 5 + i);
    bikes.riders.forEach((e, i) => {
      const n = nameFor(riding[i]!.rider, i);
      used.add(n);
      tags.push({ entity: e, name: n, height: HEAD_TOP, accent: !!riding[i]!.rider[0] });
    });
    let p = 0;
    riding.forEach((cy, i) => {
      if (!cy.passenger) return;
      const e = bikes.passengers[p++];
      if (e === undefined) return;
      const n = nameFor(cy.passenger, i + 7);
      used.add(n);
      tags.push({ entity: e, name: n, height: HEAD_TOP, accent: !!cy.passenger[0] });
    });
  }
  if (santa && santaMesh !== undefined) {
    const s = santa.entities.find((e) => scene.c.Renderable.mesh[entityIndex(e)] === santaMesh);
    if (s !== undefined) tags.push({ entity: s, name: 'Ông già Noel', height: 1.6, accent: true });
  }
  if (commuters) {
    commuters.entities.forEach((e, k) => {
      const i = entityIndex(e);
      const m = scene.c.Renderable.mesh[i];
      const lk = lookIds.find((id) => look[id] === m) ?? 'a';
      const name = lk === 'i' ? take(GRANDMAS, counter) : lk === 'j' ? take(GRANDPAS, counter) : take(/[dfghlnp]/.test(lk) ? WOMEN : MEN, counter * 3 + k);
      used.add(name);
      counter++;
      tags.push({ entity: e, name, height: HEAD_TOP });
    });
  }

  const everyone = [villagers, ...islanders];
  // ---- the crowd at the carol stage (no name tags: they are the audience, not the cast)
  const adultsLook = ['a', 'b', 'c', 'd', 'e', 'h', 'i', 'j'].map((k) => look[k]).filter((m): m is number => m !== undefined);
  const kidsLook = ['a', 'b', 'c', 'd', 'h'].map((k) => look[k]).filter((m): m is number => m !== undefined);
  const audience = scene.audience.length ? new Audience(scene.world, scene.c, adultsLook, kidsLook, scene.audience, ground, 1224) : null;
  // promenade round the square: 8.0 from the tree, swinging out behind the carol crowd (88°–128°)
  const stageA = (108 * Math.PI) / 180;
  const promenade = new Promenade(scene.world, scene.c, adultsLook, kidsLook, {
    radius: (a) => {
      let d = a - stageA;
      d -= Math.round(d / (Math.PI * 2)) * Math.PI * 2;
      const w = Math.abs(d) < 0.62 ? 0.5 + 0.5 * Math.cos((d / 0.62) * Math.PI) : 0;
      return 8.0 + 4.3 * w;
    },
  }, ground, [2, 3, 1, 2, 3, 2, 1, 3, 2], 4711);
  // the circle round the campfire on the picnic lawn, and leaves now and then falling from the trees
  const campfire = scene.campfireSeats.length ? new CampfireCircle(scene.world, scene.c, adultsLook, kidsLook, scene.campfireSeats, scene.campfireStands, ground, 2525) : null;
  // the lively pass: friends round the tropical beach bonfire and the hikers' campfire on the eco reserve, with names
  const circles = scene.circles.map((c, k) => new CampfireCircle(scene.world, scene.c, adultsLook, kidsLook, c.seats, c.stands, ground, 2600 + k));
  for (const e of circles.flatMap((c) => c.entities)) {
    const i = entityIndex(e);
    const lk = lookIds.find((id) => look[id] === scene.c.Renderable.mesh[i]) ?? 'a';
    const kid = scene.c.Transform.scale[i]! < 0.65;
    const girl = /[dfghlnp]/.test(lk);
    let name: string;
    if (kid) name = take(girl ? GIRLS : BOYS, counter);
    else if (lk === 'i') name = take(GRANDMAS, counter);
    else if (lk === 'j') name = take(GRANDPAS, counter);
    else name = take(girl ? WOMEN : MEN, counter * 3);
    used.add(name);
    counter++;
    tags.push({ entity: e, name, height: HEAD_TOP });
  }
  const leaves = scene.leafTrees.length ? new LeafFall(scene.world, scene.c, scene.addMesh(buildLeaf(), 'leaf'), scene.leafTrees, ground, () => scene.focus, 77) : null;
  // ---- pigeons round the town square and the park benches; they come to anyone feeding them
  const pigeonMesh = mesh('pigeon_a');
  const onPlaza = (deg: number, r: number): [number, number] => [Math.cos((deg * Math.PI) / 180) * r, Math.sin((deg * Math.PI) / 180) * r];
  const homes = [...[[40, 8.6], [110, 8.4], [275, 8.6], [345, 7.9]].map(([d, r]) => onPlaza(d!, r!)).map(([x, z]) => ({ x, z, r: 1.3 })), ...['market', 'hamlet'].map((id) => scene.islandSpots[id]?.hub).filter((h): h is [number, number] => !!h).map(([x, z]) => ({ x: x + 1.5, z: z + 1.5, r: 1.2 }))];
  const pigeons = pigeonMesh !== undefined ? new Pigeons(scene.world, scene.c, pigeonMesh, homes, 22, ground, 31) : null;
  const everyoneEntities = everyone.flatMap((v) => [...v.entities]);
  const feedXZ = new Float32Array(16);
  const feedRot = new Float32Array(8);
  const positions = new Float32Array(2 * 256);
  const scratch = new Float32Array(2 * 128);
  const carXZ = new Float32Array(2 * 64);
  const carHeading = new Float32Array(64);
  const bikeXZ = new Float32Array(2 * 64);
  const bikeHeading = new Float32Array(64);
  let bikeCount = 0;
  const barrierXZ = new Float32Array(2 * 64);
  // what people at a zebra watch: the cars and (last frame's) cyclists
  const roadXZ = new Float32Array(2 * 128);
  const roadHeading = new Float32Array(128);
  // everyone on foot last frame (every town's villagers in order, then strollers and commuters), for passing each other
  const walkers = new Float32Array(2 * 384);
  let walkerCount = 0;
  scene.tickers.push((dt, time, reducedMotion) => {
    const nc = vehicles ? vehicles.positions(carXZ, carHeading) : 0;
    const nr = Math.min(128, nc + bikeCount);
    roadXZ.set(carXZ.subarray(0, nc * 2));
    roadHeading.set(carHeading.subarray(0, nc));
    roadXZ.set(bikeXZ.subarray(0, (nr - nc) * 2), nc * 2);
    roadHeading.set(bikeHeading.subarray(0, nr - nc), nc);
    audience?.update(dt, time, reducedMotion);
    promenade.update(dt, time, reducedMotion);
    campfire?.update(dt, time, reducedMotion);
    for (const c of circles) c.update(dt, time, reducedMotion);
    leaves?.update(dt, time, scene.wind, reducedMotion);
    let n = 0;
    for (const v of everyone) {
      v.setTraffic(roadXZ, roadHeading, nr);
      // this town's own people start at n in last frame's walkers too (the same order every frame)
      v.setWalkers(walkers, walkerCount, n, v.entities.length);
      v.update(dt, time, reducedMotion);
      const k = Math.min(v.positions(scratch), (positions.length >> 1) - n);
      positions.set(scratch.subarray(0, k * 2), n * 2);
      n += k;
    }
    if (bikes) {
      bikes.update(dt, carXZ, nc, positions, n, reducedMotion);
      // cyclists are followed like slow vehicles, and passed when the oncoming lane is clear
      const nb = bikes.positions(bikeXZ, bikeHeading);
      bikeCount = nb;
      vehicles?.setBicycles(bikeXZ, nb);
    }
    motorbikeStory?.update(dt);
    rail?.update(dt, time);
    if (crossings) {
      crossings.update(dt);
      crossings.flags(crossingFlags);
      // villagers do not start across once a train is due soon (they walk slowly); read on their next update
      for (let k = 0; k < crossingFlags.length; k += 1) walkWait[k] = crossingFlags[k]! & CROSSING_SOON;
      vehicles?.setCrossingFlags(crossingFlags);
      gates?.update(crossings, time, reducedMotion);
    }
    islandRail?.update(dt, time);
    commuters?.update(dt, reducedMotion);
    // everyone on foot this frame, read by the villagers next frame to pass each other and the people of other towns
    walkerCount = n;
    walkers.set(positions.subarray(0, n * 2));
    for (const group of [promenade, commuters]) {
      if (!group) continue;
      const k = Math.min(group.positions(scratch), (walkers.length >> 1) - walkerCount);
      walkers.set(scratch.subarray(0, k * 2), walkerCount * 2);
      walkerCount += k;
    }
    if (rail) {
      // cars keep clear of the level crossings: the trains and the track just ahead of them never step aside
      const nr = Math.min(rail.carPositions(scratch), 48);
      barrierXZ.set(scratch.subarray(0, nr * 2));
      const na = Math.min(rail.aheadPoints(scratch, 4, 3), 64 - nr);
      barrierXZ.set(scratch.subarray(0, na * 2), nr * 2);
      vehicles?.setBarriers(barrierXZ, nr + na);
    }
    if (signals && vehicles) {
      vehicles.signalDemand(signalDemand);
      signals.update(dt, signalDemand);
      vehicles.setSignalAspects(signals.aspects);
      signalHeads?.update(signals);
    }
    vehicles?.update(dt, time, positions, n);
    if (pigeons) {
      let f = 0;
      for (const e of everyoneEntities) {
        const i = entityIndex(e);
        const pose = decodeRig(scene.c.Sway.amplitude[i]!);
        if (!pose || pose.mode !== RIG.FEED || pose.value < 0.5 || f >= 8) continue;
        feedXZ[f * 2] = scene.c.Transform.x[i]!;
        feedXZ[f * 2 + 1] = scene.c.Transform.z[i]!;
        feedRot[f] = scene.c.Transform.rotY[i]!;
        f++;
      }
      pigeons.setFeeders(feedXZ, feedRot, f);
      pigeons.update(dt, positions, n, reducedMotion);
    }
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
  const life: VillageLife = {
    villagers, mainCharacters: villagers.heroEntities, islanders, audience, promenade, vehicles, rail, crossings, signals,
    islandRail, commuters, santa, bikes, motorbikeStory, catDecor, tags,
  };
  lifeRef.onBikeBell = (x, z) => life.onBikeBell?.(x, z);
  return life;
}

function dynamicLight(scene: FirstSnowScene, hex: string, radius: number, intensity: number): Entity {
  const e = scene.world.create();
  const [r, g, b] = hexLinear(hex);
  addComponent(scene.c.Transform, e, { x: 0, y: -50, z: 0, rotY: 0, scale: 1 });
  addComponent(scene.c.Light, e, { r, g, b, intensity, radius, offsetY: 0 });
  return e;
}
