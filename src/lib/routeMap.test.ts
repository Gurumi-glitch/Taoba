import { expect, test } from "vitest";
import type { Direction, RouteLine, Vehicle } from "./bindings/ipc";
import {
  approachingBuses,
  bubbleRows,
  clearOfEarlier,
  mergeChips,
  overlapGroups,
  routeBuses,
  routeColours,
  routeShape,
  rowMap,
  separatingZoom,
  shiftInside,
} from "./routeMap";

function vehicle(plate: string, positionAgeS: number): Vehicle {
  return {
    plate,
    position: { lon: 121.2, lat: 24.9 },
    gpsTime: "2026-12-10T08:40:03Z",
    positionAgeS,
    afterStop: 0,
    speedKmh: 0,
    accessible: false,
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
      check: { kind: "noVehicle" },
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
  const map = routeShape({ direction: go, lines });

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
  expect([map.bounds, map.whole, map.closer]).toEqual([
    [
      [121.22, 24.95],
      [121.32, 24.99],
    ],
    [
      [121.22, 24.95],
      [121.32, 24.99],
    ],
    [],
  ]);
});

const halves: RouteLine[] = lines.map((l, i) => ({
  ...l,
  routeId: "LHY30301",
  leg: i === 0 ? "out" : "back",
}));

test.each([
  { leg: "out", selected: [true, false] },
  { leg: "back", selected: [false, true] },
] as const)(
  "the $leg half of an out-and-back Route marks only its own line",
  ({ leg, selected }) => {
    const direction = { ...go, routeId: "LHY30301", leg };

    const map = routeShape({ direction, lines: halves });

    expect(map.lines.features.map((f) => f.properties.selected)).toEqual(
      selected,
    );
  },
);

test("a line kept from before the halves split marks under both of them", () => {
  const kept = halves.map(({ routeId, points }) => ({ routeId, points }));
  const direction = { ...go, routeId: "LHY30301", leg: "back" as const };

  const map = routeShape({ direction, lines: kept });

  expect(map.lines.features.map((f) => f.properties.selected)).toEqual([
    true,
    true,
  ]);
});

test("the selected line, which carries the arrows, is the same with and without Vehicles", () => {
  const withBuses = routeShape({ direction: go, lines });
  const without = routeShape({ direction: { ...go, vehicles: [] }, lines });

  expect(withBuses.lines).toEqual(without.lines);
});

test("the Stops of the selected Direction are points", () => {
  const map = routeShape({ direction: go, lines });

  expect(map.stops.features.map((f) => f.geometry.coordinates)).toEqual([
    [121.22, 24.95],
  ]);
});

test("each Stop point carries its id and name", () => {
  const map = routeShape({ direction: go, lines });

  expect(map.stops.features.map((f) => f.properties)).toEqual([
    { stopId: "5176", name: "中壢分局", here: false },
  ]);
});

test("the Stop the rider came from is marked on the Map", () => {
  const map = routeShape({ direction: go, lines, here: "5176" });

  expect(map.stops.features.map((f) => f.properties.here)).toEqual([true]);
});

test("a route's bus is labelled on the Map with its plate", () => {
  const buses = routeBuses({
    vehicles: [vehicle("EAL-0565", 10)],
    elapsedS: 0,
    bounds: null,
  });

  expect(buses.map((b) => b.chip)).toEqual(["EAL-0565"]);
});

test("a name that overlaps an earlier kept name or a blocked box is dropped", () => {
  const box = (left: number) => ({ left, top: 0, right: left + 10, bottom: 5 });

  expect(
    clearOfEarlier({
      boxes: [box(0), box(5), box(10), box(12), box(30)],
      blocked: [box(32)],
    }),
  ).toEqual([true, false, true, false, false]);
});

test("buses are normal up to 60 s of position age, grey to 5 min, hidden after", () => {
  const buses = routeBuses({
    vehicles: go.vehicles,
    elapsedS: 0,
    bounds: null,
  });

  expect(buses.map((b) => [b.chip, b.old])).toEqual([
    ["A", false],
    ["B", false],
    ["C", true],
    ["D", true],
  ]);
});

test("a bus ages while the fetched data gets older", () => {
  const buses = routeBuses({
    vehicles: go.vehicles,
    elapsedS: 10,
    bounds: null,
  });

  expect(buses.map((b) => [b.chip, b.old])).toEqual([
    ["A", false],
    ["B", true],
    ["C", true],
  ]);
});

test.each([
  { freshness: "fresh", chips: [["5068 · EAL-0573", false]] },
  { freshness: "aging", chips: [["5068 · EAL-0573", true]] },
  { freshness: "stale", chips: [] },
] as const)(
  "an open row's $freshness bus draws $chips, route before plate",
  ({ freshness, chips }) => {
    const map = rowMap({
      lines: [],
      direction: { routeId: "LHY30101" },
      stopId: "4856",
      routeNo: "5068",
      here: { lon: 121.3, lat: 24.97 },
      bus: {
        plate: "EAL-0573",
        position: { lon: 121.24, lat: 24.96 },
        freshness,
      },
    });

    expect(map.buses.map((b) => [b.chip, b.old])).toEqual(chips);
  },
);

test("an open row draws its Direction's line and frames the Station and bus", () => {
  const map = rowMap({
    lines,
    direction: { routeId: "LHY30101" },
    stopId: "4856",
    routeNo: "5068",
    here: { lon: 121.3, lat: 24.97 },
    bus: {
      plate: "EAL-0573",
      position: { lon: 121.24, lat: 24.96 },
      freshness: "fresh",
    },
  });

  expect(map.lines.features.map((f) => f.properties.selected)).toEqual([true]);
  expect(map.bounds).toEqual([
    [121.24, 24.96],
    [121.3, 24.97],
  ]);
});

test("an open row without a bus draws its line and frames nothing", () => {
  const map = rowMap({
    lines,
    direction: { routeId: "LHY30101" },
    stopId: "4856",
    routeNo: "5068",
    here: { lon: 121.3, lat: 24.97 },
    bus: null,
  });

  expect(map.lines.features).toHaveLength(1);
  expect(map.buses).toEqual([]);
  expect(map.bounds).toBeNull();
});

test("an open row's map names its route and Stop, whatever its bus", () => {
  const row = { lines, routeNo: "5068", here: { lon: 121.3, lat: 24.97 } };

  const keys = [
    rowMap({
      ...row,
      direction: { routeId: "LHY30101" },
      stopId: "4856",
      bus: null,
    }).row,
    rowMap({
      ...row,
      direction: { routeId: "LHY30102" },
      stopId: "4856",
      bus: null,
    }).row,
    rowMap({
      ...row,
      direction: { routeId: "LHY30101" },
      stopId: "777",
      bus: null,
    }).row,
  ];

  expect(new Set(keys).size).toBe(3);
  expect(routeShape({ direction: go, lines }).row).toBeNull();
});

test("a bus's chip hangs toward the middle of the route, off neither end", () => {
  const ends: Direction = {
    ...go,
    vehicles: [
      { ...vehicle("WEST", 0), position: { lon: 121.23, lat: 24.95 } },
      { ...vehicle("EAST", 0), position: { lon: 121.31, lat: 24.99 } },
    ],
  };

  const { bounds } = routeShape({ direction: ends, lines });
  const buses = routeBuses({ vehicles: ends.vehicles, elapsedS: 0, bounds });

  expect(buses.map((b) => b.anchor)).toEqual(["left", "right"]);
});

function chip(name: string, left: number, top: number) {
  const CHIP = { width: 80, height: 26 };
  return {
    name,
    box: {
      left,
      top,
      right: left + CHIP.width,
      bottom: top + CHIP.height,
    },
  };
}

test("chips that would overlap merge, chips that only touch do not", () => {
  const groups = overlapGroups([
    chip("A", 0, 0),
    chip("B", 50, 10),
    chip("C", 200, 0),
    chip("D", 280, 0),
  ]);

  expect(groups.map((g) => g.map((c) => c.name))).toEqual([
    ["A", "B"],
    ["C"],
    ["D"],
  ]);
});

test("a chip that overlaps two merged groups joins them into one", () => {
  const groups = overlapGroups([
    chip("A", 0, 0),
    chip("C", 120, 0),
    chip("B", 60, 0),
  ]);

  expect(groups.map((g) => g.map((c) => c.name))).toEqual([["A", "C", "B"]]);
});

const AREA = { left: 0, top: 64, right: 390, bottom: 400 };

test.each([
  {
    where: "inside",
    box: { left: 100, top: 100, right: 200, bottom: 200 },
    shift: { x: 0, y: 0 },
  },
  {
    where: "past the right edge",
    box: { left: 350, top: 100, right: 450, bottom: 200 },
    shift: { x: -60, y: 0 },
  },
  {
    where: "under the search box",
    box: { left: 100, top: 20, right: 200, bottom: 120 },
    shift: { x: 0, y: 44 },
  },
  {
    where: "behind the sheet",
    box: { left: 100, top: 350, right: 200, bottom: 450 },
    shift: { x: 0, y: -50 },
  },
  {
    where: "taller than the area",
    box: { left: 100, top: 0, right: 200, bottom: 500 },
    shift: { x: 0, y: 64 },
  },
])("a bubble $where shifts by $shift", ({ box, shift }) => {
  expect(shiftInside(box, AREA)).toEqual(shift);
});

test.each([
  { room: 432, rows: 14 },
  { room: 431, rows: 13 },
  { room: 326, rows: 10 },
  { room: 20, rows: 1 },
])(
  "a bubble with $room px of room stacks $rows chips a column",
  ({ room, rows }) => {
    expect(bubbleRows({ room, chip: 26, gap: 4, padding: 8 })).toBe(rows);
  },
);

const SPACING = { gap: 4, padding: 8 };
const MAP_AREA = { left: 0, top: 0, right: 1000, bottom: 600 };

function busChip(name: string, x: number, y: number) {
  return { ...chip(name, x, y - 13), x, y };
}

function names(bubble: { chips: { name: string }[] }): string[] {
  return bubble.chips.map((b) => b.name);
}

test("two overlapping chips become one icon at their middle and a bubble to its right", () => {
  const [bubble, ...others] = mergeChips({
    chips: [busChip("A", 100, 100), busChip("B", 120, 110)],
    area: MAP_AREA,
    spacing: SPACING,
  });

  expect(others).toEqual([]);
  expect(bubble && names(bubble)).toEqual(["A", "B"]);
  expect(bubble?.icon).toEqual({ left: 97, top: 92, right: 123, bottom: 118 });
  expect(bubble?.box).toEqual({ left: 127, top: 69, right: 223, bottom: 141 });
  expect(bubble?.rows).toBe(2);
});

test("a one-row bubble lines its chips up beside a mark of its own size and gap", () => {
  const [bubble] = mergeChips({
    chips: [busChip("A", 100, 100), busChip("B", 120, 110)],
    area: MAP_AREA,
    spacing: SPACING,
    oneRow: true,
    mark: { across: 14, gap: 12 },
  });

  expect(bubble?.icon).toEqual({ left: 103, top: 98, right: 117, bottom: 112 });
  expect(bubble?.box).toEqual({ left: 129, top: 84, right: 309, bottom: 126 });
  expect(bubble?.rows).toBe(1);
});

test("a chip under a bubble but clear of its chips stays a chip", () => {
  const bubbles = mergeChips({
    chips: [
      busChip("A", 100, 100),
      busChip("B", 120, 100),
      busChip("C", 200, 130),
    ],
    area: MAP_AREA,
    spacing: SPACING,
  });

  expect(bubbles.map(names)).toEqual([["A", "B"]]);
});

test("chips that overlap one by one merge into one bubble", () => {
  const bubbles = mergeChips({
    chips: [
      busChip("A", 100, 100),
      busChip("B", 170, 100),
      busChip("C", 240, 100),
    ],
    area: MAP_AREA,
    spacing: SPACING,
  });

  expect(bubbles.map(names)).toEqual([["A", "B", "C"]]);
});

test("a chip clear of every bubble stays a chip", () => {
  const bubbles = mergeChips({
    chips: [
      busChip("A", 100, 100),
      busChip("B", 120, 100),
      busChip("C", 400, 100),
    ],
    area: MAP_AREA,
    spacing: SPACING,
  });

  expect(bubbles.map(names)).toEqual([["A", "B"]]);
});

test("a bubble with no room to the right of its icon sits to its left", () => {
  const [bubble] = mergeChips({
    chips: [busChip("A", 900, 100), busChip("B", 920, 100)],
    area: MAP_AREA,
    spacing: SPACING,
  });

  expect(bubble?.icon.left).toBe(897);
  expect(bubble?.box.right).toBe(893);
});

test("a one-row bubble too wide for either side of its icon is cut to the roomier side", () => {
  const [bubble] = mergeChips({
    chips: [busChip("A", 100, 100), busChip("B", 110, 100)],
    area: { ...MAP_AREA, right: 260 },
    spacing: SPACING,
    oneRow: true,
    mark: { across: 14, gap: 12 },
  });

  expect(bubble?.icon).toMatchObject({ left: 98, right: 112 });
  expect(bubble?.box).toMatchObject({ left: 124, right: 260 });
  expect(bubble?.cut).toBe(true);
});

test("a bubble taller than the free map height wraps into columns", () => {
  const [bubble] = mergeChips({
    chips: [
      busChip("A", 100, 100),
      busChip("B", 101, 100),
      busChip("C", 102, 100),
    ],
    area: { ...MAP_AREA, bottom: 80 },
    spacing: SPACING,
  });

  expect(bubble?.rows).toBe(2);
  expect(bubble?.box).toEqual({ left: 118, top: 8, right: 298, bottom: 80 });
});

test.each([
  { where: "10 px apart", second: 110, zoom: 17 },
  { where: "on the same spot", second: 100, zoom: 19 },
])("chips $where separate at zoom $zoom", ({ second, zoom }) => {
  const chips = [busChip("A", 100, 100), busChip("B", second, 100)];

  expect(separatingZoom({ chips, zoom: 13.5, maxZoom: 19 })).toBe(zoom);
});

test("each route takes the next of five colours, cycling past the fifth", () => {
  const groups = ["1", "5068", "265", "1", "9023", "T105", "102", "5068", "2"];
  const colours = routeColours(groups);

  expect(groups.map((g) => colours[g])).toEqual([
    "is-r1",
    "is-r2",
    "is-r3",
    "is-r1",
    "is-r4",
    "is-r5",
    "is-r1",
    "is-r2",
    "is-r2",
  ]);
});

function on(
  plate: string,
  afterStop: number | null,
  positionAgeS = 0,
): Vehicle {
  const position = { lon: 121 + (afterStop ?? -1), lat: 24.9 };
  return { ...vehicle(plate, positionAgeS), afterStop, position };
}

function stop(stopId: string): Direction["stops"][number] {
  return {
    stopId,
    name: stopId,
    position: { lon: 121.22, lat: 24.95 },
    eta: { kind: "minutes", value: 3 },
    vehiclePlate: null,
    check: { kind: "noVehicle" },
  };
}

const line: Direction = {
  ...go,
  stops: ["s0", "s1", "s2", "s3", "s4"].map(stop),
  vehicles: [
    on("past", 3),
    on("far", 0),
    on("near", 2),
    on("lost", null),
    on("next", 1),
  ],
};

test("a route opened from a Stop centres that Stop and frames the two nearest buses before it", () => {
  const from: Direction = {
    ...line,
    stops: line.stops.map((s) =>
      s.stopId === "s3" ? { ...s, position: { lon: 124, lat: 25 } } : s,
    ),
  };

  const map = routeShape({ direction: from, lines, here: "s3" });

  expect([map.bounds, map.whole]).toEqual([
    [
      [122, 24.9],
      [126, 25.1],
    ],
    [
      [121.22, 24.95],
      [121.32, 24.99],
    ],
  ]);
  expect(map.closer).toEqual([
    [
      [123, 24.9],
      [125, 25.1],
    ],
    [
      [124, 25],
      [124, 25],
    ],
  ]);
});

test("the Map shows the two buses nearest before a StationFavorite, in its colour", () => {
  const buses = approachingBuses({
    direction: line,
    stopId: "s3",
    routeNo: "1",
    colour: "is-r2",
    elapsedS: 0,
  });

  expect(buses.map((b) => [b.at.lon, b.chip, b.colour])).toEqual([
    [123, "1", "is-r2"],
    [122, "1", "is-r2"],
  ]);
});

test("a bus whose position is over 60 s old is drawn grey, not in its colour", () => {
  const aging: Direction = { ...line, vehicles: [on("near", 2, 61)] };

  const [bus] = approachingBuses({
    direction: aging,
    stopId: "s3",
    routeNo: "1",
    colour: "is-r2",
    elapsedS: 0,
  });

  expect([bus?.old, bus?.colour]).toEqual([true, null]);
});

test("a bus already past the StationFavorite or with a stale position is left off", () => {
  const stale: Direction = {
    ...line,
    vehicles: [on("near", 2, 301), on("next", 1, 0), on("past", 3, 0)],
  };

  const buses = approachingBuses({
    direction: stale,
    stopId: "s3",
    routeNo: "1",
    colour: "is-r1",
    elapsedS: 0,
  });

  expect(buses.map((b) => b.at.lon)).toEqual([122]);
  expect(
    approachingBuses({
      direction: line,
      stopId: "s0",
      routeNo: "1",
      colour: "is-r1",
      elapsedS: 0,
    }),
  ).toEqual([]);
});
