export interface LoadingScreen {
  show(message?: string): void;
  update(progress: number, message: string): void;
  complete(): void;
  hide(): void;
}

const clamp = (value: number): number => Math.min(1, Math.max(0, value));

/** Small DOM-only boot screen shown before the WebGPU canvas is ready. */
export function createLoadingScreen(root: HTMLElement | null = document.getElementById('loading-screen')): LoadingScreen {
  const progressBar = root?.querySelector<HTMLElement>('[data-loading-progress]') ?? null;
  const percent = root?.querySelector<HTMLElement>('[data-loading-percent]') ?? null;
  const messageElement = root?.querySelector<HTMLElement>('[data-loading-message]') ?? null;

  const update = (progress: number, message: string): void => {
    if (!root) return;
    const value = Math.round(clamp(progress) * 100);
    root.dataset.state = 'loading';
    root.setAttribute('aria-busy', 'true');
    root.setAttribute('aria-label', message);
    progressBar?.style.setProperty('--loading-progress', `${value}%`);
    progressBar?.setAttribute('aria-valuenow', String(value));
    if (percent) percent.textContent = `${value}%`;
    if (messageElement) messageElement.textContent = message;
  };

  return {
    show(message = 'Preparing the winter village'): void {
      update(0, message);
    },
    update,
    complete(): void {
      update(1, 'The village is ready');
      if (root) {
        root.dataset.state = 'ready';
        root.setAttribute('aria-busy', 'false');
      }
    },
    hide(): void {
      if (!root) return;
      root.dataset.state = 'hidden';
      root.setAttribute('aria-busy', 'false');
    },
  };
}
