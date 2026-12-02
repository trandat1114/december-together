import type { CameraMode, IsoCamera } from '../renderer/camera';

export interface CharacterMoveAxes {
  forward: number;
  strafe: number;
}

/**
 * Pointer / wheel / touch / keyboard camera controls on the canvas.
 * `shouldIgnore` lets the canvas UI claim a pointer before the world sees it (no click-through).
 */
export class CameraControls {
  private pointers = new Map<number, { x: number; y: number; startX: number; startY: number; mode: 'pan' | 'rotate' }>();
  private pinchDist = 0;
  private multiTouch = false;
  private keys = new Set<string>();
  private readonly movement: CharacterMoveAxes = { forward: 0, strafe: 0 };
  enabled = true;
  /** Set by the UI layer: returns true when the event position is over a UI widget. */
  shouldIgnore: (x: number, y: number) => boolean = () => false;
  onInteract: () => void = () => {};
  /** Called for a tap/click that did not turn into a camera drag. */
  onClick: (x: number, y: number) => void = () => {};
  /** Escape returns from the selected hero's character camera. */
  onExitFirstPerson: () => void = () => {};
  /** Cycle the selected hero between first-person and third-person. */
  onCycleCamera: () => void = () => {};
  /** Select a camera mode explicitly; the main game decides whether a character is available to follow. */
  onSetCameraMode: (mode: CameraMode) => void = () => {};

  constructor(private readonly canvas: HTMLCanvasElement, private readonly camera: IsoCamera) {
    canvas.addEventListener('pointerdown', this.onDown);
    canvas.addEventListener('pointermove', this.onMove);
    canvas.addEventListener('pointerup', this.onUp);
    canvas.addEventListener('pointercancel', this.onUp);
    canvas.addEventListener('contextmenu', this.onContextMenu);
    canvas.addEventListener('wheel', this.onWheel, { passive: false });
    window.addEventListener('keydown', this.onKey);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
  }

  dispose(): void {
    this.canvas.removeEventListener('pointerdown', this.onDown);
    this.canvas.removeEventListener('pointermove', this.onMove);
    this.canvas.removeEventListener('pointerup', this.onUp);
    this.canvas.removeEventListener('pointercancel', this.onUp);
    this.canvas.removeEventListener('contextmenu', this.onContextMenu);
    this.canvas.removeEventListener('wheel', this.onWheel);
    window.removeEventListener('keydown', this.onKey);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onBlur);
    this.pointers.clear();
    this.keys.clear();
  }

  private onBlur = (): void => {
    this.keys.clear();
  };

  private onContextMenu = (e: MouseEvent): void => {
    e.preventDefault();
  };

  private ndc(x: number, y: number): [number, number] {
    const r = this.canvas.getBoundingClientRect();
    return [((x - r.left) / r.width) * 2 - 1, 1 - ((y - r.top) / r.height) * 2];
  }

  private onDown = (e: PointerEvent): void => {
    if (!this.enabled || this.shouldIgnore(e.clientX, e.clientY)) return;
    if (e.pointerType === 'mouse' && e.button !== 0 && e.button !== 1 && e.button !== 2) return;
    const mode = e.pointerType === 'mouse' && (e.button === 2 || (e.button === 0 && e.altKey)) ? 'rotate' : 'pan';
    if (mode === 'rotate') e.preventDefault();
    this.canvas.setPointerCapture(e.pointerId);
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, startX: e.clientX, startY: e.clientY, mode });
    if (this.pointers.size === 2) {
      this.multiTouch = true;
      this.pinchDist = this.currentPinch();
    }
    this.onInteract();
  };

  private onMove = (e: PointerEvent): void => {
    const p = this.pointers.get(e.pointerId);
    if (!p || !this.enabled) return;
    const h = this.canvas.getBoundingClientRect().height;
    if (this.pointers.size === 1) {
      if (p.mode === 'rotate') {
        if (this.camera.isFirstPerson) this.camera.lookFirstPerson(-(e.clientX - p.x) * 0.008, (e.clientY - p.y) * 0.005);
        else if (this.camera.isThirdPerson) this.camera.lookThirdPerson(-(e.clientX - p.x) * 0.008, (e.clientY - p.y) * 0.005);
        else this.camera.rotateBy(-(e.clientX - p.x) * 0.008);
      }
      else this.camera.panPixels(e.clientX - p.x, e.clientY - p.y, h);
    } else if (this.pointers.size === 2) {
      p.x = e.clientX;
      p.y = e.clientY;
      const d = this.currentPinch();
      if (this.pinchDist > 0 && d > 0) {
        const [cx, cy] = this.pinchCenter();
        const [nx, ny] = this.ndc(cx, cy);
        this.camera.zoomAt(d / this.pinchDist, nx, ny);
      }
      this.pinchDist = d;
      return;
    }
    p.x = e.clientX;
    p.y = e.clientY;
  };

  private onUp = (e: PointerEvent): void => {
    const p = this.pointers.get(e.pointerId);
    this.pointers.delete(e.pointerId);
    if (this.canvas.hasPointerCapture(e.pointerId)) this.canvas.releasePointerCapture(e.pointerId);
    this.pinchDist = this.pointers.size === 2 ? this.currentPinch() : 0;
    if (p?.mode === 'rotate') {
      // Isometric drags return to authored 45° views; first-person mouse-look must keep the exact heading.
      if (!this.camera.isCharacterView) this.camera.snapYaw();
      this.onInteract();
    }
    if (p && p.mode === 'pan' && !this.multiTouch && this.pointers.size === 0 && (e.pointerType !== 'mouse' || e.button === 0) && Math.hypot(e.clientX - p.startX, e.clientY - p.startY) < 8) this.onClick(e.clientX, e.clientY);
    if (this.pointers.size === 0) this.multiTouch = false;
  };

  private onWheel = (e: WheelEvent): void => {
    if (!this.enabled || this.shouldIgnore(e.clientX, e.clientY)) return;
    e.preventDefault();
    const delta = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
    const [nx, ny] = this.ndc(e.clientX, e.clientY);
    this.camera.zoomAt(Math.exp(-delta * 0.0015), nx, ny);
    this.onInteract();
  };

  private onKey = (e: KeyboardEvent): void => {
    if (!this.enabled || e.target instanceof HTMLInputElement) return;
    const k = e.key.toLowerCase();
    if (k === 'escape' && this.camera.isCharacterView) {
      this.onExitFirstPerson();
      e.preventDefault();
      this.onInteract();
      return;
    }
    if (k === 'v') {
      this.onCycleCamera();
      e.preventDefault();
      this.onInteract();
      return;
    }
    if (k === '1' || k === '2' || k === '3') {
      this.onSetCameraMode(k === '1' ? 'isometric' : k === '2' ? 'third-person' : 'first-person');
      e.preventDefault();
      this.onInteract();
      return;
    }
    if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', 'w', 'a', 's', 'd'].includes(k)) {
      this.keys.add(k);
      e.preventDefault();
      this.onInteract();
    } else if (k === 'q') {
      this.camera.rotateSnap(-1);
      e.preventDefault();
      this.onInteract();
    } else if (k === 'e') {
      this.camera.rotateSnap(1);
      e.preventDefault();
      this.onInteract();
    } else if (k === 'r') {
      this.camera.resetYaw();
      e.preventDefault();
      this.onInteract();
    } else if (k === '+' || k === '=') {
      this.camera.zoomAt(1.15, 0, 0);
      this.onInteract();
    } else if (k === '-' || k === '_') {
      this.camera.zoomAt(1 / 1.15, 0, 0);
      this.onInteract();
    }
  };

  private onKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.key.toLowerCase());
  };

  /** Current WASD/arrow axes for a selected character. Values stay in [-1, 1]. */
  readMovement(): Readonly<CharacterMoveAxes> {
    let forward = 0;
    let strafe = 0;
    if (this.keys.has('arrowup') || this.keys.has('w')) forward += 1;
    if (this.keys.has('arrowdown') || this.keys.has('s')) forward -= 1;
    if (this.keys.has('arrowleft') || this.keys.has('a')) strafe -= 1;
    if (this.keys.has('arrowright') || this.keys.has('d')) strafe += 1;
    this.movement.forward = Math.max(-1, Math.min(1, forward));
    this.movement.strafe = Math.max(-1, Math.min(1, strafe));
    return this.movement;
  }

  /** Continuous keyboard panning, called once per frame. */
  update(dt: number): void {
    if (!this.keys.size) return;
    if (this.camera.isFirstPerson) {
      let forward = 0;
      let strafe = 0;
      if (this.keys.has('arrowup') || this.keys.has('w')) forward += 4.8;
      if (this.keys.has('arrowdown') || this.keys.has('s')) forward -= 4.8;
      if (this.keys.has('arrowleft') || this.keys.has('a')) strafe -= 4.2;
      if (this.keys.has('arrowright') || this.keys.has('d')) strafe += 4.2;
      this.camera.moveFirstPerson(forward, strafe, dt);
      return;
    }
    if (this.camera.isThirdPerson) return;
    const speed = 520 * dt;
    let dx = 0;
    let dy = 0;
    if (this.keys.has('arrowleft') || this.keys.has('a')) dx += speed;
    if (this.keys.has('arrowright') || this.keys.has('d')) dx -= speed;
    if (this.keys.has('arrowup') || this.keys.has('w')) dy += speed;
    if (this.keys.has('arrowdown') || this.keys.has('s')) dy -= speed;
    this.camera.panPixels(dx, dy, this.canvas.getBoundingClientRect().height);
  }

  private currentPinch(): number {
    const [a, b] = [...this.pointers.values()];
    return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
  }

  private pinchCenter(): [number, number] {
    const [a, b] = [...this.pointers.values()];
    return a && b ? [(a.x + b.x) / 2, (a.y + b.y) / 2] : [0, 0];
  }
}
