import { expect, test } from "vitest";
import type { Direction, RouteLine, Vehicle } from "./bindings/ipc";
import { routeMap } from "./routeMap";

function vehicle(plate: string, positionAgeS: number): Vehicle {
  return {
    plate,
    position: { lon: 121.2, lat: 24.9 },
    gpsTime: "2026-12-10T08:40:03Z",
    positionAgeS,
    afterStop: 0,
  };
}

const go: Direction = {
  routeId: "LHY30101",
  destination: "桃園巨蛋",
  stops: [
    {
      stopId: "5176",
      name: "中壢分局",
      position: { lon: 121.22, lat: 24.95 },
      eta: { kind: "minutes", value: 3 },
      vehiclePlate: null,
    },
  ],
  vehicles: [
    vehicle("A", 50),
    vehicle("B", 60),
    vehicle("C", 61),
    vehicle("D", 300),
    vehicle("E", 301),
  ],
};

const lines: RouteLine[] = [
  {
    routeId: "LHY30101",
    points: [
      { lon: 121.22, lat: 24.95 },
      { lon: 121.32, lat: 24.99 },
    ],
  },
  {
    routeId: "LHY30102",
    points: [
      { lon: 121.33, lat: 24.99 },
      { lon: 121.21, lat: 24.94 },
    ],
  },
];

test("the selected Direction's line is marked, the other is not", () => {
  const map = routeMap({ direction: go, lines, elapsedS: 0 });

  expect(
    map.lines.features.map((f) => [
      f.geometry.coordinates,
      f.properties.selected,
    ]),
  ).toEqual([
    [
      [
        [121.22, 24.95],
        [121.32, 24.99],
      ],
      true,
    ],
    [
      [
        [121.33, 24.99],
        [121.21, 24.94],
      ],
      false,
    ],
  ]);
  expect(map.bounds).toEqual([
    [121.22, 24.95],
    [121.32, 24.99],
  ]);
});

test("the Stops of the selected Direction are points", () => {
  const map = routeMap({ direction: go, lines, elapsedS: 0 });

  expect(map.stops.features.map((f) => f.geometry.coordinates)).toEqual([
    [121.22, 24.95],
  ]);
});

test("buses are normal up to 60 s of position age, grey to 5 min, hidden after", () => {
  const map = routeMap({ direction: go, lines, elapsedS: 0 });

  expect(map.buses.features.map((f) => f.properties)).toEqual([
    { plate: "A", icon: "bus:fresh:A" },
    { plate: "B", icon: "bus:fresh:B" },
    { plate: "C", icon: "bus:old:C" },
    { plate: "D", icon: "bus:old:D" },
  ]);
});

test("a bus ages while the fetched data gets older", () => {
  const map = routeMap({ direction: go, lines, elapsedS: 10 });

  expect(map.buses.features.map((f) => f.properties.icon)).toEqual([
    "bus:fresh:A",
    "bus:old:B",
    "bus:old:C",
  ]);
});
