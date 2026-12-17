import { cleanup, fireEvent, render, screen } from "@testing-library/svelte";
import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { Timetable } from "./bindings/ipc";
import golden from "../../src-tauri/golden/timetable_1.json";
import { deferred } from "./deferred";
import { LiveTimetable } from "./liveTimetable.svelte";
import TimetableView from "./TimetableView.svelte";

const week: Timetable = golden;
const [today, tomorrow] = week.directions[0]?.days ?? [];
if (!today || !tomorrow) throw new Error("timetable_1 lost its two days");
const days = [today, tomorrow];
const AT_0815_TAIPEI = new Date("2026-12-12T00:15:00Z");

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(AT_0815_TAIPEI);
});

afterEach(() => {
  cleanup();
  clearMocks();
  vi.useRealTimers();
});

async function show(shown = days): Promise<void> {
  const routeId = "LHY30101";
  mockIPC((cmd) =>
    cmd === "timetable" ? { directions: [{ routeId, days: shown }] } : [],
  );
  const week = new LiveTimetable();
  render(TimetableView, {
    week,
    group: "LHY30101,LHY30102",
    routeId,
    origin: "中壢總站",
  });
  await screen.findByRole("radio", { name: /^今天/ });
}

function hourRow(hour: string): HTMLElement {
  const label = screen.getByText(hour, { selector: ".hour-label" });
  const row = label.parentElement;
  if (!row) throw new Error(`no row for ${hour}`);
  return row;
}

test("says the times are first-stop departures and counts them", async () => {
  await show();

  expect(
    screen.getByText(
      "這是起站中壢總站的發車時間，不是你這站的到站時間。共 75 班。",
    ),
  ).toBeTruthy();
});

test("dims today's gone departures and marks the next one", async () => {
  await show();

  const eight = hourRow("08");
  const next = eight.querySelector("[aria-current]");
  expect(next?.textContent).toBe("20");
  const gone = [...eight.querySelectorAll(".past")].map((m) => m.textContent);
  expect(gone).toEqual(["00", "10"]);
  expect(hourRow("05").querySelectorAll(".past")).toHaveLength(2);
  expect(hourRow("09").querySelectorAll(".past")).toHaveLength(0);
});

test("tomorrow has nothing gone and no next mark", async () => {
  await show();

  const tomorrow = screen.getByRole("radio", { name: "明天（週日）" });
  await fireEvent.click(tomorrow);

  expect(tomorrow.getAttribute("aria-checked")).toBe("true");
  expect(document.querySelectorAll(".past")).toHaveLength(0);
  expect(document.querySelector("[aria-current]")).toBeNull();
});

test("a day without departures says so plainly", async () => {
  await show([{ ...today, departures: [] }, tomorrow]);

  expect(screen.getByText("今天沒有班次。")).toBeTruthy();
});

const SUN_2359_TAIPEI = new Date("2026-12-13T15:59:30Z");

function dayOf(weekday: number, ...times: string[]) {
  return {
    weekday,
    departures: times.map((t) => ({
      hour: Number(t.slice(0, 2)),
      minute: Number(t.slice(3)),
    })),
  };
}

const SUNDAY = dayOf(7, "06:00", "21:00");
const MONDAY = dayOf(1, "05:25", "05:36", "05:44");
const TUESDAY = dayOf(2, "05:30");

async function showAcrossMidnight(
  answer: (date: unknown) => Promise<Timetable>,
): Promise<void> {
  vi.useRealTimers();
  vi.useFakeTimers({ toFake: ["Date", "setInterval", "setTimeout"] });
  vi.setSystemTime(SUN_2359_TAIPEI);
  mockIPC((cmd, args) =>
    cmd === "timetable"
      ? answer(typeof args === "object" && args && "date" in args && args.date)
      : [],
  );
  render(TimetableView, {
    week: new LiveTimetable(),
    group: "LHY30101,LHY30102",
    routeId: "LHY30101",
    origin: "中壢總站",
  });
  await vi.advanceTimersByTimeAsync(0);
}

function chosenDay(): string {
  const checked = screen
    .getAllByRole("radio")
    .filter((r) => r.getAttribute("aria-checked") === "true");
  return checked.map((r) => r.textContent?.trim()).join(",");
}

function minutesShown(): string[] {
  return [...document.querySelectorAll(".minutes > span")].map(
    (m) => m.textContent?.trim() ?? "",
  );
}

test("明天, read across midnight, stays the day read and becomes 今天", async () => {
  const of = (rows: ReturnType<typeof dayOf>[]): Timetable => ({
    directions: [{ routeId: "LHY30101", days: rows }],
  });
  await showAcrossMidnight((date) =>
    Promise.resolve(
      date === "2026-12-13" ? of([SUNDAY, MONDAY]) : of([MONDAY, TUESDAY]),
    ),
  );
  await fireEvent.click(screen.getByRole("radio", { name: "明天（週一）" }));

  await vi.advanceTimersByTimeAsync(31_000); // Mon 00:00:01, nothing asked yet

  expect(chosenDay()).toBe("今天（週一）");
  expect(minutesShown()).toEqual(["25", "36", "44"]);
  await vi.advanceTimersByTimeAsync(60_000); // the new day's answer is in

  expect(screen.getByRole("radio", { name: "明天（週二）" })).toBeTruthy();
  expect(chosenDay()).toBe("今天（週一）");
  expect(minutesShown()).toEqual(["25", "36", "44"]);
});

test("a day that could not be loaded says the load failed, not 沒有班次", async () => {
  const offline = { kind: "offline", message: "沒有網路連線" };
  let failing = true;
  await showAcrossMidnight((date) =>
    date === "2026-12-13"
      ? Promise.resolve({
          directions: [{ routeId: "LHY30101", days: [SUNDAY, MONDAY] }],
        })
      : failing
        ? Promise.reject(offline)
        : Promise.resolve({
            directions: [{ routeId: "LHY30101", days: [TUESDAY] }],
          }),
  );

  vi.setSystemTime(new Date("2026-12-15T16:00:30Z")); // Wed 00:00:30
  await vi.advanceTimersByTimeAsync(21_000);

  expect(screen.queryByText(/沒有班次/)).toBeNull();
  expect(screen.getByText("時刻表沒有載入：沒有網路連線")).toBeTruthy();
  failing = false;
  await fireEvent.click(screen.getByRole("button", { name: "再試一次" }));
  await vi.advanceTimersByTimeAsync(0);
  expect(screen.queryByText("時刻表沒有載入：沒有網路連線")).toBeNull();
  expect(minutesShown()).toEqual(["30"]);
});

test("a timetable two Taipei days old waits for the new one, not 沒有班次", async () => {
  const later = deferred();
  const offline = { kind: "offline", message: "沒有網路連線" };
  await showAcrossMidnight((date) =>
    date === "2026-12-13"
      ? Promise.resolve({
          directions: [{ routeId: "LHY30101", days: [SUNDAY, MONDAY] }],
        })
      : later.promise.then(() => Promise.reject(offline)),
  );

  vi.setSystemTime(new Date("2026-12-15T16:00:05Z")); // Wed 00:00:05
  await vi.advanceTimersByTimeAsync(1_000);

  expect(screen.queryByText(/沒有班次/)).toBeNull();
  expect(screen.queryByRole("radiogroup")).toBeNull();
  later.resolve();
  await vi.advanceTimersByTimeAsync(20_000);
  expect(screen.getByText("時刻表沒有載入：沒有網路連線")).toBeTruthy();
  expect(screen.queryByText(/沒有班次/)).toBeNull();
  expect(screen.queryByRole("radiogroup")).toBeNull();
});

test("the new day's timetable is asked at Taipei midnight, not at the next poll", async () => {
  const asked: unknown[] = [];
  vi.useRealTimers();
  vi.useFakeTimers({ toFake: ["Date", "setInterval", "setTimeout"] });
  vi.setSystemTime(new Date("2026-12-13T15:59:45Z")); // Sun 23:59:45 in Taipei
  mockIPC((cmd, args) => {
    if (cmd !== "timetable") return [];
    const date =
      typeof args === "object" && args && "date" in args && args.date;
    asked.push(date);
    const days = date === "2026-12-13" ? [SUNDAY, MONDAY] : [MONDAY, TUESDAY];
    return { directions: [{ routeId: "LHY30101", days }] };
  });
  render(TimetableView, {
    week: new LiveTimetable(),
    group: "LHY30101,LHY30102",
    routeId: "LHY30101",
    origin: "中壢總站",
  });
  await vi.advanceTimersByTimeAsync(0);

  await vi.advanceTimersByTimeAsync(16_000); // Mon 00:00:01 in Taipei

  expect(asked).toEqual(["2026-12-13", "2026-12-14"]);
  expect(screen.getByRole("radio", { name: "明天（週二）" })).toBeTruthy();
});
