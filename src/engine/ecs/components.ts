import { defineComponent } from './world';
import type { ComponentStore, World } from './world';

export const TransformSchema = {
  x: 'f32',
  y: 'f32',
  z: 'f32',
  rotY: 'f32',
  scale: 'f32',
} as const;

export const RenderableSchema = {
  mesh: 'u16',
  flags: 'u8',
  tint: 'u32',
} as const;

export const LightSchema = {
  r: 'f32',
  g: 'f32',
  b: 'f32',
  intensity: 'f32',
  radius: 'f32',
  offsetY: 'f32',
} as const;

export const SwaySchema = {
  amplitude: 'f32',
  frequency: 'f32',
  phase: 'f32',
} as const;

export type TransformStore = ComponentStore<typeof TransformSchema>;
export type RenderableStore = ComponentStore<typeof RenderableSchema>;
export type LightStore = ComponentStore<typeof LightSchema>;
export type SwayStore = ComponentStore<typeof SwaySchema>;

export interface CoreComponents {
  readonly Transform: TransformStore;
  readonly Renderable: RenderableStore;
  readonly Light: LightStore;
  readonly Sway: SwayStore;
  readonly transform: TransformStore;
  readonly renderable: RenderableStore;
  readonly light: LightStore;
  readonly sway: SwayStore;
}

export function registerCoreComponents(world: World): CoreComponents {
  const Transform = defineComponent(world, 'Transform', TransformSchema);
  const Renderable = defineComponent(world, 'Renderable', RenderableSchema, { tint: 0xffffffff });
  const Light = defineComponent(world, 'Light', LightSchema);
  const Sway = defineComponent(world, 'Sway', SwaySchema);
  return {
    Transform,
    Renderable,
    Light,
    Sway,
    transform: Transform,
    renderable: Renderable,
    light: Light,
    sway: Sway,
  };
}
