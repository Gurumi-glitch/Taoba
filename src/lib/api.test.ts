import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { station, stations } from "./api";
import type { CommandError, ListedStation } from "./bindings/ipc";

const STATIONS: ListedStation[] = [
  { name: "桃園公車站", stopId: "1350", at: { lat: 24.99, lon: 121.31 } },
];
const SITE_DOWN: CommandError = {
  kind: "unavailable",
  message: "公車網站暫時沒有回應",
};

let asked: string[] = [];
let siteDown: boolean;

beforeEach(() => {
  asked = [];
  siteDown = false;
  mockIPC((cmd) => {
    asked.push(cmd);
    if (siteDown) throw SITE_DOWN;
    return STATIONS;
  });
});
afterEach(clearMocks);

test("overlapping calls for the Station list share one request", async () => {
  const both = await Promise.all([stations(), stations()]);

  expect(both).toEqual([STATIONS, STATIONS]);
  expect(asked).toEqual(["stations"]);
});

test("a failed Station list reaches both callers and is asked for again", async () => {
  siteDown = true;
  const both = await Promise.allSettled([stations(), stations()]);

  const failed = { status: "rejected", reason: SITE_DOWN };
  expect(both).toEqual([failed, failed]);
  expect(asked).toEqual(["stations"]);

  siteDown = false;
  expect(await stations()).toEqual(STATIONS);
  expect(asked).toEqual(["stations", "stations"]);
});

test("a live request is asked where crypto.randomUUID is missing", async () => {
  vi.stubGlobal("crypto", {});

  await station("13209", "tap", new AbortController().signal);

  expect(asked).toEqual(["station"]);
  vi.unstubAllGlobals();
});
