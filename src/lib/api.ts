// The one module that calls Tauri commands. Types come from ts-rs.
import { invoke } from "@tauri-apps/api/core";
import type {
  AppInfo,
  CommandError,
  Evidence,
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

/** Whether `err` is the error a command rejects with. */
export function isCommandError(err: unknown): err is CommandError {
  if (typeof err !== "object" || err === null) {
    return false;
  }
  if (!("kind" in err) || !("message" in err)) {
    return false;
  }
  const kinds: unknown[] = ["offline", "unavailable", "formatChanged"];
  return kinds.includes(err.kind) && typeof err.message === "string";
}
