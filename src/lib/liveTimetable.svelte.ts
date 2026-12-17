import { untrack } from "svelte";
import { timetable } from "./api";
import type {
  CommandError,
  RouteGroup,
  RouteId,
  Timetable,
  TimetableDay,
} from "./bindings/ipc";
import { pollCommand, type Poller } from "./poll";
import { ROUTE_REFRESH_MS } from "./RouteView.svelte";
import { daysBetween, taipeiDate } from "./timetable";

type Kept = { group: RouteGroup; date: string; timetable: Timetable };

export class LiveTimetable {
  #kept = $state.raw<Kept | null>(null);
  #error = $state.raw<CommandError | null>(null);
  #poller: Poller | undefined;

  get error(): CommandError | null {
    return this.#error;
  }

  start(group: RouteGroup): () => void {
    const ofToday = async (): Promise<Kept> => {
      const date = taipeiDate(Date.now());
      const kept = this.#kept;
      if (kept?.group === group && kept.date === date) return kept;
      return { group, date, timetable: await timetable({ group, date }) };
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
    return poller.stop;
  }

  retry(): void {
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
    const gone = daysBetween({ from: kept.date, to: today });
    return found?.days.slice(Math.max(0, gone)) ?? [];
  }
}
