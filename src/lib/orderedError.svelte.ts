import type { RouteGroup } from "./bindings/ipc";

type Answered = { request: number; routeStar: RouteGroup | null };

export class OrderedError {
  #message = $state<string | null>(null);
  #failed: Answered = { request: 0, routeStar: null };

  get message(): string | null {
    return this.#message;
  }

  failed({ message, ...answered }: Answered & { message: string }): void {
    if (answered.request < this.#failed.request) return;
    this.#failed = answered;
    this.#message = message;
  }

  succeeded({ request, routeStar }: Answered): void {
    if (request < this.#failed.request) return;
    if (routeStar !== null && routeStar !== this.#failed.routeStar) return;
    this.clear();
  }

  clear(): void {
    this.#failed = { request: 0, routeStar: null };
    this.#message = null;
  }
}
