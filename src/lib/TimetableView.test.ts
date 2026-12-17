import { cleanup, fireEvent, render, screen } from "@testing-library/svelte";
import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { Timetable } from "./bindings/ipc";
import golden from "../../src-tauri/golden/timetable_1.json";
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
