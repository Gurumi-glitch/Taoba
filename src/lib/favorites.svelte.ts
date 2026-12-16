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
export type MessagePlace = "favorites" | "routeView";

type FavoriteLists = Omit<Favorites, "revision">;
type ShownList = { kind: "noList" } | { kind: "list"; favorites: Favorites };
type SavedStar = { favorite: StationFavorite; direction: FavoriteDirection };
type Target = `star ${string}` | `route ${RouteGroup}` | `lost ${string}`;
type FailureKey = Target | typeof FIRST_LOAD;
type RouteStarChange = {
  group: RouteGroup;
  starred: boolean;
  send: () => Promise<Favorites>;
};

const NO_FAVORITES: FavoriteLists = { stations: [], routes: [] };
const FIRST_LOAD = "firstLoad";

export class SavedFavorites {
  #shown = $state.raw<ShownList>({ kind: "noList" });
  #requests = 0;
  #newestSettledRequest = new SvelteMap<Target, number>();
  #failures = new SvelteMap<FailureKey, string>();
  #starsInFlight = new SvelteMap<string, boolean>();
  #routeStarsInFlight = new SvelteMap<RouteGroup, boolean>();
  #shownRoute: () => RouteGroup | null;

  constructor(shownRoute: () => RouteGroup | null) {
    this.#shownRoute = shownRoute;
  }

  get list(): FavoriteLists {
    return this.#shown.kind === "list" ? this.#shown.favorites : NO_FAVORITES;
  }

  get favoritesMessage(): string | null {
    const key = this.#favoritesKey();
    return key === null ? null : (this.#failures.get(key) ?? null);
  }

  get routeViewMessage(): string | null {
    const key = this.#routeViewKey();
    return key === null ? null : (this.#failures.get(key) ?? null);
  }

  load(onsettled: () => void): () => void {
    let cancelled = false;
    void favorites().then(
      (list) => {
        if (cancelled) return;
        this.#show(list);
        onsettled();
      },
      (err: unknown) => {
        if (cancelled) return;
        if (this.#shown.kind === "noList") {
          this.#setNewestFailure(FIRST_LOAD, commandErrorOf(err).message);
        }
        onsettled();
      },
    );
    return () => {
      cancelled = true;
    };
  }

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
    const change = starChange(target, found);
    void this.#change(change, targetOfStar(target)).finally(() => {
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
    const found = this.list.stations.find(
      (f) => f.station === lost.station && f.routeGroup === lost.routeGroup,
    );
    if (!found) return;
    const directions = found.directions.map(directionKeyOf);
    const { station, routeGroup: group } = found;
    const change = removeFavorite({ station, group, directions });
    void this.#change(change, targetOfLost(found));
  };

  closeMessage = (place: MessagePlace): void => {
    const key =
      place === "routeView" ? this.#routeViewKey() : this.#favoritesKey();
    if (key !== null) this.#failures.delete(key);
  };

  #show(list: Favorites): void {
    const shown = this.#shown;
    if (shown.kind === "list" && list.revision < shown.favorites.revision) {
      return;
    }
    this.#shown = { kind: "list", favorites: list };
    this.#failures.delete(FIRST_LOAD);
  }

  #changeRouteStar({ group, starred, send }: RouteStarChange): void {
    if (this.#routeStarsInFlight.has(group)) return;
    this.#routeStarsInFlight.set(group, starred);
    void this.#change(send(), targetOfRoute(group)).finally(() => {
      this.#routeStarsInFlight.delete(group);
    });
  }

  #routeViewKey(): Target | null {
    const group = this.#shownRoute();
    return group === null ? null : targetOfRoute(group);
  }

  #favoritesKey(): FailureKey | null {
    const routeViewKey = this.#routeViewKey();
    const keys = [...this.#failures.keys()];
    return keys.filter((key) => key !== routeViewKey).at(-1) ?? null;
  }

  async #change(change: Promise<Favorites>, target: Target): Promise<void> {
    const request = ++this.#requests;
    let failure: string | null = null;
    try {
      this.#show(await change);
    } catch (err) {
      failure = commandErrorOf(err).message;
    }
    if (request < (this.#newestSettledRequest.get(target) ?? 0)) return;
    this.#newestSettledRequest.set(target, request);
    if (failure === null) this.#failures.delete(target);
    else this.#setNewestFailure(target, failure);
  }

  #setNewestFailure(key: FailureKey, message: string): void {
    this.#failures.delete(key);
    this.#failures.set(key, message);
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

function targetOfStar(target: StarTarget): Target {
  return `star ${starKey(target)}`;
}

function targetOfRoute(group: RouteGroup): Target {
  return `route ${group}`;
}

function targetOfLost({ station, routeGroup }: LostFavorite): Target {
  return `lost ${station} ${routeGroup}`;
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
