import { addComponent, entityIndex, type CoreComponents, type Entity, type World } from '../../engine/ecs';

export interface RailTrackSpec {
  id: string;
  points: readonly (readonly [number, number])[];
  closed: boolean;
  blocks?: number;
  /** rail head height for an elevated line (a viaduct); otherwise the ground */
  height?: number;
}

export interface RailStationSpec {
  id: string;
  track: string;
  distance: number;
  dwell: number;
}

export interface TrainSpec {
  mesh: number;
  speed: number;
  seed: number;
  track?: string;
  startT?: number;
  /** a consist: the locomotive first, then the cars (owner: real red trains, not a single box) */
  cars?: { mesh: number; length: number }[];
  /** gap between cars */
  gap?: number;
  /** body tint (sRGB packed ABGR) for every car */
  tint?: number;
}

/** Height of the rail head above the ground (railMesh.ts builds the track to this). */
export const RAIL_TOP = 0.16;

/** Where one train is on its track (level crossings watch these; see crossings.ts). */
export interface TrainSpan {
  /** index of the train's track */
  track: number;
  /** distance along the track of the front end of the first car */
  nose: number;
  /** from the nose to the rear end of the last car */
  length: number;
  /** current speed (m/s, always forward) */
  speed: number;
}

interface TrackState {
  readonly spec: RailTrackSpec;
  readonly cumulative: Float64Array;
  readonly length: number;
  readonly blockLength: number;
  readonly blocks: Int32Array;
}

interface TrainState {
  readonly spec: TrainSpec;
  readonly entity: Entity;
  /** every car (the first is the locomotive = entity), its length and its centre's distance behind the front car */
  readonly cars: { entity: Entity; length: number; back: number }[];
  readonly track: TrackState;
  distance: number;
  speed: number;
  dwell: number;
  waiting: number;
  /** the station the train is standing at, if any */
  stationId: string | null;
}

const EPSILON = 1e-5;
function wrap(value: number, length: number): number { if (!(length > EPSILON)) return 0; const n = value % length; return n < 0 ? n + length : n; }
function clamp(value: number, min: number, max: number): number { return Math.max(min, Math.min(max, value)); }
function approach(value: number, target: number, amount: number): number { return value < target ? Math.min(target, value + amount) : Math.max(target, value - amount); }

/**
 * Fixed-block railway simulation. Each train must own its current and next
 * block before moving, so two trains cannot enter the same block. Stations are
 * explicit dwell points on the track rather than special-case coordinates.
 */
export class RailSystem {
  readonly entities: readonly Entity[];
  private readonly entityList: Entity[];
  private readonly c: CoreComponents;
  private readonly world: World;
  private readonly ground: (x: number, z: number) => number;
  private readonly tracks: TrackState[];
  private readonly stations: RailStationSpec[];
  private readonly trains: TrainState[];

  constructor(world: World, c: CoreComponents, ground: (x: number, z: number) => number, trackSpecs: readonly RailTrackSpec[], stations: readonly RailStationSpec[], trainSpecs: readonly TrainSpec[]) {
    this.world = world;
    this.c = c;
    this.ground = ground;
    this.tracks = trackSpecs.map((spec) => this.makeTrack(spec));
    this.stations = [...stations];
    this.trains = trainSpecs.map((spec, index) => this.createTrain(spec, index, trainSpecs.length));
    this.entityList = this.trains.flatMap((train) => train.cars.map((car) => car.entity));
    this.entities = this.entityList;
    for (const train of this.trains) this.writeTransform(train);
  }

  get trainCount(): number { return this.trains.length; }

  get occupiedBlocks(): number {
    return this.tracks.reduce((total, track) => total + track.blocks.filter((owner) => owner >= 0).length, 0);
  }

  update(dt: number, time: number): void {
    void time;
    if (!(dt > 0) || !Number.isFinite(dt)) return;
    const steps = Math.max(1, Math.min(8, Math.round(dt * 60)));
    const step = dt / steps;
    for (let s = 0; s < steps; s += 1) {
      this.reserveBlocks();
      for (const [index, train] of this.trains.entries()) this.updateTrain(train, index, step);
      for (const train of this.trains) this.writeTransform(train);
    }
  }

  positions(out: Float32Array, headings: Float32Array): number {
    const count = Math.min(this.trains.length, Math.floor(out.length / 2), headings.length);
    for (let i = 0; i < count; i += 1) {
      const index = entityIndex(this.trains[i]!.entity);
      out[i * 2] = this.c.Transform.x[index]!;
      out[i * 2 + 1] = this.c.Transform.z[index]!;
      headings[i] = this.c.Transform.rotY[index]!;
    }
    return count;
  }

  /** The train standing at a station right now (doors open), or -1; and the seconds it will still stand there. */
  dwellingAt(stationId: string): number {
    return this.trains.findIndex((train) => train.stationId === stationId && train.dwell > 0.6);
  }

  dwellLeft(train: number): number {
    return this.trains[train]?.dwell ?? 0;
  }

  /** Centres (x, z) of one train's cars; returns how many were written. */
  trainCars(train: number, out: Float32Array): number {
    const t = this.trains[train];
    if (!t) return 0;
    let n = 0;
    for (const car of t.cars) {
      if ((n + 1) * 2 > out.length) break;
      const i = entityIndex(car.entity);
      out[n * 2] = this.c.Transform.x[i]!;
      out[n * 2 + 1] = this.c.Transform.z[i]!;
      n += 1;
    }
    return n;
  }

  get trackCount(): number {
    return this.tracks.length;
  }

  trackLength(track: number): number {
    return this.tracks[track]?.length ?? 0;
  }

  trackClosed(track: number): boolean {
    return this.tracks[track]?.spec.closed ?? false;
  }

  /** The point of a track nearest (x, z): out = [distance along the track, distance from it, unit tangent x, z]. */
  nearestOnTrack(track: number, x: number, z: number, out: Float64Array): void {
    const t = this.tracks[track];
    out[0] = 0;
    out[1] = Infinity;
    if (!t) return;
    const points = t.spec.points;
    const segments = t.spec.closed ? points.length : points.length - 1;
    for (let i = 0; i < segments; i += 1) {
      const a = points[i]!;
      const b = points[(i + 1) % points.length]!;
      const dx = b[0] - a[0];
      const dz = b[1] - a[1];
      const l2 = dx * dx + dz * dz;
      if (l2 < EPSILON) continue;
      const u = clamp(((x - a[0]) * dx + (z - a[1]) * dz) / l2, 0, 1);
      const d = Math.hypot(x - (a[0] + dx * u), z - (a[1] + dz * u));
      if (d >= out[1]!) continue;
      const l = Math.sqrt(l2);
      out[0] = t.cumulative[i]! + u * l;
      out[1] = d;
      out[2] = dx / l;
      out[3] = dz / l;
    }
  }

  /** Where train `train` is: its track, the distance of its front end, its length and speed. False if none. */
  trainSpan(train: number, out: TrainSpan): boolean {
    const t = this.trains[train];
    if (!t) return false;
    const first = t.cars[0]!;
    const last = t.cars[t.cars.length - 1]!;
    out.track = this.tracks.indexOf(t.track);
    out.nose = t.distance + first.length / 2;
    out.length = first.length / 2 + last.back + last.length / 2;
    out.speed = t.speed;
    return true;
  }

  blockOwners(trackId: string): readonly number[] {
    const blocks = this.tracks.find((track) => track.spec.id === trackId)?.blocks;
    return blocks ? Array.from(blocks) : [];
  }

  private makeTrack(spec: RailTrackSpec): TrackState {
    const points: readonly (readonly [number, number])[] = spec.points.length >= 2 ? spec.points : [[0, 0], [1, 0]];
    const cumulative = new Float64Array(points.length + 1);
    let length = 0;
    for (let i = 0; i < points.length - 1; i += 1) {
      length += Math.hypot(points[i + 1]![0] - points[i]![0], points[i + 1]![1] - points[i]![1]);
      cumulative[i + 1] = length;
    }
    if (spec.closed) {
      length += Math.hypot(points[0]![0] - points[points.length - 1]![0], points[0]![1] - points[points.length - 1]![1]);
      cumulative[points.length] = length;
    }
    const blockCount = Math.max(4, Math.min(64, spec.blocks ?? Math.ceil(length / 18)));
    return { spec: { ...spec, points }, cumulative, length, blockLength: length / blockCount, blocks: new Int32Array(blockCount).fill(-1) };
  }

  private createTrain(spec: TrainSpec, index: number, trainCount: number): TrainState {
    const track = this.tracks.find((candidate) => candidate.spec.id === spec.track) ?? this.tracks[index % Math.max(1, this.tracks.length)]!;
    const consist = spec.cars?.length ? spec.cars : [{ mesh: spec.mesh, length: 2.9 }];
    const gap = spec.gap ?? 0.35;
    const cars: { entity: Entity; length: number; back: number }[] = [];
    let back = 0;
    consist.forEach((car, k) => {
      const entity = this.world.create();
      addComponent(this.c.Transform, entity, { x: 0, y: 0, z: 0, rotY: 0, scale: 1 });
      addComponent(this.c.Renderable, entity, { mesh: car.mesh, flags: 0b11, tint: spec.tint ?? 0xffffffff });
      if (k > 0) back += consist[k - 1]!.length / 2 + gap + car.length / 2;
      cars.push({ entity, length: car.length, back });
    });
    const start = spec.startT ?? ((index + 0.5) / Math.max(1, trainCount));
    return { spec, entity: cars[0]!.entity, cars, track, distance: wrap(start * track.length, track.length), speed: 0, dwell: 0, waiting: 0, stationId: null };
  }

  /** Every car's x, z (for road traffic to keep clear of level crossings); returns the count written. */
  carPositions(out: Float32Array): number {
    let n = 0;
    for (const train of this.trains) {
      for (const car of train.cars) {
        if ((n + 1) * 2 > out.length) return n;
        const i = entityIndex(car.entity);
        out[n * 2] = this.c.Transform.x[i]!;
        out[n * 2 + 1] = this.c.Transform.z[i]!;
        n += 1;
      }
    }
    return n;
  }

  /** Points on each train's track just ahead of its front (where it will be in the next few seconds). */
  aheadPoints(out: Float32Array, seconds = 4, step = 3): number {
    let n = 0;
    for (const train of this.trains) {
      const reach = Math.max(6, train.speed * seconds);
      for (let d = step; d <= reach; d += step) {
        if ((n + 1) * 2 > out.length) return n;
        const p = this.pointAt(train.track, train.distance + d);
        out[n * 2] = p.x;
        out[n * 2 + 1] = p.z;
        n += 1;
      }
    }
    return n;
  }

  private reserveBlocks(): void {
    for (const track of this.tracks) track.blocks.fill(-1);
    for (let i = 0; i < this.trains.length; i += 1) {
      const train = this.trains[i]!;
      const current = this.blockAt(train.track, train.distance);
      const next = this.blockAt(train.track, train.distance + Math.max(2, train.speed * 2));
      for (const block of [current, next]) {
        const owner = train.track.blocks[block]!;
        if (owner < 0 || owner === i) train.track.blocks[block] = i;
      }
    }
  }

  private updateTrain(train: TrainState, index: number, dt: number): void {
    const current = this.blockAt(train.track, train.distance);
    const next = this.blockAt(train.track, train.distance + Math.max(2.2, train.speed * 2));
    const owner = train.track.blocks[next]!;
    const blocked = owner >= 0 && owner !== index;
    if (train.dwell > 0) {
      train.dwell = Math.max(0, train.dwell - dt);
      train.speed = approach(train.speed, 0, 4 * dt);
      if (train.dwell === 0) train.stationId = null;
      return;
    }
    if (blocked) {
      train.waiting += dt;
      train.speed = approach(train.speed, 0, 3.5 * dt);
      // A reservation wait should be finite even when a caller places two
      // trains too close together at startup; do not enter the occupied block.
      if (train.waiting > 10 && train.track.blocks[current] === index) train.speed = Math.min(train.speed, 0.12);
    } else {
      train.waiting = 0;
      train.speed = approach(train.speed, Math.max(0, train.spec.speed), 1.4 * dt);
    }
    const travel = train.speed * dt;
    const nextDistance = train.track.spec.closed ? wrap(train.distance + travel, train.track.length) : clamp(train.distance + travel, 0, train.track.length);
    const station = this.crossedStation(train, train.distance, nextDistance);
    if (station) {
      train.distance = station.distance;
      train.dwell = Math.max(0, station.dwell);
      train.speed = 0;
      train.stationId = station.id;
    } else train.distance = nextDistance;
  }

  private crossedStation(train: TrainState, from: number, to: number): RailStationSpec & { distance: number } | null {
    const candidates = this.stations.filter((station) => station.track === train.track.spec.id);
    for (const station of candidates) {
      const distance = wrap(station.distance, train.track.length);
      const ahead = wrap(distance - from, train.track.length);
      const travel = wrap(to - from, train.track.length);
      if (ahead > EPSILON && ahead <= travel + EPSILON) return { ...station, distance };
    }
    return null;
  }

  private blockAt(track: TrackState, distance: number): number {
    return Math.min(track.blocks.length - 1, Math.max(0, Math.floor(wrap(distance, track.length) / track.blockLength)));
  }

  private pointAt(track: TrackState, distance: number): { x: number; z: number; tx: number; tz: number } {
    const d = wrap(distance, track.length);
    const points = track.spec.points;
    let segment = 0;
    while (segment + 1 < track.cumulative.length && track.cumulative[segment + 1]! <= d) segment += 1;
    const end = segment + 1 < points.length ? segment + 1 : 0;
    const a = points[segment]!;
    const b = points[end]!;
    const span = Math.max(EPSILON, (track.cumulative[segment + 1] ?? track.length) - track.cumulative[segment]!);
    const t = clamp((d - track.cumulative[segment]!) / span, 0, 1);
    const dx = b[0] - a[0];
    const dz = b[1] - a[1];
    const length = Math.hypot(dx, dz) || 1;
    return { x: a[0] + dx * t, z: a[1] + dz * t, tx: dx / length, tz: dz / length };
  }

  /** Each car sits on two bogies on the rails, so cars follow the curve and never cut across it. */
  private writeTransform(train: TrainState): void {
    for (const car of train.cars) {
      const centre = train.distance - car.back;
      const bogie = car.length * 0.31;
      const f = this.pointAt(train.track, centre + bogie);
      const r = this.pointAt(train.track, centre - bogie);
      const x = (f.x + r.x) / 2;
      const z = (f.z + r.z) / 2;
      const index = entityIndex(car.entity);
      this.c.Transform.x[index] = x;
      this.c.Transform.z[index] = z;
      this.c.Transform.y[index] = (train.track.spec.height ?? this.ground(x, z)) + RAIL_TOP;
      this.c.Transform.rotY[index] = Math.atan2(f.x - r.x, f.z - r.z);
    }
  }
}
