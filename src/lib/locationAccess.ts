import {
  checkPermissions,
  type PermissionStatus,
} from "@tauri-apps/plugin-geolocation";
import { isLocationEnabled, openSettings } from "./api";
import { askForLocation } from "./location";

export type Need = "device-off" | "ask" | "coarse" | "blocked";
export type Access = Need | "ready" | "declined";

function allows(status: PermissionStatus): boolean {
  return status.location === "granted" || status.coarseLocation === "granted";
}

export async function needNow(): Promise<Access> {
  if (!(await isLocationEnabled())) return "device-off";
  const status = await checkPermissions();
  if (status.location === "granted") return "ready";
  if (status.coarseLocation === "granted") return "coarse";
  if (status.location !== "denied") return "ask";
  const fresh = await askForLocation();
  if (allows(fresh)) return "ready";
  return fresh.location === "denied" ? "blocked" : "declined";
}

export async function grant(need: Need): Promise<boolean> {
  switch (need) {
    case "device-off":
      return grantAfterLocationSettings();
    case "ask":
    case "coarse":
      return allows(await askForLocation());
    case "blocked":
      await openSettings("app");
      return false;
  }
}

async function grantAfterLocationSettings(): Promise<boolean> {
  await openSettings("location");
  if (!(await isLocationEnabled())) return false;
  return allows(await checkPermissions()) || allows(await askForLocation());
}
