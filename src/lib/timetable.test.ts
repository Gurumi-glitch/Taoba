import { expect, test } from "vitest";
import type { Timetable } from "./bindings/ipc";
import golden from "../../src-tauri/golden/timetable_1.json";
import {
  byHour,
  nextDeparture,
  taipeiDate,
  taipeiMinuteOfDay,
} from "./timetable";

const week: Timetable = golden;
const [today, tomorrow] = week.directions[0]?.days ?? [];
if (!today || !tomorrow) throw new Error("timetable_1 lost its two days");
const departures = today.departures;
const AT_0815_TAIPEI = Date.parse("2026-12-12T00:15:00Z");
const AT_2359_TAIPEI = Date.parse("2026-12-12T15:59:00Z");

test("reads the date and the time of day in Taipei", () => {
  expect(taipeiDate(AT_0815_TAIPEI)).toBe("2026-12-12");
  expect(taipeiMinuteOfDay(AT_0815_TAIPEI)).toBe(8 * 60 + 15);
  expect(taipeiDate(AT_2359_TAIPEI)).toBe("2026-12-12");
  expect(taipeiDate(AT_2359_TAIPEI + 60_000)).toBe("2026-12-13");
});

test("the next departure is the first not yet gone, the current minute included", () => {
  const at0815 = nextDeparture(departures, 8 * 60 + 15);
  expect(departures[at0815]).toEqual({ hour: 8, minute: 20 });
  const at0820 = nextDeparture(departures, 8 * 60 + 20);
  expect(departures[at0820]).toEqual({ hour: 8, minute: 20 });
  expect(nextDeparture(departures, 4 * 60)).toBe(0);
});

test("after the last departure there is no next one", () => {
  expect(nextDeparture(departures, 22 * 60 + 31)).toBe(-1);
  expect(nextDeparture([], 0)).toBe(-1);
});

test("groups departures by hour, keeping each one's place in the day", () => {
  const hours = byHour(departures);

  expect(hours[0]).toEqual({
    hour: 5,
    departures: [
      { index: 0, minute: 25 },
      { index: 1, minute: 40 },
    ],
  });
  expect(hours.at(-1)?.hour).toBe(22);
  expect(hours.flatMap((h) => h.departures)).toHaveLength(75);
});
