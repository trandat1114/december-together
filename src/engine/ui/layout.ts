export interface UiRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface LayoutWidget {
  id: string;
  rect: UiRect;
  visible: boolean;
  enabled: boolean;
  focusable: boolean;
  order: number;
}

export function contains(rect: UiRect, x: number, y: number): boolean {
  return x >= rect.x && x <= rect.x + rect.w && y >= rect.y && y <= rect.y + rect.h;
}

/** Hit tests from the visually topmost widget to the bottommost widget. */
export function hitTestWidgets<T extends LayoutWidget>(widgets: readonly T[], x: number, y: number): T | null {
  for (let index = widgets.length - 1; index >= 0; index -= 1) {
    const widget = widgets[index];
    if (widget && widget.visible && widget.enabled && contains(widget.rect, x, y)) return widget;
  }
  return null;
}

export function focusableWidgets<T extends LayoutWidget>(widgets: readonly T[]): T[] {
  return widgets
    .filter((widget) => widget.visible && widget.enabled && widget.focusable)
    .slice()
    .sort((a, b) => a.order - b.order);
}

/** Returns the next explicit focus target, wrapping at either end. */
export function nextFocusId<T extends LayoutWidget>(widgets: readonly T[], currentId: string | null, direction: 1 | -1): string | null {
  const focusable = focusableWidgets(widgets);
  if (focusable.length === 0) return null;
  const currentIndex = focusable.findIndex((widget) => widget.id === currentId);
  const next = currentIndex < 0
    ? (direction > 0 ? 0 : focusable.length - 1)
    : (currentIndex + direction + focusable.length) % focusable.length;
  return focusable[next]?.id ?? null;
}

/** Converts a logical CSS-pixel rectangle to backing-store pixels. */
export function scaleRect(rect: UiRect, backingScale: number): UiRect {
  return {
    x: rect.x * backingScale,
    y: rect.y * backingScale,
    w: rect.w * backingScale,
    h: rect.h * backingScale,
  };
}
