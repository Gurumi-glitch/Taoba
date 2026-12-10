// Where the rider is, from the Tauri geolocation plugin, and where the map
// opens when that is unknown. Desktop builds do not register the plugin, so
// every call there rejects and the rider stays unknown.
import {
  checkPermissions,
  getCurrentPosition,
  requestPermissions,
  type PermissionStatus,
} from "@tauri-apps/plugin-geolocation";
import type { Point } from "./bindings/ipc";

/** A fix less accurate than this, in metres, counts as no location. */
const COARSE_M = 500;
/** How long a fix may take, in ms. */
const FIX_TIMEOUT_MS = 10_000;
const CENTRE_KEY = "mapCentre";
/** 復興中正路口(桃園火車站), from samples/stopArrivals_spot_13209.json */
const TAOYUAN_STATION: Point = { lat: 24.990577, lon: 121.313636 };
const EARTH_RADIUS_M = 6_371_000;

export type Rider =
  /** The location plugin is missing, as on desktop. */
  | { kind: "none" }
  /** The rider has not allowed location, or it is switched off. */
  | { kind: "off" }
  /** The fix is too rough to list nearby Stations. */
  | { kind: "coarse" }
  | { kind: "found"; at: Point; accuracy: number };

/**
 * When to show the system prompt: `"ifNew"` only while the rider has never
 * answered it, `"now"` on the rider's own tap.
 */
export type Ask = "ifNew" | "now";

/** Finds the rider, asking for permission as `ask` says. */
export async function locate(ask: Ask): Promise<Rider> {
  let status: PermissionStatus;
  try {
    status = await checkPermissions();
  } catch {
    return { kind: "none" };
  }
  if (ask === "now" || status.location === "prompt") {
    status = await requestPermissions(["location"]);
  }
  if (status.location !== "granted" && status.coarseLocation !== "granted") {
    return { kind: "off" };
  }
  try {
    const { coords } = await getCurrentPosition({
      enableHighAccuracy: true,
      timeout: FIX_TIMEOUT_MS,
      maximumAge: 0,
    });
    if (coords.accuracy > COARSE_M) return { kind: "coarse" };
    const at = { lat: coords.latitude, lon: coords.longitude };
    return { kind: "found", at, accuracy: coords.accuracy };
  } catch {
    return { kind: "off" };
  }
}

/** The last map centre stored on the device, else 桃園火車站. */
export function fallbackCentre(): Point {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(CENTRE_KEY) ?? "");
    return isPoint(saved) ? saved : TAOYUAN_STATION;
  } catch {
    return TAOYUAN_STATION;
  }
}

export function rememberCentre(at: Point): void {
  localStorage.setItem(CENTRE_KEY, JSON.stringify(at));
}

/** The great-circle distance between `from` and `to`, in metres. */
export function metresBetween({ from, to }: { from: Point; to: Point }) {
  const rad = Math.PI / 180;
  const dLat = (to.lat - from.lat) * rad;
  const dLon = (to.lon - from.lon) * rad;
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(from.lat * rad) * Math.cos(to.lat * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.sqrt(h));
}

/** A distance as riders read it: `120 公尺` under 1 km, else `1.2 公里`. */
export function distanceText(metres: number): string {
  const m = Math.round(metres);
  return m < 1000 ? `${m} 公尺` : `${(m / 1000).toFixed(1)} 公里`;
}

function isPoint(value: unknown): value is Point {
  return (
    typeof value === "object" &&
    value !== null &&
    "lat" in value &&
    typeof value.lat === "number" &&
    "lon" in value &&
    typeof value.lon === "number"
  );
}
