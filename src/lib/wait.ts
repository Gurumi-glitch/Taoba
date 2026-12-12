import type { Direction, Row, RouteStop, Vehicle } from "./bindings/ipc";
import { taipeiDate } from "./timetable";

export type Wait = Pick<
  Row,
  "routeGroup" | "routeId" | "routeNo" | "stopId" | "destination"
> & { stopName: string; date: string };

const WAIT_KEY = "wait";
const WAIT_FIELDS = [
  "routeGroup",
  "routeId",
  "routeNo",
  "stopId",
  "stopName",
  "destination",
  "date",
] as const satisfies readonly (keyof Wait)[];

function isWait(value: unknown): value is Wait {
  if (typeof value !== "object" || value === null) return false;
  const record: Record<string, unknown> = { ...value };
  return WAIT_FIELDS.every((field) => typeof record[field] === "string");
}

function readWait(): Wait | null {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(WAIT_KEY) ?? "");
    return isWait(saved) ? saved : null;
  } catch {
    return null;
  }
}

export function savedWait(): Wait | null {
  const wait = readWait();
  if (wait?.date === taipeiDate(Date.now())) return wait;
  forgetWait();
  return null;
}

export function rememberWait(wait: Wait): void {
  localStorage.setItem(WAIT_KEY, JSON.stringify(wait));
}

export function forgetWait(): void {
  localStorage.removeItem(WAIT_KEY);
}

export function isWaitingAt(
  wait: Wait | null,
  at: Pick<Wait, "routeId" | "stopId">,
): boolean {
  return wait?.routeId === at.routeId && wait.stopId === at.stopId;
}

export type Progress = { passed: string; left: number };

export function followedBus(
  direction: Direction,
  stop: RouteStop,
): Vehicle | null {
  if (stop.check.kind !== "backed") return null;
  return direction.vehicles.find((v) => v.plate === stop.vehiclePlate) ?? null;
}

export function progressOf({
  direction,
  index,
  bus,
}: {
  direction: Direction;
  index: number;
  bus: Vehicle;
}): Progress | null {
  if (bus.afterStop === null || bus.afterStop >= index) return null;
  const passed = direction.stops[bus.afterStop];
  return passed ? { passed: passed.name, left: index - bus.afterStop } : null;
}

export type Behind = { plate: string; left: number };

export function nextBehind({
  direction,
  index,
  bus,
}: {
  direction: Direction;
  index: number;
  bus: Vehicle;
}): Behind | null {
  const after = bus.afterStop;
  if (after === null || after >= index) return null;
  const behind = direction.vehicles.flatMap((v) =>
    v.afterStop !== null && v.afterStop < after
      ? [{ plate: v.plate, left: index - v.afterStop }]
      : [],
  );
  return behind.reduce<Behind | null>(
    (nearest, b) => (nearest && nearest.left <= b.left ? nearest : b),
    null,
  );
}
