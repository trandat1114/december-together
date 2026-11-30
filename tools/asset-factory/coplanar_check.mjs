/**
 * Asset factory guard: overlapping coplanar faces (z-fighting) and broken triangles in runtime GLBs.
 *
 *   node tools/asset-factory/coplanar_check.mjs                 # every character GLB (santa, villager, reindeer, sleigh)
 *   node tools/asset-factory/coplanar_check.mjs --all           # every GLB in assets/runtime
 *   node tools/asset-factory/coplanar_check.mjs a.glb b.glb     # explicit files
 *   options: --tol <plane gap, default 1e-3>  --verbose (also list hidden / same-material overlaps)
 *
 * Triangles are taken in model space (node transforms applied, as src/engine/assets/pack.ts does). Two triangles
 * overlap coplanarly when their planes are parallel (|n1·n2| > 0.9995), within --tol of each other, and their
 * projections share area. An overlap is EXPOSED when a point on it, nudged 0.5 mm to either side, lies outside
 * every closed part of the model (parity ray test); otherwise it is buried inside another part and never drawn.
 *
 * Fails (exit 1) on: degenerate or duplicate triangles, non-TRIANGLES primitives, and exposed coplanar overlaps
 * whose two faces differ in material or face opposite ways (the renderer draws with cullMode 'none', so either
 * kind z-fights). Exposed overlaps of one material facing the same way shade identically and are only warned.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const RUNTIME = path.join(ROOT, 'assets', 'runtime');
const CHARACTER = /^(santa|villager|reindeer|sleigh)_/;
const NUDGE = 5e-4;
const MIN_EXPOSED = 1e-6; // 0.01 cm²

// ------------------------------------------------------------------------------------------------ args
const args = process.argv.slice(2);
let tol = 1e-3;
let verbose = false;
let all = false;
const files = [];
for (let i = 0; i < args.length; i += 1) {
  if (args[i] === '--tol') tol = Number(args[++i]);
  else if (args[i] === '--verbose') verbose = true;
  else if (args[i] === '--all') all = true;
  else files.push(path.resolve(args[i]));
}
if (!files.length) {
  for (const name of fs.readdirSync(RUNTIME).sort()) {
    if (name.endsWith('.glb') && (all || CHARACTER.test(name))) files.push(path.join(RUNTIME, name));
  }
}

// ------------------------------------------------------------------------------------------------ math
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const len = (a) => Math.hypot(a[0], a[1], a[2]);
const scale = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];

function trs(t = [0, 0, 0], r = [0, 0, 0, 1], s = [1, 1, 1]) {
  let [x, y, z, w] = r;
  const l = Math.hypot(x, y, z, w) || 1;
  x /= l;
  y /= l;
  z /= l;
  w /= l;
  return [
    (1 - 2 * (y * y + z * z)) * s[0], (2 * (x * y + w * z)) * s[0], (2 * (x * z - w * y)) * s[0], 0,
    (2 * (x * y - w * z)) * s[1], (1 - 2 * (x * x + z * z)) * s[1], (2 * (y * z + w * x)) * s[1], 0,
    (2 * (x * z + w * y)) * s[2], (2 * (y * z - w * x)) * s[2], (1 - 2 * (x * x + y * y)) * s[2], 0,
    t[0], t[1], t[2], 1,
  ];
}
function multiply(a, b) {
  const r = new Array(16).fill(0);
  for (let c = 0; c < 4; c += 1) {
    for (let k = 0; k < 4; k += 1) {
      r[c * 4 + k] = a[k] * b[c * 4] + a[k + 4] * b[c * 4 + 1] + a[k + 8] * b[c * 4 + 2] + a[k + 12] * b[c * 4 + 3];
    }
  }
  return r;
}
const transform = (m, p) => [
  m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12],
  m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13],
  m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14],
];
const det3 = (m) => m[0] * (m[5] * m[10] - m[9] * m[6]) - m[4] * (m[1] * m[10] - m[9] * m[2]) + m[8] * (m[1] * m[6] - m[5] * m[2]);

function area2(poly) {
  let s = 0;
  for (let i = 0; i < poly.length; i += 1) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    s += a[0] * b[1] - b[0] * a[1];
  }
  return s / 2;
}
/** Convex clip (Sutherland–Hodgman) of a 2D polygon by a convex polygon. */
function clip(subject, by) {
  const cp = area2(by) < 0 ? by.slice().reverse() : by;
  let out = subject;
  for (let i = 0; i < cp.length && out.length; i += 1) {
    const a = cp[i];
    const b = cp[(i + 1) % cp.length];
    const side = (p) => (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
    const input = out;
    out = [];
    for (let j = 0; j < input.length; j += 1) {
      const p = input[j];
      const q = input[(j + 1) % input.length];
      const sp = side(p);
      const sq = side(q);
      if (sp >= 0) out.push(p);
      if ((sp >= 0) !== (sq >= 0)) {
        const t = sp / (sp - sq);
        out.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]);
      }
    }
  }
  return out;
}

// ------------------------------------------------------------------------------------------------ GLB
const COMPONENT_SIZE = { 5121: 1, 5123: 2, 5125: 4, 5126: 4 };
const COMPONENTS = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };

function readGlb(file) {
  const b = fs.readFileSync(file);
  if (b.toString('ascii', 0, 4) !== 'glTF') throw new Error(`${file}: not a GLB`);
  const jsonLength = b.readUInt32LE(12);
  const json = JSON.parse(b.subarray(20, 20 + jsonLength).toString('utf8').replace(/\0+$/, ''));
  const binStart = 20 + jsonLength;
  const bin = binStart < b.length ? b.subarray(binStart + 8, binStart + 8 + b.readUInt32LE(binStart)) : Buffer.alloc(0);
  const accessor = (index) => {
    const a = json.accessors[index];
    const view = json.bufferViews[a.bufferView];
    const n = COMPONENTS[a.type];
    const size = COMPONENT_SIZE[a.componentType];
    const stride = view.byteStride || n * size;
    const base = (view.byteOffset || 0) + (a.byteOffset || 0);
    const out = new Array(a.count * n);
    for (let i = 0; i < a.count; i += 1) {
      for (let c = 0; c < n; c += 1) {
        const o = base + i * stride + c * size;
        if (a.componentType === 5126) out[i * n + c] = bin.readFloatLE(o);
        else if (a.componentType === 5125) out[i * n + c] = bin.readUInt32LE(o);
        else if (a.componentType === 5123) out[i * n + c] = bin.readUInt16LE(o);
        else out[i * n + c] = bin.readUInt8(o);
      }
    }
    return out;
  };
  return { json, accessor };
}

/** Triangles of the default scene in model space, one record per triangle (part = node name). */
function triangles(file) {
  const { json, accessor } = readGlb(file);
  const nodes = json.nodes ?? [];
  const scene = json.scenes?.[json.scene ?? 0] ?? { nodes: [] };
  const tris = [];
  const problems = [];
  const visited = new Set();
  const visit = (index, parent) => {
    if (visited.has(index)) return;
    visited.add(index);
    const node = nodes[index];
    const local = node.matrix ?? trs(node.translation, node.rotation, node.scale);
    const world = parent ? multiply(parent, local) : local;
    if (node.mesh !== undefined && !(node.name ?? '').startsWith('socket_')) {
      const flip = det3(world) < 0;
      json.meshes[node.mesh].primitives.forEach((primitive, pi) => {
        const mode = primitive.mode ?? 4;
        if (mode !== 4) problems.push(`${node.name} primitive ${pi}: mode ${mode} is not TRIANGLES`);
        const raw = accessor(primitive.attributes.POSITION);
        const points = [];
        for (let k = 0; k < raw.length; k += 3) points.push(transform(world, [raw[k], raw[k + 1], raw[k + 2]]));
        const index = primitive.indices !== undefined ? accessor(primitive.indices) : points.map((_, k) => k);
        const material = primitive.material !== undefined ? json.materials[primitive.material].name ?? `#${primitive.material}` : '(none)';
        for (let t = 0; t + 2 < index.length; t += 3) {
          const ia = index[t];
          const ib = flip ? index[t + 2] : index[t + 1];
          const ic = flip ? index[t + 1] : index[t + 2];
          const p = [points[ia], points[ib], points[ic]];
          const c = cross(sub(p[1], p[0]), sub(p[2], p[0]));
          const area = len(c) / 2;
          if (ia === ib || ib === ic || ia === ic || area < 1e-10) {
            problems.push(`${node.name}: degenerate triangle ${t / 3}`);
            continue;
          }
          tris.push({ p, n: scale(c, 1 / (2 * area)), area, part: node.name, material });
        }
      });
    }
    for (const child of node.children ?? []) visit(child, world);
  };
  for (const index of scene.nodes) visit(index, null);
  return { tris, problems };
}

// ------------------------------------------------------------------------------------------------ checks
const DIRECTIONS = [[0.31, 0.83, 0.47], [-0.62, 0.21, 0.75], [0.12, -0.91, 0.39]].map((d) => scale(d, 1 / len(d)));

function rayCrossings(origin, dir, tris) {
  let hits = 0;
  for (const t of tris) {
    const e1 = sub(t.p[1], t.p[0]);
    const e2 = sub(t.p[2], t.p[0]);
    const h = cross(dir, e2);
    const a = dot(e1, h);
    if (Math.abs(a) < 1e-12) continue;
    const f = 1 / a;
    const s = sub(origin, t.p[0]);
    const u = f * dot(s, h);
    if (u < 0 || u > 1) continue;
    const q = cross(s, e1);
    const v = f * dot(dir, q);
    if (v < 0 || u + v > 1) continue;
    if (f * dot(e2, q) > 1e-9) hits += 1;
  }
  return hits;
}

function check(file) {
  const { tris, problems } = triangles(file);
  const parts = new Map();
  for (const t of tris) {
    if (!parts.has(t.part)) parts.set(t.part, []);
    parts.get(t.part).push(t);
  }
  const insideAny = (point) => {
    for (const list of parts.values()) {
      if (DIRECTIONS.filter((d) => rayCrossings(point, d, list) % 2 === 1).length >= 2) return true;
    }
    return false;
  };
  // broad phase: uniform grid over padded bounding boxes
  const cell = 0.05;
  const grid = new Map();
  tris.forEach((t, i) => {
    t.lo = [0, 1, 2].map((k) => Math.min(t.p[0][k], t.p[1][k], t.p[2][k]) - tol);
    t.hi = [0, 1, 2].map((k) => Math.max(t.p[0][k], t.p[1][k], t.p[2][k]) + tol);
    for (let x = Math.floor(t.lo[0] / cell); x <= Math.floor(t.hi[0] / cell); x += 1) {
      for (let y = Math.floor(t.lo[1] / cell); y <= Math.floor(t.hi[1] / cell); y += 1) {
        for (let z = Math.floor(t.lo[2] / cell); z <= Math.floor(t.hi[2] / cell); z += 1) {
          const key = `${x},${y},${z}`;
          if (!grid.has(key)) grid.set(key, []);
          grid.get(key).push(i);
        }
      }
    }
  });
  const seen = new Set();
  const groups = new Map();
  let duplicates = 0;
  for (const list of grid.values()) {
    for (let i = 0; i < list.length; i += 1) {
      for (let j = i + 1; j < list.length; j += 1) {
        const ia = Math.min(list[i], list[j]);
        const ib = Math.max(list[i], list[j]);
        const key = ia * 1e7 + ib;
        if (seen.has(key)) continue;
        seen.add(key);
        const A = tris[ia];
        const B = tris[ib];
        if ([0, 1, 2].some((k) => A.lo[k] > B.hi[k] || B.lo[k] > A.hi[k])) continue;
        const near = (p, q) => Math.abs(p[0] - q[0]) < 1e-4 && Math.abs(p[1] - q[1]) < 1e-4 && Math.abs(p[2] - q[2]) < 1e-4;
        if (A.p.every((p) => B.p.some((q) => near(p, q))) && B.p.every((p) => A.p.some((q) => near(p, q)))) {
          duplicates += 1;
          problems.push(`duplicate triangle: ${A.part} (${A.material}) / ${B.part} (${B.material})`);
          continue;
        }
        const facing = dot(A.n, B.n);
        if (Math.abs(facing) < 0.9995) continue;
        const gap = Math.max(...B.p.map((q) => Math.abs(dot(A.n, sub(q, A.p[0])))), ...A.p.map((q) => Math.abs(dot(B.n, sub(q, B.p[0])))));
        if (gap > tol) continue;
        const u = scale(sub(A.p[1], A.p[0]), 1 / len(sub(A.p[1], A.p[0])));
        const v = cross(A.n, u);
        const flat = (p) => [dot(sub(p, A.p[0]), u), dot(sub(p, A.p[0]), v)];
        const overlap = clip(A.p.map(flat), B.p.map(flat));
        const area = overlap.length >= 3 ? Math.abs(area2(overlap)) : 0;
        if (area < Math.max(1e-8, 1e-3 * Math.min(A.area, B.area))) continue;
        // exposure: sample the overlap (centroid + halfway to each corner), nudge to both sides
        const cx = overlap.reduce((s, q) => s + q[0], 0) / overlap.length;
        const cy = overlap.reduce((s, q) => s + q[1], 0) / overlap.length;
        const samples = [[cx, cy], ...overlap.map((q) => [(q[0] + cx) / 2, (q[1] + cy) / 2])];
        let open = 0;
        for (const [sx, sy] of samples) {
          const point = add(A.p[0], add(scale(u, sx), scale(v, sy)));
          if (!insideAny(add(point, scale(A.n, NUDGE))) || !insideAny(add(point, scale(A.n, -NUDGE)))) open += 1;
        }
        const exposed = (area * open) / samples.length;
        const pair = [A.part, B.part].sort().join(' <> ');
        const kind = facing > 0 ? 'same-facing' : 'opposite-facing';
        const gkey = `${pair} [${kind}]`;
        if (!groups.has(gkey)) groups.set(gkey, { pair, kind, materials: new Set(), pairs: 0, area: 0, exposed: 0, gap: 0 });
        const g = groups.get(gkey);
        g.materials.add(A.material);
        g.materials.add(B.material);
        g.pairs += 1;
        g.area += area;
        g.exposed += exposed;
        g.gap = Math.max(g.gap, gap);
      }
    }
  }
  const rows = [...groups.values()].map((g) => {
    const mixed = g.materials.size > 1 || g.kind === 'opposite-facing';
    const status = g.exposed < MIN_EXPOSED ? 'hidden' : mixed ? 'FAIL' : 'warn';
    return { ...g, materials: [...g.materials].join(' / '), status };
  });
  return { tris: tris.length, problems, duplicates, rows };
}

// ------------------------------------------------------------------------------------------------ report
let failed = 0;
const cm2 = (a) => `${(a * 1e4).toFixed(2)} cm²`;
for (const file of files) {
  const r = check(file);
  const fails = r.rows.filter((row) => row.status === 'FAIL');
  const warns = r.rows.filter((row) => row.status === 'warn');
  const hidden = r.rows.filter((row) => row.status === 'hidden');
  const bad = fails.length > 0 || r.problems.length > 0;
  if (bad) failed += 1;
  const exposed = fails.reduce((s, row) => s + row.exposed, 0);
  console.log(`${bad ? 'FAIL' : 'ok  '} ${path.basename(file).padEnd(20)} tris=${String(r.tris).padStart(5)}`
    + ` exposed-mixed=${fails.length} (${cm2(exposed)}) same-material=${warns.length} hidden=${hidden.length} problems=${r.problems.length}`);
  for (const p of r.problems.slice(0, 10)) console.log(`       ${p}`);
  for (const row of verbose ? r.rows : fails) {
    console.log(`       ${row.status.padEnd(6)} ${row.pair} [${row.kind}] pairs=${row.pairs} overlap=${cm2(row.area)}`
      + ` exposed=${cm2(row.exposed)} gap=${row.gap.toExponential(1)} (${row.materials})`);
  }
}
console.log(`${files.length} file(s), ${failed} failing`);
process.exitCode = failed ? 1 : 0;
