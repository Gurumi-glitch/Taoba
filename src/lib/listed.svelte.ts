import { commandErrorOf } from "./api";

export class Listed<T> {
  list = $state.raw<T[] | null>(null);
  error = $state<string | null>(null);

  load(command: () => Promise<T[]>): void {
    this.error = null;
    command().then(
      (list) => (this.list = list),
      (err: unknown) => (this.error = commandErrorOf(err).message),
    );
  }
}
