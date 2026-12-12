import { fireEvent, render, screen } from "@testing-library/svelte";
import { expect, test, vi } from "vitest";
import type { Pole, Row, Station } from "./bindings/ipc";
import StationHead from "./StationHead.svelte";

function pole(id: string, letter: string | null): Pole {
  return {
    id,
    letter,
    position: { lat: 24.97, lon: 121.26 },
    stopIds: [`${id}-1`],
  };
}

function row(routeNo: string, routeId: string): Row {
  return {
    routeId,
    routeGroup: routeNo,
    routeNo,
    destination: "終點",
    stopId: "3504-1",
    pole: "3504",
    eta: { kind: "minutes", value: 6 },
    tripChangesKnown: true,
  };
}

const EAST: Station = {
  stopId: "4856",
  name: "東山里",
  position: { lat: 24.97, lon: 121.26 },
  poles: [pole("3504", null)],
  rows: [row("1", "R1"), row("1", "R1b"), row("5068", "R5068")],
  ageS: 0,
};

test("names the Station and counts its routes, both ways of one once", () => {
  render(StationHead, { station: EAST, rider: { kind: "none" }, backTo: "" });

  expect(screen.getByRole("heading", { name: "東山里" })).toBeTruthy();
  expect(screen.getByText("2 條路線")).toBeTruthy();
});

test("adds the rider's distance and the Pole count when known", () => {
  const station = {
    ...EAST,
    poles: [pole("1340", "A"), pole("1341", "B")],
  };
  render(StationHead, {
    station,
    rider: {
      kind: "found",
      at: { lat: 24.971, lon: 121.26 },
      accuracy: 10,
    },
    backTo: "",
  });

  expect(screen.getByText("111 公尺 · 2 條路線 · 2 支站牌柱")).toBeTruthy();
});

test("the back button names where it goes", async () => {
  const onback = vi.fn();
  render(StationHead, {
    station: EAST,
    rider: { kind: "none" },
    backTo: "附近",
    onback,
  });

  await fireEvent.click(screen.getByRole("button", { name: "回到附近" }));

  expect(onback).toHaveBeenCalledOnce();
});

test("without onback there is no back button", () => {
  render(StationHead, { station: EAST, rider: { kind: "none" }, backTo: "" });

  expect(screen.queryByRole("button")).toBeNull();
});
