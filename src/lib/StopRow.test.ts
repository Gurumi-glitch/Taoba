import { fireEvent, render, screen } from "@testing-library/svelte";
import { expect, test, vi } from "vitest";
import type { Check, Eta, Row } from "./bindings/ipc";
import { freshnessOf, type Freshness } from "./EtaCell.svelte";
import StopRow from "./StopRow.svelte";

type Case = {
  eta: Eta;
  big: string;
  bigClass: "tb-eta-big" | "tb-badge";
  sub: string | null;
  state: "is-live" | "is-sched" | "is-cancel" | "is-idle";
};

const cases: Case[] = [
  {
    eta: { kind: "minutes", value: 5 },
    big: "5 分",
    bigClass: "tb-eta-big",
    sub: "未核對",
    state: "is-live",
  },
  {
    eta: { kind: "arriving" },
    big: "即將進站",
    bigClass: "tb-badge",
    sub: "未核對",
    state: "is-live",
  },
  {
    eta: { kind: "atStop" },
    big: "進站中",
    bigClass: "tb-badge",
    sub: "未核對",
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
  { reason: "駕駛臨時急事", note: "原因：駕駛臨時急事．下一班 18:45（班表）" },
  { reason: null, note: "下一班 18:45（班表）" },
])("a cancelled Trip notes $note", ({ reason, note }) => {
  const eta: Eta = {
    kind: "cancelled",
    at: { hour: 18, minute: 15 },
    next: { hour: 18, minute: 45 },
    reason,
  };
  const { container } = render(StopRow, {
    row: rowWith(eta),
    freshness: "fresh",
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
      freshness: "fresh",
      onroute: () => {},
    });

    expect(container.querySelector(".tb-pill")?.textContent?.trim()).toBe("1");
    expect(container.querySelector(".tb-dest")?.textContent).toBe(
      "往 桃園巨蛋",
    );
    const etaBox = container.querySelector(".tb-eta");
    expect(etaBox?.classList.contains(state)).toBe(true);
    expect(etaBox?.querySelector(`.${bigClass}`)?.textContent).toBe(big);
    expect(etaBox?.querySelector(".tb-eta-sub")?.textContent ?? null).toBe(sub);
  },
);

type AgedCase = {
  eta: Eta;
  freshness: Freshness;
  big: string;
  sub: string | null;
  state: "is-aging" | "is-sched" | "is-idle";
};

const agedCases: AgedCase[] = [
  {
    eta: { kind: "minutes", value: 6 },
    freshness: "aging",
    big: "6 分",
    sub: "未核對",
    state: "is-aging",
  },
  {
    eta: { kind: "arriving" },
    freshness: "aging",
    big: "即將進站",
    sub: "未核對",
    state: "is-aging",
  },
  {
    eta: { kind: "atStop" },
    freshness: "aging",
    big: "進站中",
    sub: "未核對",
    state: "is-aging",
  },
  {
    eta: { kind: "minutes", value: 6 },
    freshness: "stale",
    big: "—",
    sub: "資料過舊",
    state: "is-aging",
  },
  {
    eta: { kind: "arriving" },
    freshness: "stale",
    big: "—",
    sub: "資料過舊",
    state: "is-aging",
  },
  {
    eta: { kind: "atStop" },
    freshness: "stale",
    big: "—",
    sub: "資料過舊",
    state: "is-aging",
  },
  {
    eta: { kind: "scheduled", hour: 16, minute: 3 },
    freshness: "stale",
    big: "16:03",
    sub: "班表．尚未發車",
    state: "is-sched",
  },
  {
    eta: { kind: "lastBusGone" },
    freshness: "stale",
    big: "末班已過",
    sub: null,
    state: "is-idle",
  },
];

test.each(agedCases)(
  "$eta.kind on $freshness data shows $big",
  ({ eta, freshness, big, sub, state }) => {
    const { container } = render(StopRow, {
      row: rowWith(eta),
      freshness,
      onroute: () => {},
    });

    const etaBox = container.querySelector(".tb-eta");
    expect(etaBox?.classList.contains(state)).toBe(true);
    expect(etaBox?.querySelector(".tb-badge")).toBeNull();
    expect(etaBox?.querySelector(".tb-eta-big")?.textContent).toBe(big);
    expect(etaBox?.querySelector(".tb-eta-sub")?.textContent ?? null).toBe(sub);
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

test("tapping the route number opens that route", async () => {
  const onroute = vi.fn();
  const row = rowWith({ kind: "minutes", value: 5 });
  render(StopRow, { row, freshness: "fresh", onroute });

  await fireEvent.click(screen.getByRole("button", { name: "1" }));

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
];

test.each(checkedCases)(
  "$name shows $big and its facts",
  ({ eta, check, big, sub, doubt, notes }) => {
    const { container } = render(StopRow, {
      row: rowWith(eta),
      check,
      freshness: "fresh",
      onroute: () => {},
    });

    const etaBox = container.querySelector(".tb-eta");
    expect(etaBox?.querySelector(".tb-eta-big")?.textContent).toBe(big);
    expect(etaBox?.querySelector(".tb-eta-sub")?.textContent ?? null).toBe(sub);
    expect(etaBox?.classList.contains("is-doubt")).toBe(doubt);
    const shown = [...container.querySelectorAll(".tb-note.is-doubt")];
    expect(shown.map((n) => n.textContent?.trim())).toEqual(notes);
  },
);

test("tapping the row toggles its Evidence panel", async () => {
  const ontoggle = vi.fn();
  render(StopRow, {
    row: rowWith({ kind: "minutes", value: 5 }),
    freshness: "fresh",
    onroute: () => {},
    ontoggle,
    open: true,
  });

  const opener = screen.getByRole("button", { name: /往 桃園巨蛋/ });
  expect(opener.getAttribute("aria-expanded")).toBe("true");
  await fireEvent.click(opener);

  expect(ontoggle).toHaveBeenCalledOnce();
  expect(screen.getByRole("button", { name: "1" }).classList).toContain(
    "is-selected",
  );
});

test("a row not saved offers 加入最愛 and tapping the star saves it", async () => {
  const onstar = vi.fn();
  const row = rowWith({ kind: "minutes", value: 5 });
  render(StopRow, { row, freshness: "fresh", onroute: () => {}, onstar });

  const star = screen.getByRole("button", {
    name: `把 ${row.routeNo} 加入最愛`,
  });
  expect(star.getAttribute("aria-pressed")).toBe("false");
  await fireEvent.click(star);

  expect(onstar).toHaveBeenCalledOnce();
});

test("a saved row's star is pressed and says 從最愛移除", () => {
  const row = rowWith({ kind: "minutes", value: 5 });
  render(StopRow, {
    row,
    freshness: "fresh",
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
  render(StopRow, { row, freshness: "fresh", onroute: () => {} });

  expect(screen.queryByRole("button", { name: /最愛/ })).toBeNull();
});
