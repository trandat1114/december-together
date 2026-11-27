import { LAYOUT, WALK_LINE, facing, rotate, type FirstSnowScene } from './firstSnow';
import type { NavGraph, NavNode, Town } from './villagers';

/**
 * Builds the walk graph and activity spots of the planned village for the villager system:
 * an octagonal promenade round the tree, plaza exits through the four crosswalks, the outer sidewalk ring,
 * house doors and shop windows, the park (pond, snowball field), the bus stop and the tree lot.
 */
export function buildTown(scene: FirstSnowScene): Town {
  const nodes: NavNode[] = [];
  const edges: [string, string][] = [];
  const add = (id: string, x: number, z: number, extra: Partial<NavNode> = {}): string => {
    nodes.push({ id, x, z, ...extra });
    return id;
  };
  const link = (a: string, b: string): void => {
    edges.push([a, b]);
  };
  const tree = LAYOUT.heroTree;

  // ---- promenade round the tree (octagon) — look at the tree at the four diagonal nodes
  const ring: string[] = [];
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2;
    const r = 2.75;
    const x = Math.cos(a) * r;
    const z = Math.sin(a) * r;
    ring.push(add(`ring${k}`, x, z, k % 2 === 1 ? { dwell: [4, 9], face: [tree.x, tree.z] } : {}));
  }
  for (let k = 0; k < 8; k++) link(ring[k]!, ring[(k + 1) % 8]!);

  // ---- plaza exits -> crosswalks -> sidewalk ring
  const L = WALK_LINE - 0.15;
  const exits: Record<string, [number, number, number, number, string]> = {
    e: [4.3, 0, L, 0, ring[0]!],
    s: [0, 4.3, 0, L, ring[2]!],
    w: [-4.3, 0, -L, 0, ring[4]!],
    n: [0, -4.3, 0, -L, ring[6]!],
  };
  for (const [k, [px, pz, sx, sz, r]] of Object.entries(exits)) {
    add(`plaza_${k}`, px, pz);
    add(`walk_${k}`, sx, sz);
    link(r, `plaza_${k}`);
    link(`plaza_${k}`, `walk_${k}`); // the crosswalk
  }

  // ---- sidewalk ring: nodes every ~2.2 along each side, corners shared
  const side = (name: string, pts: [number, number][]): void => {
    pts.forEach(([x, z], i) => add(`${name}${i}`, x, z));
    for (let i = 0; i < pts.length - 1; i++) link(`${name}${i}`, `${name}${i + 1}`);
  };
  const steps = [-L, -5.4, -3.2, -1.1, 1.1, 3.2, 5.4, L];
  side('north', steps.map((x) => [x, -L] as [number, number]));
  side('south', steps.map((x) => [x, L] as [number, number]));
  side('west', steps.map((z) => [-L, z] as [number, number]));
  side('east', steps.map((z) => [L, z] as [number, number]));
  // corners: north0 = (-L,-L) = west0, etc.
  link('north0', 'west0');
  link(`north${steps.length - 1}`, 'east0');
  link('south0', `west${steps.length - 1}`);
  link(`south${steps.length - 1}`, `east${steps.length - 1}`);
  // crosswalk ends join the sidewalk between the two middle nodes
  link('walk_n', 'north3');
  link('walk_n', 'north4');
  link('walk_s', 'south3');
  link('walk_s', 'south4');
  link('walk_w', 'west3');
  link('walk_w', 'west4');
  link('walk_e', 'east3');
  link('walk_e', 'east4');
  // sidewalks continue beyond the corners along the house rows
  add('north_far_w', -11.6, -L);
  link('north_far_w', 'north0');
  add('north_far_e', 11.4, -L);
  link('north_far_e', `north${steps.length - 1}`);
  add('west_far_s', -L, 11.0);
  link('west_far_s', `west${steps.length - 1}`);

  const nearest = (x: number, z: number, filter: (n: NavNode) => boolean = () => true): string => {
    let best = '';
    let bd = Infinity;
    for (const n of nodes) {
      if (!filter(n)) continue;
      const d = Math.hypot(n.x - x, n.z - z);
      if (d < bd) {
        bd = d;
        best = n.id;
      }
    }
    return best;
  };
  const onWalk = (n: NavNode): boolean => /^(north|south|east|west|walk_)/.test(n.id);

  // ---- doors (people pause at their door) and shop windows
  for (const d of scene.doors) {
    const id = add(`door_${d.id}`, d.x, d.z, { dwell: [2, 5], face: [d.x + (d.x < -8 ? -1 : 0), d.z + (d.x < -8 ? 0 : -1)] });
    link(id, nearest(d.x, d.z, onWalk));
  }
  const nodeFor: Record<string, string> = {};
  for (const s of scene.shops) {
    const id = add(`shop_${s.id}`, s.x, s.z, { dwell: [5, 10], face: s.face });
    link(id, nearest(s.x, s.z, onWalk));
    nodeFor[`shop:${s.id}`] = id;
  }

  // ---- park: footpath to the pond and the snowball field
  add('park_gate', 0.2, 9.0);
  link('park_gate', 'south3');
  link('park_gate', 'south4');
  const pond = LAYOUT.pond;
  add('pond_view', -0.9, 9.4, { dwell: [5, 10], face: [pond.cx, pond.cz] });
  link('park_gate', 'pond_view');
  add('field_edge', 3.0, 9.4, { dwell: [4, 8], face: [5.4, 11.0] });
  link('park_gate', 'field_edge');
  add('bus_stop', L, LAYOUT.busStop.z, { dwell: [6, 12], face: [0, LAYOUT.busStop.z] });
  link('bus_stop', 'east4');
  link('bus_stop', 'east5');
  add('tree_lot', 9.2, 2.6, { dwell: [5, 9], face: [11, 4.6] });
  link('tree_lot', 'bus_stop');

  // ---- seats: a node in front of each bench
  scene.seats.forEach((s, i) => {
    const [fx, fz] = rotate(0, 0.75, s.rotY);
    const id = add(`seat${i}`, s.x + fx, s.z + fz);
    link(id, nearest(s.x + fx, s.z + fz, (n) => n.id !== id && !n.id.startsWith('seat')));
    nodeFor[`seat:${i}`] = id;
  });

  // ---- stall queue (front of the cocoa stall, extending along its facing direction)
  const st = LAYOUT.stall;
  const sr = facing(st.x, st.z, 10, 10);
  const q0 = scene.spots.stallQueue0!;
  const [ux, uz] = rotate(0, 1, sr);
  const queue: [number, number][] = [0, 1, 2].map((i) => [q0[0] + ux * 0.62 * i, q0[1] + uz * 0.62 * i]);
  add('stall_q', queue[2]![0] + ux * 0.5, queue[2]![1] + uz * 0.5);
  link('stall_q', nearest(queue[2]![0], queue[2]![1], (n) => n.id.startsWith('ring') || n.id.startsWith('plaza')));
  nodeFor.stall = 'stall_q';

  // ---- fire, carols (on the church steps), snowball field, pond
  const br = LAYOUT.brazier;
  add('fire_spot', br.x - 1.0, br.z - 0.2);
  link('fire_spot', nearest(br.x - 1.0, br.z - 0.2, (n) => n.id.startsWith('ring')));
  nodeFor.fire = 'fire_spot';
  const church = scene.doors.find((d) => d.id === 'church_a');
  const carol: [number, number] = church ? [church.x, -L + 0.05] : [-1.2, -L];
  nodeFor.carol = nearest(carol[0], carol[1], onWalk);
  nodeFor.snowball = 'field_edge';
  nodeFor.pond = 'pond_view';

  const graph: NavGraph = { nodes, edges };
  return {
    graph,
    nodeFor,
    seats: scene.seats.map((s) => ({ ...s })),
    stall: { queue, face: [st.x, st.z], vendor: scene.spots.stallVendor! },
    fire: { x: br.x, z: br.z, radius: 0.95 },
    carol: { x: carol[0], z: carol[1], face: [carol[0] + 1.5, carol[1] + 6], spacing: 0.62 },
    snowball: { teamA: LAYOUT.snowball.a, teamB: LAYOUT.snowball.b },
    pond: { cx: pond.cx, cz: pond.cz, rx: pond.rx * 0.6, rz: pond.rz * 0.55 },
    shops: scene.shops.map((s) => ({ ...s })),
  };
}
