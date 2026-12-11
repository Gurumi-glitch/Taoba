import { flushSync } from "svelte";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { CommandError, Priority } from "./bindings/ipc";
import { LiveAnswer } from "./liveAnswer.svelte";

type Answer = { ageS: number };

const OFFLINE: CommandError = { kind: "offline", message: "沒有網路連線" };
const REFRESH_MS = 20_000;

let asked: Priority[] = [];
let roots: (() => void)[] = [];

beforeEach(() => {
  vi.useFakeTimers();
  asked = [];
});
afterEach(() => {
  roots.forEach((stop) => stop());
  roots = [];
  vi.useRealTimers();
});

function inRoot(body: () => void): () => void {
  const stop = $effect.root(body);
  roots.push(stop);
  flushSync();
  return stop;
}

function answering(
  reply: () => Promise<Answer>,
): (priority: Priority) => Promise<Answer> {
  return (priority) => {
    asked.push(priority);
    return reply();
  };
}

function started(command: (priority: Priority) => Promise<Answer>): {
  live: LiveAnswer<Answer>;
  stop: () => void;
} {
  const live = new LiveAnswer<Answer>();
  const stop = inRoot(() => {
    $effect(() => live.start(command, REFRESH_MS));
  });
  return { live, stop };
}

function watched(live: LiveAnswer<Answer>): () => string {
  let seen = "";
  inRoot(() => {
    $effect(() => {
      seen = `${live.elapsedS} ${live.freshness}`;
    });
  });
  return () => seen;
}

test("the first request is a tap, later ones polls", async () => {
  started(answering(async () => ({ ageS: 0 })));

  await vi.advanceTimersByTimeAsync(2 * REFRESH_MS);

  expect(asked).toEqual(["tap", "poll", "poll"]);
});

test("an answer that arrives after stop is dropped", async () => {
  let reply: (answer: Answer) => void = () => {};
  const { live, stop } = started(
    answering(() => new Promise<Answer>((resolve) => (reply = resolve))),
  );

  stop();
  reply({ ageS: 0 });
  await vi.advanceTimersByTimeAsync(0);

  expect(live.answer).toBeNull();
});

test("elapsed time and freshness advance with the shared clock", async () => {
  const { live } = started(answering(async () => ({ ageS: 50 })));
  await vi.advanceTimersByTimeAsync(0);
  const seen = watched(live);
  expect(seen()).toBe("50 fresh");

  await vi.advanceTimersByTimeAsync(11_000);

  expect(seen()).toBe("61 aging");
});

test("two live answers share one clock", () => {
  const timers = vi.spyOn(globalThis, "setInterval");

  watched(new LiveAnswer<Answer>());
  watched(new LiveAnswer<Answer>());

  expect(timers).toHaveBeenCalledTimes(1);
});

test("retry asks again at once", async () => {
  const { live } = started(answering(() => Promise.reject(OFFLINE)));
  await vi.advanceTimersByTimeAsync(0);
  expect(live.error).toEqual(OFFLINE);

  live.retry();

  expect(asked).toEqual(["tap", "tap"]);
});

test("starts from a kept answer and its answer time", () => {
  const keptAt = Date.now() - 90_000;
  const live = new LiveAnswer<Answer>({
    answer: { ageS: 0 },
    answeredAtMs: keptAt,
  });
  const seen = watched(live);

  expect(live.answeredAtMs).toBe(keptAt);
  expect(seen()).toBe("90 aging");
});
