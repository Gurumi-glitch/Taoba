import {
  checkPermissions,
  getCurrentPosition,
  requestPermissions,
  type PermissionStatus,
} from "@tauri-apps/plugin-geolocation";
import type { Point } from "./bindings/ipc";
import { METRES_PER_KM, RADIANS_PER_DEGREE } from "./units";

const MAX_FIX_ACCURACY_M = 500;
const FIX_TIMEOUT_MS = 10_000;
const CENTRE_KEY = "mapCentre";
const TAOYUAN_STATION: Point = { lat: 24.990577, lon: 121.313636 };
const EARTH_RADIUS_M = 6_371_000;

export type Rider =
  | { kind: "none" }
  | { kind: "off" }
  | { kind: "coarse"; at: Point }
  | { kind: "found"; at: Point; accuracy: number };

export type Ask = "ifNew" | "now";

let asking: Promise<PermissionStatus> | null = null;

export function askForLocation(): Promise<PermissionStatus> {
  asking ??= requestPermissions(["location"]).finally(() => {
    asking = null;
  });
  return asking;
}

export async function locate(ask: Ask): Promise<Rider> {
  let status: PermissionStatus;
  try {
    status = await checkPermissions();
  } catch {
    return { kind: "none" };
  }
  if (ask === "now" || status.location === "prompt") {
    status = await askForLocation();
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
    const at = { lat: coords.latitude, lon: coords.longitude };
    if (coords.accuracy > MAX_FIX_ACCURACY_M) return { kind: "coarse", at };
    return { kind: "found", at, accuracy: coords.accuracy };
  } catch {
    return { kind: "off" };
  }
}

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

export function metresBetween({ from, to }: { from: Point; to: Point }) {
  const dLat = (to.lat - from.lat) * RADIANS_PER_DEGREE;
  const dLon = (to.lon - from.lon) * RADIANS_PER_DEGREE;
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(from.lat * RADIANS_PER_DEGREE) *
      Math.cos(to.lat * RADIANS_PER_DEGREE) *
      Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.sqrt(h));
}

export function distanceText(metres: number): string {
  const m = Math.round(metres);
  return m < METRES_PER_KM
    ? `${m} 公尺`
    : `${(m / METRES_PER_KM).toFixed(1)} 公里`;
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
