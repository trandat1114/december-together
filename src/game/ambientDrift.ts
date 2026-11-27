import type { IsoCamera } from '../engine/renderer/camera';

/**
 * Ambient Mode camera: a very slow Lissajous drift and gentle zoom "breathing" around the home view, so the
 * village feels alive while the UI is hidden. Pauses for a while after any user interaction; disabled entirely
 * with reduced motion (ART_BIBLE §2: no camera shake, reduced motion removes decorative movement).
 */
export class AmbientDrift {
  /** Seconds of stillness after an interaction before drifting resumes. */
  idleDelay = 12;
  amplitude = 1.1;
  zoomBreath = 0.035;
  private idle = 0;
  private phase = 0;
  private home: { x: number; z: number; zoom: number } | null = null;

  constructor(private readonly camera: IsoCamera) {}

  /** Call on pointer/keyboard interaction with the world. */
  interact(): void {
    this.idle = 0;
    this.home = null;
  }

  update(dt: number, active: boolean, reducedMotion: boolean): void {
    if (!active || reducedMotion) {
      this.idle = 0;
      this.home = null;
      return;
    }
    this.idle += dt;
    if (this.idle < this.idleDelay) return;
    const t = this.camera.target;
    if (!this.home) {
      this.home = { x: t.x, z: t.z, zoom: t.zoom };
      this.phase = 0;
    }
    this.phase += dt;
    // ~140 s and ~95 s periods; eases in over the first 8 s so the start is imperceptible
    const ease = Math.min(1, this.phase / 8);
    const a = (this.phase / 140) * Math.PI * 2;
    const b = (this.phase / 95) * Math.PI * 2;
    t.x = this.home.x + Math.sin(a) * this.amplitude * ease;
    t.z = this.home.z + Math.sin(b) * this.amplitude * 0.7 * ease;
    t.zoom = this.home.zoom * (1 + Math.sin(a * 0.5) * this.zoomBreath * ease);
    this.camera.clampTarget();
  }
}
