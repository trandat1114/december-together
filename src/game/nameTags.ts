import { entityIndex, type CoreComponents, type Entity } from '../engine/ecs';
import type { IsoCamera } from '../engine/renderer/camera';

/** A name shown above a character's head; only accented (warm yellow) tags are rendered in the world. */
export interface NameTag {
  entity: Entity;
  name: string;
  height: number;
  accent?: boolean;
}
export interface TagLabel {
  x: number;
  y: number;
  text: string;
  alpha: number;
  accent?: boolean;
}

/**
 * Projects the tags into CSS pixels for the HUD. Tags fade out when zoomed far out (the whole archipelago view)
 * and skip hidden entities (Santa inside a chimney). Labels are pooled: no per-frame allocation once warm.
 */
export function updateNameTags(tags: readonly NameTag[], c: CoreComponents, camera: IsoCamera, cssW: number, cssH: number, out: TagLabel[], pool: TagLabel[]): void {
  out.length = 0;
  const fade = Math.min(1, Math.max(0, (camera.current.zoom - 0.5) / 0.25));
  if (fade <= 0) return;
  const m = camera.viewProj;
  const T = c.Transform;
  const R = c.Renderable;
  let k = 0;
  for (const t of tags) {
    // Keep the world readable: named/important characters use the warm-yellow accent; generic names stay hidden.
    if (!t.accent) continue;
    const i = entityIndex(t.entity);
    if ((R.flags[i]! & 1) === 0) continue;
    const x = T.x[i]!;
    const y = T.y[i]! + t.height * T.scale[i]! + 0.12;
    const z = T.z[i]!;
    const w = m[3]! * x + m[7]! * y + m[11]! * z + m[15]! || 1;
    const nx = (m[0]! * x + m[4]! * y + m[8]! * z + m[12]!) / w;
    const ny = (m[1]! * x + m[5]! * y + m[9]! * z + m[13]!) / w;
    if (nx < -1.05 || nx > 1.05 || ny < -1.05 || ny > 1.12) continue;
    const l = pool[k] ?? (pool[k] = { x: 0, y: 0, text: '', alpha: 0 });
    k++;
    l.x = (nx * 0.5 + 0.5) * cssW;
    l.y = (0.5 - ny * 0.5) * cssH;
    l.text = t.name;
    l.alpha = fade;
    l.accent = t.accent;
    out.push(l);
  }
  // nearer characters (lower on screen) keep their spot; a tag that would overlap one below is lifted above it
  out.sort((a, b) => b.y - a.y);
  for (let i = 1; i < out.length; i++) {
    const l = out[i]!;
    const w = l.text.length * 6.6 + 16;
    for (let j = 0; j < i; j++) {
      const o = out[j]!;
      const ow = o.text.length * 6.6 + 16;
      if (Math.abs(l.x - o.x) < (w + ow) / 2 && Math.abs(l.y - o.y) < 21) l.y = o.y - 21;
    }
  }
  // draw far (higher) tags first so nearer ones overlap them
  out.sort((a, b) => a.y - b.y);
}
