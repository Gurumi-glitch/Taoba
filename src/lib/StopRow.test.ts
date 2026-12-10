import { fireEvent, render, screen } from "@testing-library/svelte";
import { expect, test, vi } from "vitest";
import type { Eta, Row } from "./bindings/ipc";
import { freshnessOf, type Freshness } from "./EtaCell.svelte";
import StopRow from "./StopRow.svelte";

type Case = {
  eta: Eta;
  big: string;
  bigClass: "tb-eta-big" | "tb-badge";
  sub: string | null;
  state: "is-live" | "is-sched" | "is-idle";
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
    eta: { kind: "lastBusGone" },
    big: "末班已過",
    bigClass: "tb-eta-big",
    sub: null,
    state: "is-idle",
  },
  {
    eta: { kind: "suspended" },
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
    pole: "1340",
    eta,
  };
}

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
    sub: null,
    state: "is-aging",
  },
  {
    eta: { kind: "arriving" },
    freshness: "aging",
    big: "即將進站",
    sub: null,
    state: "is-aging",
  },
  {
    eta: { kind: "atStop" },
    freshness: "aging",
    big: "進站中",
    sub: null,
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
