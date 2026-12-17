import {
  checkPermissions,
  requestPermissions,
  type PermissionStatus,
} from "@tauri-apps/plugin-geolocation";
import { isLocationEnabled, openSettings } from "./api";

export type Need = "device-off" | "ask" | "coarse" | "blocked";

function allows(status: PermissionStatus): boolean {
  return status.location === "granted" || status.coarseLocation === "granted";
}

export async function needNow(): Promise<Need | null> {
  if (!(await isLocationEnabled())) return "device-off";
  const status = await checkPermissions();
  if (status.location === "granted") return null;
  if (status.coarseLocation === "granted") return "coarse";
  return status.location === "denied" ? "blocked" : "ask";
}

export async function grant(need: Need): Promise<boolean> {
  switch (need) {
    case "device-off":
      return grantAfterLocationSettings();
    case "ask":
    case "coarse":
      return allows(await requestPermissions(["location"]));
    case "blocked":
      await openSettings("app");
      return false;
  }
}

async function grantAfterLocationSettings(): Promise<boolean> {
  await openSettings("location");
  if (!(await isLocationEnabled())) return false;
  const status = await checkPermissions();
  if (allows(status) || status.location === "denied") return allows(status);
  return allows(await requestPermissions(["location"]));
}
