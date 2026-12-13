import { fireEvent, render, screen } from "@testing-library/svelte";
import { expect, test, vi } from "vitest";
import type { Direction, Route, RouteStop } from "./bindings/ipc";
import RouteHead from "./RouteHead.svelte";

function direction(routeId: string, destination: string): Direction {
  const stop: RouteStop = {
    stopId: `${routeId}-1`,
    name: "中原",
    position: { lon: 121.2, lat: 24.9 },
    eta: { kind: "noData" },
    vehiclePlate: null,
    check: { kind: "unchecked" },
  };
  return { routeId, destination, stops: [stop, stop], vehicles: [] };
}

const ROUTE: Route = {
  number: "1",
  name: "中壢 - 桃園",
  directions: [
    direction("LHY30101", "桃園巨蛋"),
    direction("LHY30102", "中壢分局"),
  ],
  ageS: 0,
};

const target = {
  routeGroup: "LHY30101,LHY30102",
  routeId: "LHY30101",
  routeNo: "1",
  backTo: "東山里",
};

test("names the route by the Direction shown, with its stop and bus counts", () => {
  render(RouteHead, { props: { route: ROUTE, target, onselect: () => {} } });

  expect(screen.getByRole("heading", { name: "往 桃園巨蛋" })).toBeTruthy();
  expect(screen.getByText("1")).toBeTruthy();
  expect(screen.getByText("中壢 - 桃園 · 2 站 · 路上 0 輛")).toBeTruthy();
});

test("Direction tabs are named by destination, the shown one selected", async () => {
  const onselect = vi.fn();
  render(RouteHead, {
    props: {
      route: ROUTE,
      target: { ...target, routeId: "LHY30102" },
      onselect,
    },
  });

  const tabs = screen.getAllByRole("tab");
  expect(tabs.map((t) => t.textContent?.trim())).toEqual([
    "往 桃園巨蛋",
    "往 中壢分局",
  ]);
  expect(tabs.map((t) => t.getAttribute("aria-selected"))).toEqual([
    "false",
    "true",
  ]);
  await fireEvent.click(screen.getByRole("tab", { name: "往 桃園巨蛋" }));
  expect(onselect).toHaveBeenCalledWith({ routeId: "LHY30101" });
});

test("before the route loads, only the route number shows", () => {
  render(RouteHead, { props: { route: null, target, onselect: () => {} } });

  expect(screen.getByText("1")).toBeTruthy();
  expect(screen.queryByRole("heading")).toBeNull();
  expect(screen.queryByRole("tab")).toBeNull();
});

test("the back button names where it returns to", async () => {
  const onback = vi.fn();
  render(RouteHead, {
    props: { route: ROUTE, target, onselect: () => {}, onback },
  });

  await fireEvent.click(screen.getByRole("button", { name: "回到東山里" }));

  expect(onback).toHaveBeenCalledOnce();
});

test("without a back action there is no back button", () => {
  render(RouteHead, { props: { route: ROUTE, target, onselect: () => {} } });

  expect(screen.queryByRole("button", { name: /回到/ })).toBeNull();
});

test("the halves of an out-and-back Route are two tabs, one selected", async () => {
  const onselect = vi.fn();
  const half = (leg: "out" | "back", destination: string): Direction => ({
    ...direction("LHY30301", destination),
    leg,
  });
  const route = {
    ...ROUTE,
    directions: [half("out", "景雲新村"), half("back", "桃園")],
  };
  render(RouteHead, {
    props: {
      route,
      target: { ...target, routeId: "LHY30301", leg: "back" as const },
      onselect,
    },
  });

  const tabs = screen.getAllByRole("tab");
  expect(tabs.map((t) => t.getAttribute("aria-selected"))).toEqual([
    "false",
    "true",
  ]);
  expect(screen.getByRole("heading", { name: "往 桃園" })).toBeTruthy();
  await fireEvent.click(screen.getByRole("tab", { name: "往 景雲新村" }));
  expect(onselect).toHaveBeenCalledWith({ routeId: "LHY30301", leg: "out" });
});
