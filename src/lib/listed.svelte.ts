import type { Priority } from "./bindings/ipc";
import { fetchCommand, type Poller } from "./poll";

export class Listed<T> {
  list = $state.raw<T[] | null>(null);
  error = $state<string | null>(null);
  #asking: Poller | null = null;

  load(command: (priority: Priority) => Promise<T[]>): void {
    this.stop();
    this.error = null;
    this.#asking = fetchCommand(command, {
      answer: (list) => {
        this.list = list;
        this.error = null;
      },
      error: (err) => (this.error = err.message),
    });
  }

  stop(): void {
    this.#asking?.stop();
    this.#asking = null;
  }
}
