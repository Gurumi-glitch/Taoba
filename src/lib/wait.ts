import type { Row } from "./bindings/ipc";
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
