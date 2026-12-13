import type {
  Direction,
  Leg,
  Route,
  Row,
  RouteStop,
  Vehicle,
} from "./bindings/ipc";
import { directionOf, isSavedFor, routeVehicles } from "./direction";
import { positionAge, type Freshness } from "./EtaCell.svelte";
import { taipeiDate } from "./timetable";

export type Wait = Pick<
  Row,
  "routeGroup" | "routeId" | "leg" | "routeNo" | "stopId" | "destination"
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

const LEGS: Record<Leg, true> = { out: true, back: true };

function isWait(value: unknown): value is Wait {
  if (typeof value !== "object" || value === null) return false;
  const record: Record<string, unknown> = { ...value };
  const { leg } = record;
  const hasLeg =
    leg === undefined || (typeof leg === "string" && Object.hasOwn(LEGS, leg));
  return hasLeg && WAIT_FIELDS.every((f) => typeof record[f] === "string");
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
  return wait?.date === taipeiDate(Date.now()) ? wait : null;
}

export function rememberWait(wait: Wait): void {
  localStorage.setItem(WAIT_KEY, JSON.stringify(wait));
}

export function forgetWait(): void {
  localStorage.removeItem(WAIT_KEY);
}

export function isWaitingAt(
  wait: Wait | null,
  at: Pick<Wait, "routeId" | "leg" | "stopId">,
): boolean {
  return !!wait && isSavedFor(wait, at) && wait.stopId === at.stopId;
}

export type Boarding = {
  direction: Direction;
  index: number;
  stop: RouteStop;
  routeVehicles: Vehicle[];
};

export function boardingOf(
  route: Route,
  at: Pick<Wait, "routeId" | "leg" | "stopId">,
): Boarding | null {
  const direction = directionOf(route, { ...at, fromStop: at.stopId });
  const index = direction?.stops.findIndex((s) => s.stopId === at.stopId) ?? -1;
  const stop = direction?.stops[index];
  if (!direction || !stop) return null;
  return { direction, index, stop, routeVehicles: routeVehicles(route) };
}

export function backingBus(boarding: Boarding): Vehicle | null {
  const { direction, stop } = boarding;
  if (stop.check.kind !== "backed") return null;
  const isBacking = (v: Vehicle) => v.plate === stop.vehiclePlate;
  const here = direction.vehicles.find(isBacking);
  if (here) return here;
  const turning = boarding.routeVehicles.find(isBacking);
  return turning ? { ...turning, afterStop: null } : null;
}

export type Following = { bus: Vehicle | null; departed: Vehicle | null };

export const NOT_FOLLOWING: Following = { bus: null, departed: null };

export function follow({
  boarding,
  before,
}: {
  boarding: Boarding;
  before: Following;
}): Following {
  const { direction, index } = boarding;
  const terminus = direction.stops.length - 1;
  const leftBoarding = (bus: Vehicle | null) =>
    direction.vehicles.find(
      (v) =>
        v.plate === bus?.plate &&
        v.afterStop !== null &&
        v.afterStop >= index &&
        v.afterStop < terminus,
    );
  const departed = leftBoarding(before.bus) ?? leftBoarding(before.departed);
  return { bus: backingBus(boarding), departed: departed ?? null };
}

export function followedBus(following: Following): Vehicle | null {
  return following.departed ?? following.bus;
}

export function freshBus({
  bus,
  freshness,
}: {
  bus: Vehicle | null;
  freshness: Freshness;
}): Vehicle | null {
  return freshness === "stale" ? null : bus;
}

export function busAgeS(bus: Vehicle, elapsedS: number): number {
  return bus.positionAgeS + elapsedS;
}

export function plateLine({
  bus,
  elapsedS,
}: {
  bus: Vehicle;
  elapsedS: number;
}): string {
  return `車牌 ${bus.plate} · ${positionAge(busAgeS(bus, elapsedS))}`;
}

function stopsLeft(left: number): string {
  return `還有 ${left} 站`;
}

export function stopsLeftTo({
  left,
  name,
}: {
  left: number;
  name: string;
}): string {
  return `${stopsLeft(left)}到 ${name}`;
}

type Progress = { passed: string; left: number };

export function progressOf({
  boarding,
  bus,
}: {
  boarding: Boarding;
  bus: Vehicle;
}): Progress | null {
  const { direction, index } = boarding;
  if (bus.afterStop === null || bus.afterStop >= index) return null;
  const passed = direction.stops[bus.afterStop];
  return passed ? { passed: passed.name, left: index - bus.afterStop } : null;
}

export function passedLine({
  boarding,
  bus,
}: {
  boarding: Boarding;
  bus: Vehicle;
}): string | null {
  if (boarding.stop.eta.kind === "atStop") return null;
  const progress = progressOf({ boarding, bus });
  return progress && `已過 ${progress.passed} · ${stopsLeft(progress.left)}`;
}

type Behind = { plate: string; left: number };

function nextBehind({
  boarding,
  bus,
}: {
  boarding: Boarding;
  bus: Vehicle;
}): Behind | null {
  const { direction, index } = boarding;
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

export function nextLine({
  boarding,
  bus,
}: {
  boarding: Boarding;
  bus: Vehicle;
}): string | null {
  const next = nextBehind({ boarding, bus });
  return next && `${next.plate}・${stopsLeft(next.left)}`;
}
