import { commandErrorOf } from "./api";

export class Listed<T> {
  list = $state.raw<T[] | null>(null);
  error = $state<string | null>(null);
  #generation = 0;

  load(command: () => Promise<T[]>): void {
    const generation = ++this.#generation;
    const latest = () => generation === this.#generation;
    this.error = null;
    command().then(
      (list) => {
        if (latest()) this.list = list;
      },
      (err: unknown) => {
        if (latest()) this.error = commandErrorOf(err).message;
      },
    );
  }
}
