import { cleanup, render, screen } from "@testing-library/svelte";
import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { test } from "vitest";
import route from "../../src-tauri/golden/route_1.json";
import station from "../../src-tauri/golden/station_13209.json";
import timetable from "../../src-tauri/golden/timetable_1.json";
import type { Route } from "./bindings/ipc";
import { LiveAnswer } from "./liveAnswer.svelte";
import { LiveTimetable } from "./liveTimetable.svelte";
import RouteView from "./RouteView.svelte";
import StationView from "./StationView.svelte";

async function showStation(): Promise<void> {
  mockIPC((cmd) => (cmd === "station" ? station : undefined));
  render(StationView, { onroute: () => {}, stopId: "13209" });
  await screen.findByText(station.name);
  cleanup();
  clearMocks();
}

const FIRST_STOP = "中壢分局";

async function showRoute(): Promise<void> {
  mockIPC((cmd) => {
    if (cmd === "route") return route;
    if (cmd === "timetable") return timetable;
    return cmd === "route_line" ? [] : undefined;
  });
  const target = {
    routeGroup: "LHY30101,LHY30102",
    routeId: "LHY30101",
    routeNo: route.number,
    backTo: station.name,
  };
  render(RouteView, {
    props: { target, live: new LiveAnswer<Route>(), week: new LiveTimetable() },
  });
  await screen.findAllByText(FIRST_STOP);
  cleanup();
  clearMocks();
}

const label = process.env["BENCH_LABEL"] ?? "new";

function resultFile(name: string): string {
  return `src-tauri/target/bench/ui-${name}-${label}.json`;
}

test("Station view of station 13209", async ({ bench }) => {
  const writeResult = resultFile("station");
  await bench("station 13209", { writeResult }, showStation).run();
});

test("route view of route 1", async ({ bench }) => {
  const writeResult = resultFile("route");
  await bench("route 1", { writeResult }, showRoute).run();
});
