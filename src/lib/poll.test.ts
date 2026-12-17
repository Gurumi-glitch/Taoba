import { mockIPC } from "@tauri-apps/api/mocks";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { isCommandError, route } from "./api";
import type { CommandError, FailureKind, Priority } from "./bindings/ipc";
import { deferred } from "./deferred";
import { fetchCommand, poll, pollCommand } from "./poll";

let logged: unknown[] = [];

beforeEach(() => {
  vi.useFakeTimers();
  logged = [];
  mockIPC((cmd, args) => {
    if (cmd === "log_warning") logged.push(args);
  });
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

function refreshAnswering(...results: (FailureKind | null)[]) {
  return vi.fn<(priority: Priority) => Promise<FailureKind | null>>(
    async () => results.shift() ?? null,
  );
}

async function callsAfter(
  refresh: ReturnType<typeof refreshAnswering>,
  seconds: number,
): Promise<number> {
  const before = refresh.mock.calls.length;
  await vi.advanceTimersByTimeAsync(seconds * 1000);
  return refresh.mock.calls.length - before;
}

test("refreshes at once, then every interval while it succeeds", async () => {
  const refresh = refreshAnswering();
  const poller = poll(refresh, 20_000);

  expect(refresh).toHaveBeenCalledTimes(1);
  expect(await callsAfter(refresh, 19.9)).toBe(0);
  expect(await callsAfter(refresh, 0.1)).toBe(1);
  expect(await callsAfter(refresh, 20)).toBe(1);
  poller.stop();
});

test("the first refresh and now() are taps, the timed ones polls", async () => {
  const refresh = refreshAnswering("unavailable");
  const poller = poll(refresh, 20_000);

  await callsAfter(refresh, 20);
  await callsAfter(refresh, 20);
  poller.now();

  expect(refresh.mock.calls.map(([priority]) => priority)).toEqual([
    "tap",
    "poll",
    "poll",
    "tap",
  ]);
  poller.stop();
});

test("retries a failing site after 20 s, 40 s, 80 s, then every 5 min", async () => {
  const refresh = refreshAnswering(
    "unavailable",
    "unavailable",
    "offline",
    "unavailable",
    "unavailable",
    "unavailable",
  );
  const poller = poll(refresh, 20_000);

  for (const wait of [20, 40, 80, 300, 300]) {
    expect(await callsAfter(refresh, wait - 0.1)).toBe(0);
    expect(await callsAfter(refresh, 0.1)).toBe(1);
  }
  poller.stop();
});

test("goes back to the interval after a success", async () => {
  const refresh = refreshAnswering("unavailable", "unavailable", null);
  const poller = poll(refresh, 20_000);

  expect(await callsAfter(refresh, 20 + 40)).toBe(2);
  expect(await callsAfter(refresh, 20)).toBe(1);
  poller.stop();
});

test("does not retry a format change, even when the page shows again", async () => {
  const refresh = refreshAnswering("formatChanged");
  const poller = poll(refresh, 20_000);

  expect(await callsAfter(refresh, 3600)).toBe(0);
  document.dispatchEvent(new Event("visibilitychange"));
  expect(await callsAfter(refresh, 1)).toBe(0);
  poller.now();
  expect(refresh).toHaveBeenCalledTimes(2);
  poller.stop();
});

test("now() refreshes at once and resets the retry interval", async () => {
  const refresh = refreshAnswering(
    "unavailable",
    "unavailable",
    "unavailable",
    "unavailable",
    "unavailable",
  );
  const poller = poll(refresh, 20_000);
  expect(await callsAfter(refresh, 20 + 40 + 80)).toBe(3);

  poller.now();
  expect(refresh).toHaveBeenCalledTimes(5);
  expect(await callsAfter(refresh, 19.9)).toBe(0);
  expect(await callsAfter(refresh, 0.1)).toBe(1);
  poller.stop();
});

test("stop() ends every refresh, a pending one and now() included", async () => {
  const refresh = refreshAnswering();
  const poller = poll(refresh, 20_000);
  poller.stop();
  poller.now();

  expect(refresh).toHaveBeenCalledTimes(1);
  expect(await callsAfter(refresh, 3600)).toBe(0);
});

function showPage(state: DocumentVisibilityState): void {
  vi.spyOn(document, "visibilityState", "get").mockReturnValue(state);
  document.dispatchEvent(new Event("visibilitychange"));
}

test("a refresh that rejects backs off and keeps refreshing", async () => {
  const refresh = vi.fn(async () => {
    throw "invalid args `at` for command `nearby`";
  });
  const poller = poll(refresh, 20_000);

  for (const wait of [20, 40, 80, 300]) {
    expect(await callsAfter(refresh, wait - 0.1)).toBe(0);
    expect(await callsAfter(refresh, 0.1)).toBe(1);
  }
  poller.stop();
});

test("showing the page while a refresh is in flight starts no other", async () => {
  const pending = deferred<FailureKind | null>();
  const refresh = vi.fn(() => pending.promise);
  const poller = poll(refresh, 20_000);

  for (let i = 0; i < 3; i++) {
    showPage("hidden");
    showPage("visible");
  }
  expect(refresh).toHaveBeenCalledTimes(1);

  pending.resolve(null);
  expect(await callsAfter(refresh, 20)).toBe(1);
  poller.stop();
});

test("a refresh that succeeds while hidden ends a format-change halt", async () => {
  const pending = deferred<FailureKind | null>();
  const replies = [
    Promise.resolve<FailureKind | null>("formatChanged"),
    pending.promise,
  ];
  const refresh = vi.fn(() => replies.shift() ?? Promise.resolve(null));
  const poller = poll(refresh, 20_000);
  await vi.advanceTimersByTimeAsync(0);
  poller.now();
  showPage("hidden");

  pending.resolve(null);
  expect(await callsAfter(refresh, 3600)).toBe(0);
  showPage("visible");
  expect(refresh).toHaveBeenCalledTimes(3);
  poller.stop();
});

test("a refresh that succeeds while hidden ends a failure streak", async () => {
  const pending = deferred<FailureKind | null>();
  const replies = [
    Promise.resolve<FailureKind | null>("unavailable"),
    Promise.resolve<FailureKind | null>("unavailable"),
    pending.promise,
    Promise.resolve<FailureKind | null>("unavailable"),
  ];
  const refresh = vi.fn(() => replies.shift() ?? Promise.resolve(null));
  const poller = poll(refresh, 20_000);
  expect(await callsAfter(refresh, 20 + 40)).toBe(2);
  showPage("hidden");

  pending.resolve(null);
  await vi.advanceTimersByTimeAsync(0);
  showPage("visible");
  expect(refresh).toHaveBeenCalledTimes(4);
  expect(await callsAfter(refresh, 19.9)).toBe(0);
  expect(await callsAfter(refresh, 0.1)).toBe(1);
  poller.stop();
});

test("only the newest of two refreshes in flight is the latest", async () => {
  const older = deferred<FailureKind | null>();
  const newer = deferred<FailureKind | null>();
  const replies = [older, newer];
  const latest: (() => boolean)[] = [];
  const poller = poll((_, isLatest) => {
    latest.push(isLatest);
    return (replies.shift() ?? newer).promise;
  }, 20_000);
  poller.now();

  newer.resolve(null);
  older.resolve(null);
  await vi.advanceTimersByTimeAsync(0);
  expect(latest.map((isLatest) => isLatest())).toEqual([false, true]);
  poller.stop();
  expect(latest.map((isLatest) => isLatest())).toEqual([false, false]);
});

test("pollCommand never lets an older answer replace a newer one", async () => {
  const older = deferred<string>();
  const newer = deferred<string>();
  const replies = [older, newer];
  const answers: string[] = [];
  const poller = pollCommand(() => (replies.shift() ?? newer).promise, 20_000, {
    answer: (answer) => answers.push(answer),
    error: () => {},
  });
  poller.now();

  newer.resolve("newer");
  older.resolve("older");
  await vi.advanceTimersByTimeAsync(0);
  expect(answers).toEqual(["newer"]);
  poller.stop();
});

test("pollCommand shows an error for any rejection and keeps refreshing", async () => {
  const command = vi.fn(async () => {
    throw new Error("panicked at src/commands.rs");
  });
  const errors: CommandError[] = [];
  const poller = pollCommand(command, 20_000, {
    answer: () => {},
    error: (err) => errors.push(err),
  });

  await vi.advanceTimersByTimeAsync(0);
  expect(errors).toHaveLength(1);
  expect(errors.every(isCommandError)).toBe(true);
  expect(await callsAfter(command, 20)).toBe(1);
  expect(errors).toHaveLength(2);
  poller.stop();
});

test("fetchCommand retries a failure, then asks no more once answered", async () => {
  const offline = { kind: "offline", message: "沒有網路連線" };
  const replies = [() => Promise.reject(offline), async () => "list"];
  const command = vi.fn(() => (replies.shift() ?? (async () => "again"))());
  const answers: string[] = [];
  fetchCommand(command, { answer: (a) => answers.push(a), error: () => {} });

  await vi.advanceTimersByTimeAsync(20_000);
  expect(command).toHaveBeenCalledTimes(2);
  expect(answers).toEqual(["list"]);
  showPage("hidden");
  showPage("visible");
  await vi.advanceTimersByTimeAsync(600_000);
  expect(command).toHaveBeenCalledTimes(2);
});

test("fetchCommand asks every retry as a tap the rider waits on", async () => {
  const offline = { kind: "offline", message: "沒有網路連線" };
  const replies = [() => Promise.reject(offline), async () => "list"];
  const command = vi.fn<(priority: Priority) => Promise<string>>(() =>
    (replies.shift() ?? (async () => "again"))(),
  );
  fetchCommand(command, { answer: () => {}, error: () => {} });

  await vi.advanceTimersByTimeAsync(20_000);

  expect(command.mock.calls.map(([priority]) => priority)).toEqual([
    "tap",
    "tap",
  ]);
});

test.each([
  "invalid",
  "unreadable",
  "notSaved",
  "notAtStation",
  "formatChanged",
])(
  "fetchCommand asks no more after a %s failure, which a retry cannot fix",
  async (kind) => {
    const command = vi.fn(() => Promise.reject({ kind, message: kind }));
    const errors: CommandError[] = [];
    fetchCommand(command, { answer: () => {}, error: (e) => errors.push(e) });

    await vi.advanceTimersByTimeAsync(0);
    showPage("hidden");
    showPage("visible");
    await vi.advanceTimersByTimeAsync(600_000);

    expect(command).toHaveBeenCalledTimes(1);
    expect(errors).toHaveLength(1);
  },
);

test("fetchCommand asks no more after the app itself failed", async () => {
  const command = vi.fn(() => Promise.reject(new Error("unknown command")));
  const errors: CommandError[] = [];
  fetchCommand(command, { answer: () => {}, error: (e) => errors.push(e) });

  await vi.advanceTimersByTimeAsync(600_000);

  expect(command).toHaveBeenCalledTimes(1);
  expect(errors).toHaveLength(1);
});

test("fetchCommand retries a site that is busy or unreachable", async () => {
  const unavailable = { kind: "unavailable", message: "網站暫時無法使用" };
  const command = vi.fn(() => Promise.reject(unavailable));
  fetchCommand(command, { answer: () => {}, error: () => {} });

  await vi.advanceTimersByTimeAsync(20_000);

  expect(command).toHaveBeenCalledTimes(2);
});

test("logs an unexpected rejection once per failure streak", async () => {
  const outcomes = ["fail", "fail", "ok", "fail"];
  const command = vi.fn(async () => {
    if (outcomes.shift() === "ok") return "answer";
    throw new Error("panicked at src/commands.rs");
  });
  const poller = pollCommand(command, 20_000, {
    answer: () => {},
    error: () => {},
  });

  await vi.advanceTimersByTimeAsync(0);
  expect(logged).toEqual([{ message: "Error: panicked at src/commands.rs" }]);
  await vi.advanceTimersByTimeAsync(20_000 + 40_000 + 20_000);
  expect(command).toHaveBeenCalledTimes(4);
  expect(logged).toHaveLength(2);
  poller.stop();
});

test("logs no failure the site or the app explains", async () => {
  const refusal: CommandError = { kind: "offline", message: "沒有網路連線" };
  const poller = pollCommand(() => Promise.reject(refusal), 20_000, {
    answer: () => {},
    error: () => {},
  });

  await vi.advanceTimersByTimeAsync(20_000);
  expect(logged).toEqual([]);
  poller.stop();
});

function holdRoutes() {
  const calls: { asked: unknown[]; cancelled: unknown[] } = {
    asked: [],
    cancelled: [],
  };
  const answer = deferred<unknown>();
  mockIPC((cmd, args) => {
    if (cmd === "cancel") calls.cancelled.push(args);
    if (cmd !== "route") return undefined;
    calls.asked.push(args);
    return answer.promise;
  });
  const poller = pollCommand(
    (priority, left) => route("R1", priority, left),
    20_000,
    { answer: () => {}, error: () => {} },
  );
  return { calls, answer, poller };
}

test("stop() cancels the request still waiting, by the id it was sent with", async () => {
  const { calls, poller } = holdRoutes();
  await vi.advanceTimersByTimeAsync(0);

  poller.stop();

  expect(calls.asked).toEqual([
    { group: "R1", priority: "tap", id: expect.any(String) },
  ]);
  expect(calls.cancelled).toEqual([{ id: expect.any(String) }]);
  expect(calls.asked).toMatchObject(calls.cancelled);
});

test("stop() after the answer came cancels nothing", async () => {
  const { calls, answer, poller } = holdRoutes();
  await vi.advanceTimersByTimeAsync(0);
  answer.resolve({});
  await vi.advanceTimersByTimeAsync(0);

  poller.stop();

  expect(calls.asked).toHaveLength(1);
  expect(calls.cancelled).toEqual([]);
});
