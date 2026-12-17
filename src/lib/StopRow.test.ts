import { fireEvent, render, screen } from "@testing-library/svelte";
import { expect, test, vi } from "vitest";
import type { Check, Eta, Row } from "./bindings/ipc";
import { freshnessOf } from "./EtaCell.svelte";
import StopRow from "./StopRow.svelte";

type Case = {
  eta: Eta;
  big: string;
  bigClass: "tb-eta-big" | "tb-badge";
  sub: string | null;
  state:
    | "is-live"
    | "is-sched"
    | "is-firststop"
    | "is-headway"
    | "is-cancel"
    | "is-idle";
};

const cases: Case[] = [
  {
    eta: { kind: "minutes", value: 5 },
    big: "5 分",
    bigClass: "tb-eta-big",
    sub: null,
    state: "is-live",
  },
  {
    eta: { kind: "arriving" },
    big: "即將進站",
    bigClass: "tb-badge",
    sub: null,
    state: "is-live",
  },
  {
    eta: { kind: "atStop" },
    big: "進站中",
    bigClass: "tb-badge",
    sub: null,
    state: "is-live",
  },
  {
    eta: { kind: "scheduled", hour: 6, minute: 5 },
    big: "06:05",
    bigClass: "tb-eta-big",
    sub: "班表．尚未發車",
    state: "is-sched",
  },
  {
    eta: { kind: "firstStop", hour: 22, minute: 30 },
    big: "22:30",
    bigClass: "tb-eta-big",
    sub: "首站發車",
    state: "is-firststop",
  },
  {
    eta: { kind: "headway", minutes: 15 },
    big: "每 15 分",
    bigClass: "tb-eta-big",
    sub: "網站只給班距",
    state: "is-headway",
  },
  {
    eta: { kind: "lastBusGone" },
    big: "末班已過",
    bigClass: "tb-eta-big",
    sub: null,
    state: "is-idle",
  },
  {
    eta: {
      kind: "cancelled",
      at: { hour: 18, minute: 15 },
      next: { hour: 18, minute: 45 },
      nextIsFirstStop: false,
      reason: "駕駛臨時急事",
    },
    big: "18:15",
    bigClass: "tb-eta-big",
    sub: "取消．首站發車",
    state: "is-cancel",
  },
  {
    eta: { kind: "suspended", reason: "道路施工" },
    big: "今日停駛",
    bigClass: "tb-eta-big",
    sub: "道路施工",
    state: "is-idle",
  },
  {
    eta: { kind: "suspended", reason: null },
    big: "今日停駛",
    bigClass: "tb-eta-big",
    sub: null,
    state: "is-idle",
  },
  {
    eta: { kind: "noData" },
    big: "無資料",
    bigClass: "tb-eta-big",
    sub: null,
    state: "is-idle",
  },
];

function subOf(etaBox: Element | null): string | null {
  const text = etaBox?.querySelector(".tb-eta-sub")?.textContent?.trim();
  return text ? text : null;
}

function rowWith(eta: Eta): Row {
  return {
    routeId: "LHY30101",
    routeGroup: "LHY30101,LHY30102",
    routeNo: "1",
    destination: "桃園巨蛋",
    stopId: "4909",
    pole: "1340",
    eta,
    tripChangesKnown: true,
  };
}

test.each([
  {
    reason: "駕駛臨時急事",
    nextIsFirstStop: false,
    note: "原因：駕駛臨時急事．下一班 18:45（班表）",
  },
  { reason: null, nextIsFirstStop: false, note: "下一班 18:45（班表）" },
  { reason: null, nextIsFirstStop: true, note: "下一班 18:45（首站發車）" },
])("a cancelled Trip notes $note", ({ reason, nextIsFirstStop, note }) => {
  const eta: Eta = {
    kind: "cancelled",
    at: { hour: 18, minute: 15 },
    next: { hour: 18, minute: 45 },
    nextIsFirstStop,
    reason,
  };
  const { container } = render(StopRow, {
    row: rowWith(eta),
    ageS: 0,
    onroute: () => {},
  });

  const notes = container.querySelectorAll(".tb-note");
  expect([...notes].map((n) => n.textContent?.trim())).toEqual([note]);
  expect(notes[0]?.classList.contains("is-cancel")).toBe(true);
});

test.each(cases)(
  "$eta.kind shows $big",
  ({ eta, big, bigClass, sub, state }) => {
    const { container } = render(StopRow, {
      row: rowWith(eta),
      ageS: 0,
      onroute: () => {},
    });

    expect(container.querySelector(".tb-pill")?.textContent?.trim()).toBe("1");
    expect(container.querySelector(".tb-dest")?.textContent).toBe(
      "往 桃園巨蛋",
    );
    const etaBox = container.querySelector(".tb-eta");
    expect(etaBox?.classList.contains(state)).toBe(true);
    expect(etaBox?.querySelector(`.${bigClass}`)?.textContent).toBe(big);
    expect(subOf(etaBox)).toBe(sub);
  },
);

type AgedCase = {
  eta: Eta;
  ageS: number;
  big: string;
  sub: string | null;
  state: "is-stale" | "is-sched" | "is-firststop" | "is-headway" | "is-idle";
};

const agedCases: AgedCase[] = [
  {
    eta: { kind: "minutes", value: 6 },
    ageS: 61,
    big: "6 分",
    sub: "61 秒前的資料",
    state: "is-stale",
  },
  {
    eta: { kind: "arriving" },
    ageS: 61,
    big: "即將進站",
    sub: "61 秒前的資料",
    state: "is-stale",
  },
  {
    eta: { kind: "atStop" },
    ageS: 300,
    big: "進站中",
    sub: "5 分鐘前的資料",
    state: "is-stale",
  },
  {
    eta: { kind: "scheduled", hour: 16, minute: 3 },
    ageS: 301,
    big: "16:03",
    sub: "班表．尚未發車",
    state: "is-sched",
  },
  {
    eta: { kind: "firstStop", hour: 22, minute: 30 },
    ageS: 301,
    big: "22:30",
    sub: "首站發車",
    state: "is-firststop",
  },
  {
    eta: { kind: "headway", minutes: 15 },
    ageS: 301,
    big: "每 15 分",
    sub: "網站只給班距",
    state: "is-headway",
  },
  {
    eta: { kind: "lastBusGone" },
    ageS: 301,
    big: "末班已過",
    sub: null,
    state: "is-idle",
  },
];

test.each(agedCases)(
  "$eta.kind on data $ageS s old shows $big",
  ({ eta, ageS, big, sub, state }) => {
    const { container } = render(StopRow, {
      row: rowWith(eta),
      ageS,
      onroute: () => {},
    });

    const etaBox = container.querySelector(".tb-eta");
    expect(etaBox?.classList.contains(state)).toBe(true);
    expect(etaBox?.querySelector(".tb-eta-big, .tb-badge")?.textContent).toBe(
      big,
    );
    expect(subOf(etaBox)).toBe(sub);
  },
);

test.each([
  { eta: { kind: "minutes", value: 6 } },
  { eta: { kind: "arriving" } },
  { eta: { kind: "atStop" } },
] satisfies { eta: Eta }[])(
  "$eta.kind on data over 5 min old shows only a skeleton",
  ({ eta }) => {
    const { container } = render(StopRow, {
      row: rowWith(eta),
      ageS: 301,
      onroute: () => {},
    });

    expect(container.querySelector(".tb-eta")).toBeNull();
    expect(container.querySelector(".tb-skel.is-eta")).not.toBeNull();
  },
);

test.each([
  { ageMs: 60_000, freshness: "fresh" },
  { ageMs: 60_001, freshness: "aging" },
  { ageMs: 300_000, freshness: "aging" },
  { ageMs: 300_001, freshness: "stale" },
])("data $ageMs ms old is $freshness", ({ ageMs, freshness }) => {
  expect(freshnessOf(ageMs)).toBe(freshness);
});

test("tapping the row opens its route from this stop", async () => {
  const onroute = vi.fn();
  const row = rowWith({ kind: "minutes", value: 5 });
  render(StopRow, { row, ageS: 0, onroute });

  await fireEvent.click(screen.getByText("往 桃園巨蛋"));

  expect(onroute).toHaveBeenCalledWith(row);
  expect(onroute.mock.calls[0]?.[0].stopId).toBe("4909");
});

test("Enter on the row opens its route", async () => {
  const onroute = vi.fn();
  const row = rowWith({ kind: "minutes", value: 5 });
  render(StopRow, { row, ageS: 0, onroute });

  await fireEvent.keyDown(screen.getByRole("button", { name: /^1 往/ }), {
    key: "Enter",
  });

  expect(onroute).toHaveBeenCalledWith(row);
});

const backed: Check = { kind: "backed", slip: null, stalledMinutes: null };

type CheckedCase = {
  name: string;
  eta: Eta;
  check: Check;
  big: string;
  sub: string | null;
  doubt: boolean;
  notes: string[];
};

const checkedCases: CheckedCase[] = [
  {
    name: "a backed countdown",
    eta: { kind: "minutes", value: 6 },
    check: backed,
    big: "6 分",
    sub: null,
    doubt: false,
    notes: [],
  },
  {
    name: "a countdown with no vehicle",
    eta: { kind: "minutes", value: 8 },
    check: { kind: "noVehicle" },
    big: "8 分",
    sub: "網站預估",
    doubt: true,
    notes: ["沒有車在路上"],
  },
  {
    name: "即將進站 with no vehicle",
    eta: { kind: "arriving" },
    check: { kind: "noVehicle" },
    big: "即將進站",
    sub: "網站預估",
    doubt: true,
    notes: ["沒有車在路上"],
  },
  {
    name: "a slipped trip",
    eta: { kind: "minutes", value: 14 },
    check: { ...backed, slip: { times: 3, minutes: 7 } },
    big: "14 分",
    sub: null,
    doubt: false,
    notes: ["已延後 3 次，共 +7 分"],
  },
  {
    name: "a stalled vehicle",
    eta: { kind: "minutes", value: 9 },
    check: { ...backed, stalledMinutes: 6 },
    big: "9 分",
    sub: null,
    doubt: false,
    notes: ["車輛 6 分鐘沒有移動"],
  },
  {
    name: "a slipped trip and a stalled vehicle",
    eta: { kind: "minutes", value: 9 },
    check: {
      kind: "backed",
      slip: { times: 1, minutes: 2 },
      stalledMinutes: 3,
    },
    big: "9 分",
    sub: null,
    doubt: false,
    notes: ["已延後 1 次，共 +2 分", "車輛 3 分鐘沒有移動"],
  },
  {
    name: "a scheduled time with no vehicle",
    eta: { kind: "scheduled", hour: 16, minute: 3 },
    check: { kind: "noVehicle" },
    big: "16:03",
    sub: "班表．尚未發車",
    doubt: false,
    notes: [],
  },
  {
    name: "a first-stop departure with no vehicle",
    eta: { kind: "firstStop", hour: 22, minute: 30 },
    check: { kind: "noVehicle" },
    big: "22:30",
    sub: "首站發車",
    doubt: false,
    notes: [],
  },
  {
    name: "a headway with no vehicle",
    eta: { kind: "headway", minutes: 15 },
    check: { kind: "noVehicle" },
    big: "每 15 分",
    sub: "網站只給班距",
    doubt: false,
    notes: [],
  },
];

test.each(checkedCases)(
  "$name shows $big and its facts",
  ({ eta, check, big, sub, doubt, notes }) => {
    const { container } = render(StopRow, {
      row: rowWith(eta),
      check,
      ageS: 0,
      onroute: () => {},
    });

    const etaBox = container.querySelector(".tb-eta");
    expect(etaBox?.querySelector(".tb-eta-big")?.textContent).toBe(big);
    expect(subOf(etaBox)).toBe(sub);
    expect(etaBox?.classList.contains("is-doubt")).toBe(doubt);
    const shown = [...container.querySelectorAll(".tb-note.is-doubt")];
    expect(shown.map((n) => n.textContent?.trim())).toEqual(notes);
  },
);

test("tapping the ETA toggles its Evidence panel, not the route", async () => {
  const ontoggle = vi.fn();
  const onroute = vi.fn();
  render(StopRow, {
    row: rowWith({ kind: "minutes", value: 5 }),
    ageS: 0,
    onroute,
    ontoggle,
    open: true,
  });

  const opener = screen.getByRole("button", { name: "5 分，看證據" });
  expect(opener.getAttribute("aria-expanded")).toBe("true");
  await fireEvent.click(opener);

  expect(ontoggle).toHaveBeenCalledOnce();
  expect(onroute).not.toHaveBeenCalled();
});

test("tapping a doubt tag opens the Evidence panel, not the route", async () => {
  const ontoggle = vi.fn();
  const onroute = vi.fn();
  render(StopRow, {
    row: rowWith({ kind: "minutes", value: 14 }),
    check: { ...backed, slip: { times: 3, minutes: 7 } },
    ageS: 0,
    onroute,
    ontoggle,
  });

  await fireEvent.click(
    screen.getByRole("button", { name: "已延後 3 次，共 +7 分" }),
  );

  expect(ontoggle).toHaveBeenCalledOnce();
  expect(onroute).not.toHaveBeenCalled();
});

test("a row not saved offers 加入最愛 and tapping the star saves it", async () => {
  const onstar = vi.fn();
  const onroute = vi.fn();
  const row = rowWith({ kind: "minutes", value: 5 });
  render(StopRow, { row, ageS: 0, onroute, onstar });

  const star = screen.getByRole("button", {
    name: `把 ${row.routeNo} 加入最愛`,
  });
  expect(star.getAttribute("aria-pressed")).toBe("false");
  await fireEvent.click(star);

  expect(onstar).toHaveBeenCalledOnce();
  expect(onroute).not.toHaveBeenCalled();
});

test("a saved row's star is pressed and says 從最愛移除", () => {
  const row = rowWith({ kind: "minutes", value: 5 });
  render(StopRow, {
    row,
    ageS: 0,
    onroute: () => {},
    starred: true,
    onstar: () => {},
  });

  const star = screen.getByRole("button", {
    name: `從最愛移除 ${row.routeNo}`,
  });
  expect(star.getAttribute("aria-pressed")).toBe("true");
});

test("a row without onstar has no star", () => {
  const row = rowWith({ kind: "minutes", value: 5 });
  render(StopRow, { row, ageS: 0, onroute: () => {} });

  expect(screen.queryByRole("button", { name: /最愛/ })).toBeNull();
});
