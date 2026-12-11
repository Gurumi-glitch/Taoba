import { isCommandError } from "./api";
import type { CommandError, FailureKind } from "./bindings/ipc";

/** Waits between retries of a failing site; the last one repeats. */
const RETRY_MS = [20_000, 40_000, 80_000, 300_000];

export type Poller = {
  /** Refreshes at once and resets the retry interval. */
  now: () => void;
  stop: () => void;
};

/**
 * Runs `refresh` while the page is visible: again `intervalMs` after a
 * success, per RETRY_MS after failures, never after `formatChanged` until
 * `now()`. `refresh` resolves to the failure kind, or `null` on success.
 */
export function poll(
  refresh: () => Promise<FailureKind | null>,
  intervalMs: number,
): Poller {
  let timer: ReturnType<typeof setTimeout> | undefined;
  // Bumped by every run and pause, so a run that returns late is dropped.
  let generation = 0;
  let failures = 0;
  let halted = false;

  async function run(): Promise<void> {
    pause();
    const mine = generation;
    const failure = await refresh();
    if (mine === generation) {
      schedule(failure);
    }
  }

  function schedule(failure: FailureKind | null): void {
    halted = failure === "formatChanged";
    if (failure === null) {
      failures = 0;
      timer = setTimeout(run, intervalMs);
    } else if (!halted) {
      failures += 1;
      const wait = RETRY_MS[Math.min(failures, RETRY_MS.length) - 1];
      timer = setTimeout(run, wait);
    }
  }

  function pause(): void {
    clearTimeout(timer);
    timer = undefined;
    generation += 1;
  }

  function onVisibilityChange(): void {
    if (document.visibilityState !== "visible") {
      pause();
    } else if (!halted) {
      void run();
    }
  }

  document.addEventListener("visibilitychange", onVisibilityChange);
  if (document.visibilityState === "visible") {
    void run();
  }
  return {
    now: () => {
      failures = 0;
      void run();
    },
    stop: () => {
      document.removeEventListener("visibilitychange", onVisibilityChange);
      pause();
    },
  };
}

export function pollCommand<T>(
  command: () => Promise<T>,
  intervalMs: number,
  on: { answer: (answer: T) => void; error: (err: CommandError) => void },
): Poller {
  let stopped = false;
  const poller = poll(async () => {
    try {
      const answer = await command();
      if (!stopped) on.answer(answer);
      return null;
    } catch (err) {
      if (!isCommandError(err)) throw err;
      if (!stopped) on.error(err);
      return err.kind;
    }
  }, intervalMs);
  return {
    now: poller.now,
    stop: () => {
      stopped = true;
      poller.stop();
    },
  };
}
