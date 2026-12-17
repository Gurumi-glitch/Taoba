import { fireEvent, render, screen } from "@testing-library/svelte";
import { expect, test, vi } from "vitest";
import type { Timetable } from "./bindings/ipc";
import golden from "../../src-tauri/golden/timetable_1.json";
import TimesRow from "./TimesRow.svelte";

const week: Timetable = golden;
const [today, tomorrow] = week.directions[0]?.days ?? [];
if (!today || !tomorrow) throw new Error("timetable_1 lost its two days");
const days = [today, tomorrow];
const ORIGIN = "中壢總站";
const NOT_RETRYING = { retrying: false, onretry: () => {} };

test("shows today's first and last departure from the first stop", async () => {
  const onopen = vi.fn();
  render(TimesRow, {
    times: { kind: "found", days },
    origin: ORIGIN,
    onopen,
    ...NOT_RETRYING,
  });

  const row = screen.getByRole("button", { name: /時刻表/ });
  expect(row.textContent).toContain("今天 首班 05:25 · 末班 22:30");
  expect(row.textContent).toContain("中壢總站發車時間");
  await fireEvent.click(row);
  expect(onopen).toHaveBeenCalledOnce();
});

test("a day without departures says so and still opens the timetable", () => {
  const empty = [{ ...today, departures: [] }, tomorrow];
  render(TimesRow, {
    times: { kind: "found", days: empty },
    origin: ORIGIN,
    onopen: () => {},
    ...NOT_RETRYING,
  });

  const row = screen.getByRole("button", { name: /時刻表/ });
  expect(row.textContent).toContain("今天沒有班次");
});

test("a direction the site gives no timetable for cannot be opened", () => {
  render(TimesRow, {
    times: { kind: "found", days: [] },
    origin: ORIGIN,
    onopen: () => {},
    ...NOT_RETRYING,
  });

  expect(screen.getByText("網站沒有提供這條路線的時刻表")).toBeTruthy();
  expect(screen.queryByRole("button")).toBeNull();
});

test("a failed fetch shows the reason", () => {
  render(TimesRow, {
    times: { kind: "failed", message: "公車網站暫時沒有回應" },
    origin: ORIGIN,
    onopen: () => {},
    ...NOT_RETRYING,
  });

  expect(screen.getByText(/公車網站暫時沒有回應/)).toBeTruthy();
  expect(screen.queryByRole("button", { name: /時刻表/ })).toBeNull();
});

test("a failed fetch offers 再試一次, held while the retry is under way", async () => {
  const failed = { kind: "failed", message: "公車網站暫時沒有回應" } as const;
  const onretry = vi.fn();
  const { rerender } = render(TimesRow, {
    times: failed,
    origin: ORIGIN,
    onopen: () => {},
    retrying: false,
    onretry,
  });

  const retry = screen.getByRole<HTMLButtonElement>("button", {
    name: "再試一次",
  });
  await fireEvent.click(retry);
  expect(onretry).toHaveBeenCalledOnce();
  await rerender({ retrying: true });
  expect(retry.disabled).toBe(true);
});

test("a loaded timetable offers no 再試一次", () => {
  render(TimesRow, {
    times: { kind: "found", days },
    origin: ORIGIN,
    onopen: () => {},
    ...NOT_RETRYING,
  });

  expect(screen.queryByRole("button", { name: "再試一次" })).toBeNull();
});
