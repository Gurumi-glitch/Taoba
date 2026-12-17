import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { flushSync } from "svelte";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { Evidence, RouteLine } from "./bindings/ipc";
import { OpenRow } from "./openRow.svelte";

const ROW = {
  routeGroup: "LHY30101,LHY30102",
  routeId: "LHY30101",
  routeNo: "1",
  stopId: "LHY30101-stop",
};
const HERE = { lat: 24.97, lon: 121.26 };

const LINES: RouteLine[] = [
  {
    routeId: "LHY30101",
    points: [
      { lat: 24.95, lon: 121.22 },
      { lat: 24.97, lon: 121.26 },
    ],
  },
  {
    routeId: "LHY30102",
    points: [
      { lat: 24.97, lon: 121.26 },
      { lat: 24.99, lon: 121.31 },
    ],
  },
];

const BACKED: Evidence = {
  check: { kind: "backed", slip: null, stalledMinutes: null },
  vehicle: {
    plate: "EAL-0573",
    position: { lat: 24.96, lon: 121.24 },
    positionAgeS: 9,
    speedKmh: 18.2,
    accessible: false,
    passed: { name: "桃園公車站", stopsAway: 5 },
  },
  history: [],
  ageS: 0,
};

let asked: string[] = [];
let lineFailure: unknown = null;
let checked: string[] = [];
let openRow: OpenRow;
let stop: () => void;

beforeEach(() => {
  asked = [];
  lineFailure = null;
  checked = [];
  mockIPC((cmd, args) => {
    asked.push(cmd);
    if (cmd === "evidence") checked.push(stopOf(args));
    if (cmd === "route_line" && lineFailure) throw lineFailure;
    if (cmd === "route_line") return LINES;
    if (cmd === "evidence") return BACKED;
    return undefined;
  });
  stop = $effect.root(() => {
    openRow = new OpenRow();
  });
});
afterEach(() => {
  stop();
  clearMocks();
  vi.useRealTimers();
});

function stopOf(args: unknown): string {
  return typeof args === "object" && args !== null && "stopId" in args
    ? String(args.stopId)
    : "";
}

function toggle(): void {
  openRow.toggle(ROW, HERE);
  flushSync();
}

test("an open row's map draws its Direction's line and its bus", async () => {
  toggle();

  await vi.waitFor(() => expect(openRow.map?.buses.length).toBe(1));
  const map = openRow.map;
  expect(map?.buses.map((b) => b.chip)).toEqual(["1 · EAL-0573"]);
  expect(map?.lines.features.map((f) => f.geometry.coordinates)).toEqual([
    [
      [121.22, 24.95],
      [121.26, 24.97],
    ],
  ]);
  expect(map?.bounds).toEqual([
    [121.24, 24.96],
    [121.26, 24.97],
  ]);
  expect(asked.sort()).toEqual(["evidence", "route_line"]);
});

test("an open row's line that failed to load is asked again, then no more", async () => {
  vi.useFakeTimers();
  lineFailure = { kind: "offline", message: "沒有網路連線" };
  toggle();
  await vi.advanceTimersByTimeAsync(0);
  lineFailure = null;

  await vi.advanceTimersByTimeAsync(20_000);

  expect(openRow.map?.lines.features).toHaveLength(1);
  await vi.advanceTimersByTimeAsync(600_000);
  expect(asked.filter((cmd) => cmd === "route_line")).toHaveLength(2);
});

test("tapping the open row again closes it and clears the map", async () => {
  toggle();
  await vi.waitFor(() => expect(openRow.evidence).not.toBeNull());

  toggle();

  expect(openRow.opened).toBeNull();
  expect(openRow.evidence).toBeNull();
  expect(openRow.map).toBeNull();
});

test("opening another row stops the old row's check and starts its own", async () => {
  vi.useFakeTimers();
  toggle();
  await vi.advanceTimersByTimeAsync(0);
  const other = { ...ROW, stopId: "LHY30101-other" };

  openRow.toggle(other, HERE);
  flushSync();
  await vi.advanceTimersByTimeAsync(60_000);

  expect(checked).toEqual([ROW.stopId, other.stopId, other.stopId]);
});
