import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { FailureKind } from "./bindings/ipc";
import { poll } from "./poll";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

function refreshAnswering(...results: (FailureKind | null)[]) {
  return vi.fn(async () => results.shift() ?? null);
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

  expect(refresh.mock.calls).toEqual([["tap"], ["poll"], ["poll"], ["tap"]]);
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

test("stop() ends every refresh, a pending one included", async () => {
  const refresh = refreshAnswering();
  const poller = poll(refresh, 20_000);
  poller.stop();

  expect(await callsAfter(refresh, 3600)).toBe(0);
});
