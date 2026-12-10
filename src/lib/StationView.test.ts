import { fireEvent, render, screen } from "@testing-library/svelte";
import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { tick } from "svelte";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { CommandError, Station } from "./bindings/ipc";
import StationView from "./StationView.svelte";

const STATION: Station = {
  name: "東山里",
  poles: [],
  rows: [
    {
      routeId: "LHY30101",
      routeNo: "1",
      destination: "中壢分局",
      eta: { kind: "minutes", value: 6 },
    },
    {
      routeId: "LHY10101",
      routeNo: "101",
      destination: "桃園巨蛋",
      eta: { kind: "scheduled", hour: 16, minute: 3 },
    },
  ],
};

const UNAVAILABLE: CommandError = {
  kind: "unavailable",
  message: "公車網站暫時沒有回應",
};
const OFFLINE: CommandError = { kind: "offline", message: "沒有網路連線" };
const FORMAT_CHANGED: CommandError = {
  kind: "formatChanged",
  message: "公車網站改版了，這個 app 需要更新",
};

/** Answers `station` with the station until `fail` is set, then with it. */
let fail: CommandError | null = null;

beforeEach(() => {
  vi.useFakeTimers();
  fail = null;
  mockIPC(() => (fail ? Promise.reject(fail) : STATION));
});
afterEach(() => {
  clearMocks();
  vi.useRealTimers();
});

async function advance(seconds: number): Promise<void> {
  await vi.advanceTimersByTimeAsync(seconds * 1000);
  await tick();
}

/** Opens the view on data fetched at t = 0 and fails every fetch after. */
async function openThenFail(error: CommandError): Promise<HTMLElement> {
  const { container } = render(StationView, { stopId: "4856" });
  await advance(0);
  fail = error;
  return container;
}

function etaOf(container: HTMLElement, routeNo: string): Element | null {
  const rows = [...container.querySelectorAll(".tb-row")];
  const row = rows.find(
    (r) => r.querySelector(".tb-pill")?.textContent === routeNo,
  );
  return row?.querySelector(".tb-eta") ?? null;
}

function failedBar(container: HTMLElement): Element | null {
  return container.querySelector(".tb-status.is-failed");
}

/** The failed bar's cause, data age and button texts, in order. */
function barTexts(container: HTMLElement): string[] {
  const bar = failedBar(container);
  const parts = bar?.querySelectorAll(":scope > span > span, button") ?? [];
  return [...parts].map((p) => p.textContent.trim());
}

/** The big text and small word of a row's ETA. */
function etaTexts(container: HTMLElement, routeNo: string): string[] {
  const parts =
    etaOf(container, routeNo)?.querySelectorAll(".tb-eta-big, .tb-eta-sub") ??
    [];
  return [...parts].map((p) => p.textContent);
}

test("keeps the normal header for the first 60 s of failures", async () => {
  const container = await openThenFail(UNAVAILABLE);

  await advance(60);

  expect(failedBar(container)).toBeNull();
  expect(screen.getByText("60 秒前更新")).toBeTruthy();
  expect(etaOf(container, "1")?.classList.contains("is-live")).toBe(true);
});

test("turns the header orange and fades countdowns after 60 s", async () => {
  const container = await openThenFail(UNAVAILABLE);

  await advance(61);

  expect(barTexts(container)).toEqual([
    "公車網站暫時沒有回應",
    "顯示 1 分鐘前的資料",
    "立即更新",
  ]);
  expect(etaOf(container, "1")?.classList.contains("is-aging")).toBe(true);
  expect(etaTexts(container, "1")).toEqual(["6 分"]);
  expect(etaOf(container, "101")?.classList.contains("is-sched")).toBe(true);
});

test("replaces countdowns with 資料過舊 after 5 min", async () => {
  const container = await openThenFail(OFFLINE);

  await advance(300);
  expect(etaTexts(container, "1")).toEqual(["6 分"]);

  await advance(1);
  expect(barTexts(container)).toEqual([
    "沒有網路連線",
    "顯示 5 分鐘前的資料",
    "立即更新",
  ]);
  expect(etaTexts(container, "1")).toEqual(["—", "資料過舊"]);
  expect(etaTexts(container, "101")).toEqual(["16:03", "班表．尚未發車"]);
});

test("says a format change is not retried", async () => {
  const container = await openThenFail(FORMAT_CHANGED);

  await advance(20 + 180);

  expect(barTexts(container)).toEqual([
    "公車網站改版了，這個 app 需要更新",
    "顯示 3 分鐘前的資料 · 不會自動重試",
    "立即更新",
  ]);
});

test("立即更新 fetches at once and clears the failure", async () => {
  const container = await openThenFail(FORMAT_CHANGED);
  await advance(90);
  fail = null;

  await fireEvent.click(screen.getByRole("button", { name: "立即更新" }));
  await advance(0);

  expect(failedBar(container)).toBeNull();
  expect(screen.getByText("0 秒前更新")).toBeTruthy();
  expect(etaOf(container, "1")?.classList.contains("is-live")).toBe(true);
});

test("shows the cause and 立即更新 when nothing was ever fetched", async () => {
  fail = OFFLINE;
  const { container } = render(StationView, { stopId: "4856" });
  await advance(0);

  expect(barTexts(container)).toEqual(["沒有網路連線", "立即更新"]);
});
