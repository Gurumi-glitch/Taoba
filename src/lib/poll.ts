// Refreshes the visible screen on an interval, paused while the page is
// hidden (app in the background, screen off, window minimized).

/**
 * Runs `refresh` now and every `intervalMs` while the page is visible, and
 * at once when it becomes visible again. Returns the function that stops it.
 */
export function poll(refresh: () => void, intervalMs: number): () => void {
  let timer: ReturnType<typeof setInterval> | undefined;

  function start(): void {
    pause();
    refresh();
    timer = setInterval(refresh, intervalMs);
  }

  function pause(): void {
    clearInterval(timer);
    timer = undefined;
  }

  function onVisibilityChange(): void {
    if (document.visibilityState === "visible") {
      start();
    } else {
      pause();
    }
  }

  document.addEventListener("visibilitychange", onVisibilityChange);
  if (document.visibilityState === "visible") {
    start();
  }
  return () => {
    document.removeEventListener("visibilitychange", onVisibilityChange);
    pause();
  };
}
