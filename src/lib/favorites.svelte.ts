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

type FavoriteLists = Omit<Favorites, "revision">;
type ShownList = { kind: "noList" } | { kind: "list"; favorites: Favorites };
type SavedStar = { favorite: StationFavorite; direction: FavoriteDirection };
type ChangeRequest = { request: number; routeStar: RouteGroup | null };
type RouteStarChange = {
  group: RouteGroup;
  starred: boolean;
  send: () => Promise<Favorites>;
};

const NO_FAVORITES: FavoriteLists = { stations: [], routes: [] };

class OrderedError {
  #message = $state<string | null>(null);
  #failed: ChangeRequest = { request: 0, routeStar: null };

  get message(): string | null {
    return this.#message;
  }

  failed({ message, ...answered }: ChangeRequest & { message: string }): void {
    if (answered.request < this.#failed.request) return;
    this.#failed = answered;
    this.#message = message;
  }

  succeeded({ request, routeStar }: ChangeRequest): void {
    if (request < this.#failed.request) return;
    if (routeStar !== null && routeStar !== this.#failed.routeStar) return;
    this.clear();
  }

  clear(): void {
    this.#failed = { request: 0, routeStar: null };
    this.#message = null;
  }
}

export class SavedFavorites {
  #shown = $state.raw<ShownList>({ kind: "noList" });
  #loadFailure = $state<string | null>(null);
  #requests = 0;
  #favoritesError = new OrderedError();
  #routeStarError = new OrderedError();
  #favoritesMessage = $derived(
    this.#favoritesError.message ??
      (this.#shown.kind === "noList" ? this.#loadFailure : null),
  );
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
    return this.#favoritesMessage;
  }

  get routeViewMessage(): string | null {
    return this.#routeStarError.message;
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
        this.#loadFailure = commandErrorOf(err).message;
        this.#favoritesError.clear();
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
    void this.#change(starChange(target, found), null).finally(() => {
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
    void this.#change(removeFavorite({ station, group, directions }), null);
  };

  leaveRoute(): void {
    this.#routeStarError.clear();
  }

  #show(list: Favorites): void {
    const shown = this.#shown;
    if (shown.kind === "list" && list.revision < shown.favorites.revision) {
      return;
    }
    this.#shown = { kind: "list", favorites: list };
  }

  #changeRouteStar({ group, starred, send }: RouteStarChange): void {
    if (this.#routeStarsInFlight.has(group)) return;
    this.#routeStarsInFlight.set(group, starred);
    void this.#change(send(), group).finally(() => {
      this.#routeStarsInFlight.delete(group);
    });
  }

  #errorFor(routeStar: RouteGroup | null): OrderedError {
    const onRouteView = routeStar !== null && this.#shownRoute() === routeStar;
    return onRouteView ? this.#routeStarError : this.#favoritesError;
  }

  async #change(
    change: Promise<Favorites>,
    routeStar: RouteGroup | null,
  ): Promise<void> {
    const request = ++this.#requests;
    try {
      this.#show(await change);
    } catch (err) {
      const { message } = commandErrorOf(err);
      this.#errorFor(routeStar).failed({ request, routeStar, message });
      return;
    }
    this.#errorFor(routeStar).succeeded({ request, routeStar });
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
