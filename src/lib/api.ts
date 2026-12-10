// The one module that calls Tauri commands. Types come from ts-rs.
import { invoke } from "@tauri-apps/api/core";
import type { AppInfo, Nearby, Point, Station, StopId } from "./bindings/ipc";

export function appInfo(): Promise<AppInfo> {
  return invoke<AppInfo>("app_info");
}

/** Rejects with the message the UI shows when the site fails. */
export function station(stopId: StopId): Promise<Station> {
  return invoke<Station>("station", { stopId });
}

/** Rejects with the message the UI shows when the site fails. */
export function nearby(at: Point): Promise<Nearby> {
  return invoke<Nearby>("nearby", { at });
}
