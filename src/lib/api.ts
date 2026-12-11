// The one module that calls Tauri commands; each rejects with a CommandError.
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

export function station(stopId: StopId): Promise<Station> {
  return invoke<Station>("station", { stopId });
}

export function nearby(at: Point): Promise<Nearby> {
  return invoke<Nearby>("nearby", { at });
}

export function route(group: RouteGroup): Promise<Route> {
  return invoke<Route>("route", { group });
}

/** {@link route}, but waits first when requests run short. */
export function checkRoute(group: RouteGroup): Promise<Route> {
  return invoke<Route>("check_route", { group });
}

export function evidence(target: {
  group: RouteGroup;
  routeId: RouteId;
  stopId: StopId;
}): Promise<Evidence> {
  return invoke<Evidence>("evidence", target);
}

export function routeLine(group: RouteGroup): Promise<RouteLine[]> {
  return invoke<RouteLine[]>("route_line", { group });
}

export function stations(): Promise<ListedStation[]> {
  return invoke<ListedStation[]>("stations");
}

export function routes(): Promise<ListedRoute[]> {
  return invoke<ListedRoute[]>("routes");
}

export function favorites(): Promise<Favorite[]> {
  return invoke<Favorite[]>("favorites");
}

/** Resolves to every Favorite, the new one included. */
export function addFavorite(target: {
  stopId: StopId;
  group: RouteGroup;
}): Promise<Favorite[]> {
  return invoke<Favorite[]>("add_favorite", target);
}

export function removeFavorite(
  favorite: Pick<Favorite, "station" | "routeGroup">,
): Promise<Favorite[]> {
  return invoke<Favorite[]>("remove_favorite", {
    station: favorite.station,
    group: favorite.routeGroup,
  });
}

export function favoriteTimes(): Promise<FavoriteTimes> {
  return invoke<FavoriteTimes>("favorite_times");
}

/** When the site gave `answer`, in ms since the epoch. */
export function answeredAt(answer: { ageS: number }): number {
  return Date.now() - answer.ageS * 1000;
}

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
