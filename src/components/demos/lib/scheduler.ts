/**
 * Shared scheduling for the demo scenes.
 *
 * Two rules keep the memory peak bounded on mobile:
 *
 * 1. Scene creation is serialized. Building an engine allocates its GPU
 *    resources synchronously, and on iOS Safari two engines being constructed
 *    at the same time can exceed the tab's memory budget and reload the page.
 *    Jobs that are no longer wanted when their turn comes are skipped.
 *
 * 2. Scene creation is deferred while the page is scrolling. A fast flick
 *    crosses many demo cards; without this the viewer would start fetching and
 *    uploading several heavy scenes (Sponza alone is 53 MB) for cards that are
 *    already gone by the time the loads finish.
 */

/** How long after the last scroll event the page is considered idle. */
const SCROLL_IDLE_DELAY_MS = 180;

let scrollActive = false;
let idleTimer: number | undefined;
const idleListeners = new Set<() => void>();
let listening = false;

function notifyIdle(): void {
  scrollActive = false;
  idleTimer = undefined;
  for (const listener of [...idleListeners]) listener();
}

function onScroll(): void {
  scrollActive = true;
  if (idleTimer != null) window.clearTimeout(idleTimer);
  idleTimer = window.setTimeout(notifyIdle, SCROLL_IDLE_DELAY_MS);
}

function ensureListening(): void {
  if (listening || typeof window === 'undefined') return;
  listening = true;
  // Capture so scroll events from nested scroll containers are observed too.
  window.addEventListener('scroll', onScroll, { passive: true, capture: true });
}

/** Resolves once no scroll event has been seen for {@link SCROLL_IDLE_DELAY_MS}. */
export function waitForScrollIdle(): Promise<void> {
  ensureListening();
  if (!scrollActive) return Promise.resolve();
  return new Promise<void>((resolve) => {
    const listener = () => {
      idleListeners.delete(listener);
      resolve();
    };
    idleListeners.add(listener);
  });
}

let queue: Promise<unknown> = Promise.resolve();

/**
 * Runs `job` after every previously queued job, unless `shouldRun` returns
 * false when its turn comes. The queue keeps moving after a rejected job.
 */
export function runExclusive<T>(
  job: () => Promise<T>,
  shouldRun: () => boolean
): Promise<T | undefined> {
  const result = queue.then(async () => {
    if (!shouldRun()) return undefined;
    return job();
  });
  queue = result.then(
    () => undefined,
    () => undefined
  );
  return result;
}
