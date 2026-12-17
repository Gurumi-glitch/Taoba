import { logWarning } from "./api";
import { deferred, type Deferred } from "./deferred";
import { grant, needNow, type Need } from "./locationAccess";

export type Asking = { need: Need; button: HTMLElement };

export class LocationRequest {
  asking: Asking | null = $state(null);
  #answer: Deferred<boolean> | null = null;
  #coarseAsked = false;
  #tapping = false;

  async mayLocate(button: HTMLElement): Promise<boolean> {
    if (this.#tapping) return false;
    this.#tapping = true;
    try {
      return await this.#tap(button);
    } catch (err) {
      void logWarning(String(err));
      return false;
    } finally {
      this.#tapping = false;
    }
  }

  answer(go: boolean): void {
    this.asking = null;
    this.#answer?.resolve(go);
    this.#answer = null;
  }

  async #tap(button: HTMLElement): Promise<boolean> {
    const need = await needNow();
    if (need === "ready") return true;
    if (need === "declined") return false;
    if (need === "coarse" && this.#coarseAsked) return true;
    if (need === "coarse") this.#coarseAsked = true;
    return (await this.#ask({ need, button })) && grant(need);
  }

  #ask(asking: Asking): Promise<boolean> {
    this.asking = asking;
    this.#answer = deferred<boolean>();
    return this.#answer.promise;
  }
}
