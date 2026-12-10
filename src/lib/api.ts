// The one module that calls Tauri commands. Types come from ts-rs.
import { invoke } from "@tauri-apps/api/core";
import type { AppInfo, Station, StopId } from "./bindings/ipc";

export function appInfo(): Promise<AppInfo> {
  return invoke<AppInfo>("app_info");
}

/** Rejects with the message the UI shows when the site fails. */
export function station(stopId: StopId): Promise<Station> {
  return invoke<Station>("station", { stopId });
}
