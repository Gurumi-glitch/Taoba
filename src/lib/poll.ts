import { commandErrorOf, isCommandError, logWarning } from "./api";
import type { CommandError, FailureKind, Priority } from "./bindings/ipc";

const FIRST_RETRY_MS = 20_000;
const DOUBLED_RETRIES = 3;
const LAST_RETRY_MS = 300_000;
const RETRY_WAITS_MS = [
  ...Array.from({ length: DOUBLED_RETRIES }, (_, i) => FIRST_RETRY_MS * 2 ** i),
  LAST_RETRY_MS,
];
const TRANSIENT_FAILURES: ReadonlySet<FailureKind> = new Set([
  "offline",
  "unavailable",
]);

function isSettled(failure: FailureKind | null): boolean {
  return failure === null || !TRANSIENT_FAILURES.has(failure);
}

export type Poller = {
  now: () => void;
  stop: () => void;
};

export function poll(
  refresh: (
    priority: Priority,
    isLatest: () => boolean,
    failureOf: (err: unknown) => CommandError,
  ) => Promise<FailureKind | null>,
  intervalMs: number | null,
): Poller {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let latest = 0;
  let inFlight = false;
  let stopped = false;
  let failures = 0;
  let halted = false;
  let streakLogged = false;
  let appFailed = false;

  function failureOf(err: unknown): CommandError {
    if (!isCommandError(err)) {
      appFailed = true;
      if (!streakLogged) {
        streakLogged = true;
        void logWarning(String(err));
      }
    }
    return commandErrorOf(err);
  }

  async function run(priority: Priority): Promise<void> {
    if (stopped) return;
    clearTimeout(timer);
    const mine = ++latest;
    const isLatest = () => !stopped && mine === latest;
    inFlight = true;
    appFailed = false;
    let failure: FailureKind | null;
    try {
      failure = await refresh(priority, isLatest, failureOf);
    } catch (err) {
      failure = failureOf(err).kind;
    }
    if (failure === null) streakLogged = false;
    if (!isLatest()) return;
    inFlight = false;
    record(failure);
    if (intervalMs === null && (appFailed || isSettled(failure))) {
      stop();
    } else if (document.visibilityState === "visible") {
      schedule();
    }
  }

  function record(failure: FailureKind | null): void {
    halted = failure === "formatChanged";
    if (failure === null) {
      failures = 0;
    } else if (!halted) {
      failures += 1;
    }
  }

  function schedule(): void {
    if (halted) return;
    const wait =
      failures === 0
        ? intervalMs
        : RETRY_WAITS_MS[Math.min(failures, RETRY_WAITS_MS.length) - 1];
    if (wait !== null) timer = setTimeout(run, wait, "poll");
  }

  function onVisibilityChange(): void {
    if (document.visibilityState !== "visible") {
      clearTimeout(timer);
    } else if (!halted && !inFlight) {
      void run("tap");
    }
  }

  function stop(): void {
    document.removeEventListener("visibilitychange", onVisibilityChange);
    clearTimeout(timer);
    stopped = true;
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
    stop,
  };
}

type Answered<T> = {
  answer: (answer: T) => void;
  error: (err: CommandError) => void;
};

export function pollCommand<T>(
  command: (priority: Priority) => Promise<T>,
  intervalMs: number,
  on: Answered<T>,
): Poller {
  return askCommand(command, intervalMs, on);
}

export function fetchCommand<T>(
  command: (priority: Priority) => Promise<T>,
  on: Answered<T>,
): Poller {
  return askCommand(() => command("tap"), null, on);
}

function askCommand<T>(
  command: (priority: Priority) => Promise<T>,
  intervalMs: number | null,
  on: Answered<T>,
): Poller {
  return poll(async (priority, isLatest, failureOf) => {
    try {
      const answer = await command(priority);
      if (isLatest()) on.answer(answer);
      return null;
    } catch (err) {
      const failure = failureOf(err);
      if (isLatest()) on.error(failure);
      return failure.kind;
    }
  }, intervalMs);
}
