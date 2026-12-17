import { invoke } from "@tauri-apps/api/core";
import type {
  AppInfo,
  CommandError,
  DirectionKey,
  Evidence,
  FailureKind,
  FavoriteTimes,
  Favorites,
  ListedRoute,
  ListedStation,
  Nearby,
  Point,
  Priority,
  ReportKind,
  Route,
  RouteFavorite,
  RouteGroup,
  RouteLine,
  Station,
  StopId,
  Timetable,
} from "./bindings/ipc";
import { MS_PER_SECOND } from "./units";

export function appInfo(): Promise<AppInfo> {
  return invoke<AppInfo>("app_info");
}

export function sendReport(report: {
  kind: ReportKind;
  text: string;
  model: string;
  screen: string;
}): Promise<void> {
  return invoke("send_report", report);
}

export function station(stopId: StopId, priority: Priority): Promise<Station> {
  return invoke<Station>("station", { stopId, priority });
}

export function nearby(at: Point, priority: Priority): Promise<Nearby> {
  return invoke<Nearby>("nearby", { at, priority });
}

export function route(group: RouteGroup, priority: Priority): Promise<Route> {
  return invoke<Route>("route", { group, priority });
}

export function checkRoute(group: RouteGroup): Promise<Route> {
  return invoke<Route>("check_route", { group });
}

export function evidence(target: {
  group: RouteGroup;
  direction: DirectionKey;
  stopId: StopId;
  priority: Priority;
}): Promise<Evidence> {
  return invoke<Evidence>("evidence", target);
}

export function routeLine(group: RouteGroup): Promise<RouteLine[]> {
  return invoke<RouteLine[]>("route_line", { group });
}

let stationsInFlight: Promise<ListedStation[]> | null = null;

function clearStationsInFlight(): void {
  stationsInFlight = null;
}

export function stations(): Promise<ListedStation[]> {
  if (stationsInFlight) return stationsInFlight;
  stationsInFlight = invoke<ListedStation[]>("stations");
  stationsInFlight.then(clearStationsInFlight, clearStationsInFlight);
  return stationsInFlight;
}

export function routes(priority: Priority): Promise<ListedRoute[]> {
  return invoke<ListedRoute[]>("routes", { priority });
}

export function unlistedRoutes(groups: RouteGroup[]): Promise<RouteGroup[]> {
  return invoke<RouteGroup[]>("unlisted_routes", { groups });
}

export function favorites(): Promise<Favorites> {
  return invoke<Favorites>("favorites");
}

export function addFavorite(target: {
  stopId: StopId;
  group: RouteGroup;
  direction: DirectionKey;
}): Promise<Favorites> {
  return invoke<Favorites>("add_favorite", target);
}

export function removeFavorite(target: {
  station: StopId;
  group: RouteGroup;
  directions: DirectionKey[];
}): Promise<Favorites> {
  return invoke<Favorites>("remove_favorite", target);
}

export function addRouteFavorite(favorite: RouteFavorite): Promise<Favorites> {
  return invoke<Favorites>("add_route_favorite", { favorite });
}

export function removeRouteFavorite(group: RouteGroup): Promise<Favorites> {
  return invoke<Favorites>("remove_route_favorite", { group });
}

export function favoriteTimes(priority: Priority): Promise<FavoriteTimes> {
  return invoke<FavoriteTimes>("favorite_times", { priority });
}

export function answeredAtMs(answer: { ageS: number }): number {
  return Date.now() - answer.ageS * MS_PER_SECOND;
}

const APP_FAILURE_MESSAGE = "這個 app 出錯了，無法更新";

export function logWarning(message: string): Promise<void> {
  return invoke("log_warning", { message });
}

export function commandErrorOf(err: unknown): CommandError {
  if (isCommandError(err)) return err;
  return { kind: "unavailable", message: APP_FAILURE_MESSAGE };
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
    invalid: true,
  };
  return (
    typeof err.kind === "string" &&
    Object.hasOwn(kinds, err.kind) &&
    typeof err.message === "string"
  );
}

export function timetable(asked: {
  group: RouteGroup;
  date: string;
}): Promise<Timetable> {
  return invoke<Timetable>("timetable", asked);
}
