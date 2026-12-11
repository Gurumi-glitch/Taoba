// The one module that calls Tauri commands. Types come from ts-rs.
import { invoke } from "@tauri-apps/api/core";
import type {
  AppInfo,
  CommandError,
  Evidence,
  FailureKind,
  Favorite,
  FavoriteTimes,
  ListedRoute,
  ListedStation,
  Nearby,
  Point,
  Route,
  RouteGroup,
  RouteId,
  RouteLine,
  Station,
  StopId,
} from "./bindings/ipc";

export function appInfo(): Promise<AppInfo> {
  return invoke<AppInfo>("app_info");
}

/** Rejects with a {@link CommandError} when the site fails. */
export function station(stopId: StopId): Promise<Station> {
  return invoke<Station>("station", { stopId });
}

/** Rejects with a {@link CommandError} when the site fails. */
export function nearby(at: Point): Promise<Nearby> {
  return invoke<Nearby>("nearby", { at });
}

/** Rejects with a {@link CommandError} when the site fails. */
export function route(group: RouteGroup): Promise<Route> {
  return invoke<Route>("route", { group });
}

/**
 * The Route `group` as {@link route} gives it, to cross-check rows of a screen
 * that does not show the route; it waits first when requests run short.
 * Rejects with a {@link CommandError} when the site fails.
 */
export function checkRoute(group: RouteGroup): Promise<Route> {
  return invoke<Route>("check_route", { group });
}

/**
 * Checks the ETA at `stopId` in Direction `routeId` of the Route `group`.
 * Rejects with a {@link CommandError} when the site fails.
 */
export function evidence(target: {
  group: RouteGroup;
  routeId: RouteId;
  stopId: StopId;
}): Promise<Evidence> {
  return invoke<Evidence>("evidence", target);
}

/** Rejects with a {@link CommandError} when the site fails. */
export function routeLine(group: RouteGroup): Promise<RouteLine[]> {
  return invoke<RouteLine[]>("route_line", { group });
}

/** Rejects with a {@link CommandError} when no copy is kept and the site fails. */
export function stations(): Promise<ListedStation[]> {
  return invoke<ListedStation[]>("stations");
}

/** Rejects with a {@link CommandError} when no copy is kept and the site fails. */
export function routes(): Promise<ListedRoute[]> {
  return invoke<ListedRoute[]>("routes");
}

/** Rejects with a {@link CommandError} when the file cannot be read. */
export function favorites(): Promise<Favorite[]> {
  return invoke<Favorite[]>("favorites");
}

/**
 * Saves the Route `group` at the Station holding `stopId` and resolves to
 * every Favorite. Rejects with a {@link CommandError}.
 */
export function addFavorite(target: {
  stopId: StopId;
  group: RouteGroup;
}): Promise<Favorite[]> {
  return invoke<Favorite[]>("add_favorite", target);
}

/**
 * Removes the Favorite of `group` at the Station `station` and resolves to
 * the rest. Rejects with a {@link CommandError}.
 */
export function removeFavorite(
  favorite: Pick<Favorite, "station" | "routeGroup">,
): Promise<Favorite[]> {
  return invoke<Favorite[]>("remove_favorite", {
    station: favorite.station,
    group: favorite.routeGroup,
  });
}

/** Rejects with a {@link CommandError} when the site or the file fails. */
export function favoriteTimes(): Promise<FavoriteTimes> {
  return invoke<FavoriteTimes>("favorite_times");
}

/** When the site gave `answer`, in ms since the epoch. */
export function answeredAt(answer: { ageS: number }): number {
  return Date.now() - answer.ageS * 1000;
}

/** Whether `err` is the error a command rejects with. */
export function isCommandError(err: unknown): err is CommandError {
  if (typeof err !== "object" || err === null) {
    return false;
  }
  if (!("kind" in err) || !("message" in err)) {
    return false;
  }
  const kinds: Record<FailureKind, true> = {
    offline: true,
    unavailable: true,
    formatChanged: true,
    unreadable: true,
    notSaved: true,
    notAtStation: true,
  };
  return (
    typeof err.kind === "string" &&
    Object.hasOwn(kinds, err.kind) &&
    typeof err.message === "string"
  );
}
