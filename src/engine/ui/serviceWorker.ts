/** Register the production cache layer without affecting Vite development sessions. */
export function registerServiceWorker(): void {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;

  const baseUrl = new URL(import.meta.env.BASE_URL, window.location.href);
  const workerUrl = new URL('sw.js', baseUrl);
  void navigator.serviceWorker.register(workerUrl, { scope: baseUrl.pathname })
    .catch((error: unknown) => {
      // Caching is an optimization; the game remains fully usable when it is unavailable.
      console.warn('[cache] service worker unavailable', error);
    });
}
