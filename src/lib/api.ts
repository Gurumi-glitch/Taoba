import { invoke, type InvokeArgs } from "@tauri-apps/api/core";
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
  RequestId,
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

let lastRequest: RequestId = 0;

async function invokeUntilLeft<T>(
  command: string,
  args: InvokeArgs,
  left: AbortSignal,
): Promise<T> {
  lastRequest += 1;
  const id = lastRequest;
  const cancel = () => void invoke("cancel", { id });
  left.addEventListener("abort", cancel, { once: true });
  try {
    return await invoke<T>(command, { ...args, id });
  } finally {
    left.removeEventListener("abort", cancel);
  }
}

export function station(
  stopId: StopId,
  priority: Priority,
  left: AbortSignal,
): Promise<Station> {
  return invokeUntilLeft("station", { stopId, priority }, left);
}

export function nearby(
  at: Point,
  priority: Priority,
  left: AbortSignal,
): Promise<Nearby> {
  return invokeUntilLeft("nearby", { at, priority }, left);
}

export function route(
  group: RouteGroup,
  priority: Priority,
  left: AbortSignal,
): Promise<Route> {
  return invokeUntilLeft("route", { group, priority }, left);
}

export function checkRoute(
  group: RouteGroup,
  left: AbortSignal,
): Promise<Route> {
  return invokeUntilLeft("check_route", { group }, left);
}

export function evidence(
  target: {
    group: RouteGroup;
    direction: DirectionKey;
    stopId: StopId;
    priority: Priority;
  },
  left: AbortSignal,
): Promise<Evidence> {
  return invokeUntilLeft("evidence", target, left);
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

export function favoriteTimes(
  priority: Priority,
  left: AbortSignal,
): Promise<FavoriteTimes> {
  return invokeUntilLeft("favorite_times", { priority }, left);
}

export function answeredAtMs(answer: { ageS: number }): number {
  return Date.now() - answer.ageS * MS_PER_SECOND;
}

const APP_FAILURE_MESSAGE = "這個 app 出錯了，無法更新";

export function isLocationEnabled(): Promise<boolean> {
  return invoke<boolean>("plugin:location-settings|is_location_enabled");
}

export function openSettings(page: "location" | "app"): Promise<void> {
  return invoke("plugin:location-settings|open_settings", { page });
}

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
    cancelled: true,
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
  priority: Priority;
}): Promise<Timetable> {
  return invoke<Timetable>("timetable", asked);
}
