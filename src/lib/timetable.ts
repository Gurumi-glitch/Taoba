import type { Clock } from "./bindings/ipc";
import { MINUTES_PER_HOUR, MS_PER_DAY, MS_PER_MINUTE } from "./units";

const TAIPEI = "Asia/Taipei";

const dateInTaipei = new Intl.DateTimeFormat("en-CA", {
  timeZone: TAIPEI,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

const timeInTaipei = new Intl.DateTimeFormat("en-GB", {
  timeZone: TAIPEI,
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

export function noDepartures(day: string): string {
  return `${day}沒有班次`;
}

export function taipeiDate(ms: number): string {
  return dateInTaipei.format(ms);
}

export function daysBetween({ from, to }: { from: string; to: string }) {
  return Math.round((Date.parse(to) - Date.parse(from)) / MS_PER_DAY);
}

export function msToTaipeiMidnight(ms: number): number {
  const sinceMidnight = taipeiMinuteOfDay(ms) * MS_PER_MINUTE;
  return MS_PER_DAY - sinceMidnight - (ms % MS_PER_MINUTE);
}

export function taipeiMinuteOfDay(ms: number): number {
  const parts = timeInTaipei.formatToParts(ms);
  const part = (type: string) =>
    Number(parts.find((p) => p.type === type)?.value);
  return part("hour") * MINUTES_PER_HOUR + part("minute");
}

function minuteOfDay(clock: Clock): number {
  return clock.hour * MINUTES_PER_HOUR + clock.minute;
}

export function nextDeparture(departures: Clock[], nowMinute: number): number {
  return departures.findIndex((d) => minuteOfDay(d) >= nowMinute);
}

export type HourRow = {
  hour: number;
  departures: { index: number; minute: number }[];
};

export function byHour(departures: Clock[]): HourRow[] {
  const rows: HourRow[] = [];
  departures.forEach(({ hour, minute }, index) => {
    const last = rows.at(-1);
    if (last?.hour === hour) last.departures.push({ index, minute });
    else rows.push({ hour, departures: [{ index, minute }] });
  });
  return rows;
}
