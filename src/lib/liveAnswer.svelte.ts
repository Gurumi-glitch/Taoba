import { untrack } from "svelte";
import { createSubscriber } from "svelte/reactivity";
import type { CommandError, Priority } from "./bindings/ipc";
import { answeredAtMs } from "./api";
import { freshnessOf } from "./EtaCell.svelte";
import { pollCommand, type Poller } from "./poll";
import { MS_PER_SECOND } from "./units";

const tickEverySecond = createSubscriber((update) => {
  const tick = setInterval(update, MS_PER_SECOND);
  return () => clearInterval(tick);
});

export function now(): number {
  tickEverySecond();
  return Date.now();
}

export function secondsSince({ at, now }: { at: number; now: number }) {
  return Math.floor(Math.max(0, now - at) / MS_PER_SECOND);
}

type Answered = Parameters<typeof answeredAtMs>[0];

export type Kept<T> = { answer: T | null; answeredAtMs: number };

export class LiveAnswer<T extends Answered> {
  #answer = $state<T | null>(null);
  #error = $state<CommandError | null>(null);
  #answeredAtMs = $state(0);
  #inFlight = $state(0);
  #poller: Poller | undefined;

  elapsedS = $derived(secondsSince({ at: this.#answeredAtMs, now: now() }));
  freshness = $derived(freshnessOf(this.elapsedS * MS_PER_SECOND));

  constructor(kept?: Kept<T>) {
    if (!kept) return;
    this.#answer = kept.answer;
    this.#answeredAtMs = kept.answeredAtMs;
  }

  get answer(): T | null {
    return this.#answer;
  }
  get error(): CommandError | null {
    return this.#error;
  }
  get answeredAtMs(): number {
    return this.#answeredAtMs;
  }
  get loading(): boolean {
    return this.#inFlight > 0;
  }

  start(
    command: (priority: Priority) => Promise<T>,
    intervalMs: number,
  ): () => void {
    const counted = async (priority: Priority): Promise<T> => {
      this.#inFlight += 1;
      try {
        return await command(priority);
      } finally {
        this.#inFlight -= 1;
      }
    };
    const poller = untrack(() =>
      pollCommand(counted, intervalMs, {
        answer: (answer) => {
          this.#answer = answer;
          this.#answeredAtMs = answeredAtMs(answer);
          this.#error = null;
        },
        error: (err) => (this.#error = err),
      }),
    );
    this.#poller = poller;
    return poller.stop;
  }

  retry(): void {
    this.#poller?.now();
  }
}
