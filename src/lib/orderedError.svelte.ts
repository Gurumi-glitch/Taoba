export class OrderedError {
  #message = $state<string | null>(null);
  #failedRequest = 0;

  get message(): string | null {
    return this.#message;
  }

  failed(request: number, message: string): void {
    if (request < this.#failedRequest) return;
    this.#failedRequest = request;
    this.#message = message;
  }

  succeeded(request: number): void {
    if (request < this.#failedRequest) return;
    this.clear();
  }

  clear(): void {
    this.#failedRequest = 0;
    this.#message = null;
  }
}
