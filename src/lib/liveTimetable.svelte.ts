import { untrack } from "svelte";
import { timetable } from "./api";
import type {
  CommandError,
  Priority,
  RouteGroup,
  RouteId,
  Timetable,
  TimetableDay,
} from "./bindings/ipc";
import { pollCommand, type Poller } from "./poll";
import { ROUTE_REFRESH_MS } from "./RouteView.svelte";
import { daysBetween, msToTaipeiMidnight, taipeiDate } from "./timetable";

type Kept = { group: RouteGroup; date: string; timetable: Timetable };

export class LiveTimetable {
  #kept = $state.raw<Kept | null>(null);
  #error = $state.raw<CommandError | null>(null);
  #inFlight = $state(0);
  #poller: Poller | undefined;

  get error(): CommandError | null {
    return this.#error;
  }
  get loading(): boolean {
    return this.#inFlight > 0;
  }

  start(group: RouteGroup): () => void {
    const ofToday = async (priority: Priority): Promise<Kept> => {
      const date = taipeiDate(Date.now());
      const kept = this.#kept;
      if (kept?.group === group && kept.date === date) return kept;
      this.#inFlight += 1;
      try {
        const asked = await timetable({ group, date, priority });
        return { group, date, timetable: asked };
      } finally {
        this.#inFlight -= 1;
      }
    };
    const poller = untrack(() =>
      pollCommand(ofToday, ROUTE_REFRESH_MS, {
        answer: (found) => {
          this.#error = null;
          this.#kept = found;
        },
        error: (err) => (this.#error = err),
      }),
    );
    this.#poller = poller;
    let midnight: ReturnType<typeof setTimeout> | undefined;
    const askAtMidnight = (): void => {
      midnight = setTimeout(() => {
        poller.pollNow();
        askAtMidnight();
      }, msToTaipeiMidnight(Date.now()));
    };
    askAtMidnight();
    return () => {
      clearTimeout(midnight);
      poller.stop();
    };
  }

  retry(): void {
    if (this.loading) return;
    this.#poller?.now();
  }

  daysFrom({
    routeId,
    today,
  }: {
    routeId: RouteId | undefined;
    today: string;
  }): TimetableDay[] | null {
    const kept = this.#kept;
    if (!kept) return null;
    const found = kept.timetable.directions.find((d) => d.routeId === routeId);
    const gone = Math.max(0, daysBetween({ from: kept.date, to: today }));
    const left = found?.days.slice(gone) ?? [];
    const outlived = gone > 0 && left.length === 0;
    return outlived ? null : left;
  }
}
