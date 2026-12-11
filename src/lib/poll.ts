import { isCommandError } from "./api";
import type { CommandError, FailureKind, Priority } from "./bindings/ipc";

const FIRST_RETRY_MS = 20_000;
const DOUBLED_RETRIES = 3;
const LAST_RETRY_MS = 300_000;
const RETRY_WAITS_MS = [
  ...Array.from({ length: DOUBLED_RETRIES }, (_, i) => FIRST_RETRY_MS * 2 ** i),
  LAST_RETRY_MS,
];

export type Poller = {
  now: () => void;
  stop: () => void;
};

export function poll(
  refresh: (priority: Priority) => Promise<FailureKind | null>,
  intervalMs: number,
): Poller {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let generation = 0;
  let failures = 0;
  let halted = false;

  async function run(priority: Priority): Promise<void> {
    pause();
    const mine = generation;
    const failure = await refresh(priority);
    if (mine === generation) {
      schedule(failure);
    }
  }

  function schedule(failure: FailureKind | null): void {
    halted = failure === "formatChanged";
    if (failure === null) {
      failures = 0;
      timer = setTimeout(run, intervalMs, "poll");
    } else if (!halted) {
      failures += 1;
      const wait =
        RETRY_WAITS_MS[Math.min(failures, RETRY_WAITS_MS.length) - 1];
      timer = setTimeout(run, wait, "poll");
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
      void run("tap");
    }
  }

  document.addEventListener("visibilitychange", onVisibilityChange);
  if (document.visibilityState === "visible") {
    void run("tap");
  }
  return {
    now: () => {
      failures = 0;
      void run("tap");
    },
    stop: () => {
      document.removeEventListener("visibilitychange", onVisibilityChange);
      pause();
    },
  };
}

export function pollCommand<T>(
  command: (priority: Priority) => Promise<T>,
  intervalMs: number,
  on: { answer: (answer: T) => void; error: (err: CommandError) => void },
): Poller {
  let stopped = false;
  const poller = poll(async (priority) => {
    try {
      const answer = await command(priority);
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
