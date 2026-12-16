import { SvelteMap } from "svelte/reactivity";
import {
  addFavorite,
  addRouteFavorite,
  commandErrorOf,
  favorites,
  removeFavorite,
  removeRouteFavorite,
} from "./api";
import type {
  DirectionKey,
  FavoriteDirection,
  Favorites,
  RouteFavorite,
  RouteGroup,
  StationFavorite,
} from "./bindings/ipc";
import { isSavedFor } from "./direction";
import { rowKey } from "./routeMap";
import type { StarTarget } from "./Star.svelte";

export type LostFavorite = Pick<StationFavorite, "station" | "routeGroup">;
export type NoticePlace = "favorites" | "routeView";
export type Notice =
  | { kind: "close"; text: string; failures: readonly Failure[] }
  | { kind: "retry"; text: string; reading: boolean };
export type ClosableNotice = Extract<Notice, { kind: "close" }>;

type FavoriteLists = Omit<Favorites, "revision">;
type ShownList = { kind: "noList" } | { kind: "list"; favorites: Favorites };
type SavedStar = { favorite: StationFavorite; direction: FavoriteDirection };
type Outcome =
  | { kind: "listShown" }
  | { kind: "star"; target: StarTarget; saved: boolean }
  | { kind: "route"; group: RouteGroup; saved: boolean }
  | { kind: "lostGone"; lost: LostFavorite };
type Failure = { message: string; outcome: Outcome };
type RouteStarChange = {
  group: RouteGroup;
  starred: boolean;
  send: () => Promise<Favorites>;
};

const NO_FAVORITES: FavoriteLists = { stations: [], routes: [] };

export class SavedFavorites {
  #shown = $state.raw<ShownList>({ kind: "noList" });
  #reading = $state(false);
  #failures = new SvelteMap<string, Failure>();
  #starsInFlight = new SvelteMap<string, boolean>();
  #routeStarsInFlight = new SvelteMap<RouteGroup, boolean>();
  #shownRoute: () => RouteGroup | null;

  constructor(shownRoute: () => RouteGroup | null) {
    this.#shownRoute = shownRoute;
  }

  get list(): FavoriteLists {
    return this.#shown.kind === "list" ? this.#shown.favorites : NO_FAVORITES;
  }

  noticeAt(place: NoticePlace): Notice | null {
    const failures =
      place === "routeView"
        ? this.#failuresOnRouteView()
        : this.#failuresOnFavorites();
    const changes = failures.filter((f) => f.outcome.kind !== "listShown");
    const newest = changes.at(-1);
    if (newest) {
      const text = newest.message;
      const closed = changes.filter((f) => f.message === text);
      return { kind: "close", text, failures: closed };
    }
    const load = failures.find((f) => f.outcome.kind === "listShown");
    return load
      ? { kind: "retry", text: load.message, reading: this.#reading }
      : null;
  }

  load(onsettled: () => void): () => void {
    let cancelled = false;
    this.#reading = true;
    void favorites()
      .then(
        (list) => {
          if (cancelled) return;
          this.#show(list);
          onsettled();
        },
        (err: unknown) => {
          if (cancelled) return;
          this.#fail({ kind: "listShown" }, err);
          onsettled();
        },
      )
      .finally(() => {
        this.#reading = false;
      });
    return () => {
      cancelled = true;
    };
  }

  retryLoad = (): void => {
    if (!this.#reading) this.load(() => {});
  };

  isStarred = (target: StarTarget): boolean => {
    const inFlight = this.#starsInFlight.get(starKey(target));
    return inFlight ?? this.#savedAt(target) !== undefined;
  };

  isRouteStarred = (group: RouteGroup): boolean => {
    return this.#routeStarsInFlight.get(group) ?? this.#isRouteSaved(group);
  };

  toggleStar = (target: StarTarget): void => {
    const key = starKey(target);
    if (this.#starsInFlight.has(key)) return;
    const found = this.#savedAt(target);
    this.#starsInFlight.set(key, found === undefined);
    const outcome: Outcome = { kind: "star", target, saved: !found };
    void this.#change(starChange(target, found), outcome).finally(() => {
      this.#starsInFlight.delete(key);
    });
  };

  toggleRouteStar = (favorite: RouteFavorite): void => {
    const group = favorite.routeGroup;
    if (this.#isRouteSaved(group)) {
      this.unstarRoute(group);
      return;
    }
    const send = () => addRouteFavorite(favorite);
    this.#changeRouteStar({ group, starred: true, send });
  };

  unstarRoute = (group: RouteGroup): void => {
    const send = () => removeRouteFavorite(group);
    this.#changeRouteStar({ group, starred: false, send });
  };

  removeLost = (lost: LostFavorite): void => {
    const found = this.#savedFavorite(lost);
    if (!found) return;
    const directions = found.directions.map(directionKeyOf);
    const { station, routeGroup: group } = found;
    const change = removeFavorite({ station, group, directions });
    void this.#change(change, { kind: "lostGone", lost });
  };

  closeNotice = (notice: ClosableNotice): void => {
    for (const [key, failure] of [...this.#failures]) {
      if (notice.failures.includes(failure)) this.#failures.delete(key);
    }
  };

  #show(list: Favorites): void {
    const shown = this.#shown;
    if (shown.kind === "list" && list.revision < shown.favorites.revision) {
      return;
    }
    this.#shown = { kind: "list", favorites: list };
    for (const [key, { outcome }] of [...this.#failures]) {
      if (this.#isReached(outcome)) this.#failures.delete(key);
    }
  }

  #changeRouteStar({ group, starred, send }: RouteStarChange): void {
    if (this.#routeStarsInFlight.has(group)) return;
    this.#routeStarsInFlight.set(group, starred);
    const outcome: Outcome = { kind: "route", group, saved: starred };
    void this.#change(send(), outcome).finally(() => {
      this.#routeStarsInFlight.delete(group);
    });
  }

  #failuresOnRouteView(): Failure[] {
    const shown = this.#shownRoute();
    return [...this.#failures.values()].filter((f) => isOfRoute(f, shown));
  }

  #failuresOnFavorites(): Failure[] {
    const shown = this.#shownRoute();
    return [...this.#failures.values()].filter((f) => !isOfRoute(f, shown));
  }

  async #change(change: Promise<Favorites>, outcome: Outcome): Promise<void> {
    try {
      this.#show(await change);
    } catch (err) {
      this.#fail(outcome, err);
    }
  }

  #fail(outcome: Outcome, err: unknown): void {
    if (this.#isReached(outcome)) return;
    const key = keyOf(outcome);
    this.#failures.delete(key);
    this.#failures.set(key, { message: commandErrorOf(err).message, outcome });
  }

  #isReached(outcome: Outcome): boolean {
    switch (outcome.kind) {
      case "listShown":
        return this.#shown.kind === "list";
      case "star":
        return (this.#savedAt(outcome.target) !== undefined) === outcome.saved;
      case "route":
        return this.#isRouteSaved(outcome.group) === outcome.saved;
      case "lostGone":
        return this.#savedFavorite(outcome.lost) === undefined;
    }
  }

  #savedFavorite(lost: LostFavorite): StationFavorite | undefined {
    return this.list.stations.find(
      (f) => f.station === lost.station && f.routeGroup === lost.routeGroup,
    );
  }

  #savedAt(target: StarTarget): SavedStar | undefined {
    for (const favorite of this.list.stations) {
      if (favorite.routeGroup !== target.routeGroup) continue;
      const direction = favorite.directions.find(
        (d) => isSavedFor(d, target) && d.stopId === target.stopId,
      );
      if (direction) return { favorite, direction };
    }
    return undefined;
  }

  #isRouteSaved(group: RouteGroup): boolean {
    return this.list.routes.some((r) => r.routeGroup === group);
  }
}

function keyOf(outcome: Outcome): string {
  switch (outcome.kind) {
    case "listShown":
      return "firstLoad";
    case "star":
      return `star ${starKey(outcome.target)}`;
    case "route":
      return `route ${outcome.group}`;
    case "lostGone":
      return `lost ${outcome.lost.station} ${outcome.lost.routeGroup}`;
  }
}

function isOfRoute({ outcome }: Failure, group: RouteGroup | null): boolean {
  return outcome.kind === "route" && outcome.group === group;
}

function starKey(target: StarTarget): string {
  return `${target.routeGroup} ${rowKey(target)}`;
}

function starChange(
  target: StarTarget,
  found: SavedStar | undefined,
): Promise<Favorites> {
  if (!found) {
    const { stopId, routeGroup: group } = target;
    return addFavorite({ stopId, group, direction: directionKeyOf(target) });
  }
  return removeFavorite({
    station: found.favorite.station,
    group: found.favorite.routeGroup,
    directions: [directionKeyOf(found.direction)],
  });
}

function directionKeyOf({ routeId, leg }: DirectionKey): DirectionKey {
  return { routeId, leg };
}
