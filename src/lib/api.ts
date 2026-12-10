// The one module that calls Tauri commands. Types come from ts-rs.
import { invoke } from "@tauri-apps/api/core";
import type { AppInfo } from "./bindings/ipc";

export function appInfo(): Promise<AppInfo> {
  return invoke<AppInfo>("app_info");
}
