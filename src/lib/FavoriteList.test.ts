import { cleanup, fireEvent, render, screen } from "@testing-library/svelte";
import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type {
  Check,
  Evidence,
  StationFavorite,
  FavoriteRow,
  FavoriteStation,
  Route,
  RouteFavorite,
  Vehicle,
} from "./bindings/ipc";
import FavoriteList from "./FavoriteList.svelte";
import type { Rider } from "./location";
import type { RouteMap } from "./routeMap";

const SAVED: StationFavorite[] = [
  {
    station: "4856",
    stationName: "東山里",
    at: { lat: 24.97, lon: 121.26 },
    routeGroup: "LHY30101,LHY30102",
    routeNo: "1",
    directions: [],
  },
  {
    station: "7036",
    stationName: "桃園公車站",
    at: { lat: 24.9893, lon: 121.3155 },
    routeGroup: "LHY15601",
    routeNo: "156",
    directions: [],
  },
];

function row(
  routeId: string,
  letter: string | null,
  destination: string,
  eta: FavoriteRow["eta"],
): FavoriteRow {
  return {
    routeId,
    routeGroup: "LHY30101,LHY30102",
    routeNo: "1",
    destination,
    stopId: `${routeId}-stop`,
    letter,
    eta,
    tripChangesKnown: true,
  };
}

const TIMES: FavoriteStation[] = [
  {
    stopId: "4856",
    name: "東山里",
    at: { lat: 24.97, lon: 121.26 },
    rows: [
      row("LHY30101", "A", "中壢分局", { kind: "minutes", value: 6 }),
      row("LHY30102", "B", "桃園", { kind: "minutes", value: 12 }),
    ],
    missing: [],
  },
  {
    stopId: "7036",
    name: "桃園公車站",
    at: { lat: 24.9893, lon: 121.3155 },
    rows: [],
    missing: [{ routeGroup: "LHY15601", routeNo: "156" }],
  },
];

function route1(check: Check): Route {
  return {
    number: "1",
    name: "中壢 - 桃園",
    directions: [
      {
        routeId: "LHY30102",
        destination: "桃園",
        stops: [
          {
            stopId: "LHY30102-stop",
            name: "東山里",
            position: { lat: 24.97, lon: 121.26 },
            eta: { kind: "minutes", value: 12 },
            vehiclePlate: null,
            check,
          },
        ],
        vehicles: [],
      },
    ],
    ageS: 0,
  };
}

let routeAnswer: Promise<Route>;
let unlisted: Promise<string[]>;
let unlistedAsked: unknown[] = [];

const BACKED: Evidence = {
  check: { kind: "backed", slip: null, stalledMinutes: null },
  vehicle: {
    plate: "EAL-0573",
    position: { lat: 24.96, lon: 121.24 },
    positionAgeS: 9,
    speedKmh: 18.2,
    accessible: false,
    passed: { name: "桃園公車站", stopsAway: 5 },
  },
  history: [],
  ageS: 0,
};

let evidenceAsked: unknown[] = [];

beforeEach(() => {
  routeAnswer = new Promise(() => {});
  unlisted = Promise.resolve([]);
  unlistedAsked = [];
  evidenceAsked = [];
  mockIPC((cmd, args) => {
    if (cmd === "favorite_times") return { stations: TIMES, ageS: 0 };
    if (cmd === "check_route") return routeAnswer;
    if (cmd === "route_line") return [];
    if (cmd === "unlisted_routes") {
      unlistedAsked.push(args);
      return unlisted;
    }
    if (cmd === "evidence") {
      evidenceAsked.push(args);
      return BACKED;
    }
    return undefined;
  });
});
afterEach(() => {
  cleanup();
  clearMocks();
});

const NOWHERE: Rider = { kind: "none" };

function show(props: Partial<Record<string, unknown>> = {}) {
  return render(FavoriteList, {
    favorites: { stations: SAVED, routes: [] },
    rider: NOWHERE,
    onopen: () => {},
    onroute: () => {},
    onremove: () => {},
    onopenroute: () => {},
    onremoveroute: () => {},
    isRouteStarred: () => true,
    onnearby: () => {},
    isStarred: () => true,
    onstar: () => {},
    ...props,
  });
}

function listed(container: HTMLElement): string[] {
  return [...container.querySelectorAll(".tb-section, .tb-row")].map(
    (el) => el.textContent?.replace(/\s+/g, " ").trim() ?? "",
  );
}

test("lists each Station in the order added, rows in time order with Pole letters", async () => {
  const { container } = show();

  await screen.findByText("東山里");
  expect(listed(container)).toEqual([
    "東山里",
    "1 A 往 中壢分局 6 分",
    "1 B 往 桃園 12 分",
    "桃園公車站",
    "156 這站找不到 156，可能已改線 移除",
  ]);
  const stars = screen.getAllByRole("button", { name: "從最愛移除 1" });
  expect(stars).toHaveLength(2);
});

test("a row's star hands its direction to onstar", async () => {
  const onstar = vi.fn();
  show({ onstar, isStarred: () => false });

  const stars = await screen.findAllByRole("button", { name: "把 1 加入最愛" });
  const toTaoyuan = stars[1];
  if (!toTaoyuan) throw new Error("two stars for route 1");
  await fireEvent.click(toTaoyuan);

  expect(onstar).toHaveBeenCalledWith(
    expect.objectContaining({
      routeGroup: "LHY30101,LHY30102",
      routeId: "LHY30102",
      stopId: "LHY30102-stop",
    }),
  );
});

function approaching(plate: string, afterStop: number): Vehicle {
  return {
    plate,
    position: { lat: 24.95, lon: 121.2 + afterStop / 100 },
    gpsTime: "2026-12-10T08:40:03Z",
    positionAgeS: 5,
    afterStop,
    speedKmh: 20,
    accessible: false,
  };
}

test("each route's label and its nearest buses on the Map share a colour", async () => {
  const checked = route1({ kind: "noVehicle" });
  const [toTaoyuan] = checked.directions;
  const favorite = toTaoyuan?.stops[0];
  if (!toTaoyuan || !favorite) throw new Error("route 1 stops at 東山里");
  const earlier = { ...favorite, stopId: "earlier" };
  checked.directions = [
    {
      ...toTaoyuan,
      stops: [earlier, earlier, earlier, favorite],
      vehicles: [approaching("FAR", 0), approaching("NEAR", 2)],
    },
  ];
  routeAnswer = Promise.resolve(checked);
  const seen: { bus: RouteMap | null } = { bus: null };
  const { container } = render(FavoriteList, {
    favorites: { stations: [...SAVED].reverse(), routes: [] },
    rider: NOWHERE,
    onopen: () => {},
    onroute: () => {},
    onremove: () => {},
    onopenroute: () => {},
    onremoveroute: () => {},
    isRouteStarred: () => true,
    onnearby: () => {},
    isStarred: () => true,
    onstar: () => {},
    get bus() {
      return seen.bus;
    },
    set bus(next: RouteMap | null) {
      seen.bus = next;
    },
  });

  await screen.findByText("東山里");
  const pills = [...container.querySelectorAll(".tb-row .tb-pill")];
  expect(pills.map((p) => [p.textContent?.trim(), p.className])).toEqual([
    ["1", expect.stringContaining("is-r2")],
    ["1", expect.stringContaining("is-r2")],
    ["156", expect.not.stringContaining("is-r")],
  ]);
  await vi.waitFor(() => expect(seen.bus?.buses).toHaveLength(2));
  expect(seen.bus?.buses.map((b) => [b.chip, b.colour, b.at.lon])).toEqual([
    ["1", "is-r2", 121.22],
    ["1", "is-r2", 121.2],
  ]);
  expect(seen.bus?.bounds).toEqual([
    [121.2, 24.95],
    [121.3155, 24.9893],
  ]);
});

test("Stations sort by distance when the location is known", async () => {
  const atBusStation: Rider = {
    kind: "found",
    at: { lat: 24.9893, lon: 121.3155 },
    accuracy: 10,
  };
  const { container } = show({ rider: atBusStation });

  await screen.findByText("東山里");
  const headers = [...container.querySelectorAll(".tb-section")].map((h) =>
    h.textContent?.replace(/\s+/g, " ").trim(),
  );
  expect(headers).toEqual(["桃園公車站 0 公尺", "東山里 6.0 公里"]);
});

test("a row shows what checking it against the buses found", async () => {
  routeAnswer = Promise.resolve(route1({ kind: "noVehicle" }));
  const { container } = show();

  await screen.findByText("沒有車在路上");
  expect(listed(container)[2]).toBe("1 B 往 桃園 沒有車在路上 12 分 網站預估");
});

test("tapping a row opens it in place, with its bus for the map", async () => {
  const onopen = vi.fn();
  const seen: { bus: RouteMap | null } = { bus: null };
  const { container } = render(FavoriteList, {
    favorites: { stations: SAVED, routes: [] },
    rider: NOWHERE,
    onopen,
    onroute: () => {},
    onremove: () => {},
    onopenroute: () => {},
    onremoveroute: () => {},
    isRouteStarred: () => true,
    onnearby: () => {},
    isStarred: () => true,
    onstar: () => {},
    get bus() {
      return seen.bus;
    },
    set bus(next) {
      seen.bus = next;
    },
  });
  const opener = await screen.findByRole("button", { name: "6 分，看證據" });

  await fireEvent.click(opener);

  expect(await screen.findByText("EAL-0573")).toBeTruthy();
  expect(opener.getAttribute("aria-expanded")).toBe("true");
  expect(evidenceAsked).toEqual([
    {
      group: "LHY30101,LHY30102",
      direction: { routeId: "LHY30101" },
      stopId: "LHY30101-stop",
      priority: "tap",
      id: expect.any(Number),
    },
  ]);
  expect(seen.bus?.buses.map((b) => b.chip)).toEqual(["1 · EAL-0573"]);
  expect(onopen).not.toHaveBeenCalled();

  await fireEvent.click(opener);

  expect(container.querySelector(".tb-evidence")).toBeNull();
  expect(seen.bus?.row).toBe("favorites");
});

test("an open row hands the Map a new bus only when it turns grey, its age still counts up", async () => {
  vi.useFakeTimers();
  const backed = BACKED.vehicle;
  if (!backed) throw new Error("BACKED has a vehicle");
  mockIPC((cmd) => {
    if (cmd === "favorite_times") return { stations: TIMES, ageS: 0 };
    if (cmd === "check_route") return routeAnswer;
    if (cmd === "route_line") return [];
    if (cmd === "evidence") {
      return { ...BACKED, vehicle: { ...backed, positionAgeS: 55 } };
    }
    return undefined;
  });
  const handed: (RouteMap | null)[] = [];
  render(FavoriteList, {
    favorites: { stations: SAVED, routes: [] },
    rider: NOWHERE,
    onopen: () => {},
    onroute: () => {},
    onremove: () => {},
    onopenroute: () => {},
    onremoveroute: () => {},
    isRouteStarred: () => true,
    onnearby: () => {},
    isStarred: () => true,
    onstar: () => {},
    get bus() {
      return handed.at(-1) ?? null;
    },
    set bus(next) {
      handed.push(next);
    },
  });
  await vi.advanceTimersByTimeAsync(0);
  await fireEvent.click(screen.getByRole("button", { name: "6 分，看證據" }));
  await vi.advanceTimersByTimeAsync(0);
  const opened = handed.length;

  await vi.advanceTimersByTimeAsync(10_000);

  expect(handed.slice(opened).map((m) => m?.buses.map((b) => b.old))).toEqual([
    [true],
  ]);
  expect(screen.getByText("位置 65 秒前")).toBeTruthy();
  vi.useRealTimers();
});

const ROUTE_2003: RouteFavorite = {
  routeGroup: "TYB20031,TYB20032",
  routeId: "TYB20031",
  routeNo: "2003",
  destinations: ["桃園區", "桃園市龜山區"],
};

test("lists Route Favorites in a 路線 section above the Station groups, with no ETA", async () => {
  const { container } = show({
    favorites: { stations: SAVED, routes: [ROUTE_2003] },
  });

  await screen.findByText("東山里");
  expect(listed(container).slice(0, 3)).toEqual([
    "路線",
    "2003 往 桃園區 · 往 桃園市龜山區 點開看全線到站時間",
    "東山里",
  ]);
  const star = screen.getByRole("button", { name: "從最愛移除 2003" });
  expect(star.getAttribute("aria-pressed")).toBe("true");
});

test("tapping a Route Favorite opens its Route; its star removes it instead", async () => {
  const onopenroute = vi.fn();
  const onremoveroute = vi.fn();
  show({
    favorites: { stations: [], routes: [ROUTE_2003] },
    onopenroute,
    onremoveroute,
  });

  const open = await screen.findByRole("link", { name: /^2003/ });
  const star = screen.getByRole("button", { name: "從最愛移除 2003" });
  expect(open.contains(star)).toBe(false);
  expect(star.closest("[role=button]")).toBeNull();
  await fireEvent.click(open);
  expect(onopenroute).toHaveBeenCalledWith(ROUTE_2003);

  await fireEvent.click(
    screen.getByRole("button", { name: "從最愛移除 2003" }),
  );
  expect(onremoveroute).toHaveBeenCalledWith(ROUTE_2003);
  expect(onopenroute).toHaveBeenCalledOnce();
});

test("a Route Favorite's star empties at once while its removal is in flight", () => {
  show({
    favorites: { stations: [], routes: [ROUTE_2003] },
    isRouteStarred: () => false,
  });

  const star = screen.getByRole("button", { name: "把 2003 加入最愛" });
  expect(star.getAttribute("aria-pressed")).toBe("false");
});

test("a Route Favorite the site no longer lists offers 移除 in its place", async () => {
  unlisted = Promise.resolve([ROUTE_2003.routeGroup]);
  const onremoveroute = vi.fn();
  const { container } = show({
    favorites: { stations: [], routes: [ROUTE_2003] },
    onremoveroute,
  });

  await fireEvent.click(await screen.findByRole("button", { name: "移除" }));

  expect(listed(container)).toEqual([
    "路線",
    "2003 找不到 2003，可能已改線 移除",
  ]);
  expect(onremoveroute).toHaveBeenCalledWith(ROUTE_2003);
  expect(unlistedAsked).toEqual([{ groups: [ROUTE_2003.routeGroup] }]);
});

test("a Route Favorite missing from the kept route list stays listed while the site lists it", async () => {
  unlisted = Promise.resolve([]);
  show({ favorites: { stations: [], routes: [ROUTE_2003] } });

  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(screen.getByRole("link", { name: /^2003/ })).toBeTruthy();
  expect(screen.queryByRole("button", { name: "移除" })).toBeNull();
});

test("a failed check for a lost Route Favorite is asked again, then no more", async () => {
  vi.useFakeTimers();
  unlisted = Promise.reject({ kind: "offline", message: "沒有網路連線" });
  show({ favorites: { stations: [], routes: [ROUTE_2003] } });
  await vi.advanceTimersByTimeAsync(0);
  unlisted = Promise.resolve([ROUTE_2003.routeGroup]);

  await vi.advanceTimersByTimeAsync(20_000);

  expect(screen.getByRole("button", { name: "移除" })).toBeTruthy();
  await vi.advanceTimersByTimeAsync(600_000);
  expect(unlistedAsked).toHaveLength(2);
  vi.useRealTimers();
});

test("a Route Favorite stays listed when the route list cannot be read", async () => {
  unlisted = Promise.reject(new Error("offline"));
  show({ favorites: { stations: [], routes: [ROUTE_2003] } });

  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(screen.getByRole("link", { name: /^2003/ })).toBeTruthy();
  expect(screen.queryByRole("button", { name: "移除" })).toBeNull();
});

test("a rider with only Route Favorites sees them, not the empty tab", () => {
  show({ favorites: { stations: [], routes: [ROUTE_2003] } });

  expect(screen.queryByRole("heading", { name: "還沒有最愛" })).toBeNull();
  expect(screen.getByText("點開看全線到站時間")).toBeTruthy();
});

test("移除 removes the Favorite the site no longer finds", async () => {
  const onremove = vi.fn();
  show({ onremove });

  await fireEvent.click(await screen.findByRole("button", { name: "移除" }));

  expect(onremove).toHaveBeenCalledWith({
    station: "7036",
    routeGroup: "LHY15601",
  });
});

test("removing the last Station Favorite drops its Station and the ETA status at once; the 路線 section stays", async () => {
  const view = show({ favorites: { stations: SAVED, routes: [ROUTE_2003] } });
  await screen.findByText("東山里");

  await view.rerender({ favorites: { stations: [], routes: [ROUTE_2003] } });

  expect(listed(view.container)).toEqual([
    "路線",
    "2003 往 桃園區 · 往 桃園市龜山區 點開看全線到站時間",
  ]);
  expect(view.container.querySelector(".tb-status")).toBeNull();
});

test("a Station drops at once when its last Favorite goes, before the next answer", async () => {
  let answers = 0;
  mockIPC((cmd) => {
    if (cmd !== "favorite_times") return undefined;
    answers += 1;
    return answers === 1 ? { stations: TIMES, ageS: 0 } : new Promise(() => {});
  });
  const view = show();
  await screen.findByText("桃園公車站");

  await view.rerender({
    favorites: { stations: SAVED.slice(0, 1), routes: [] },
  });

  expect(listed(view.container)).toEqual([
    "東山里",
    "1 A 往 中壢分局 6 分",
    "1 B 往 桃園 12 分",
  ]);
});

test("tapping a Station header opens the Station", async () => {
  const onopen = vi.fn();
  show({ onopen });

  await fireEvent.click(await screen.findByText("東山里"));

  expect(onopen).toHaveBeenCalledWith("4856");
});

test("an empty 最愛 tab explains how to add one and offers 看附近站牌", async () => {
  const onnearby = vi.fn();
  show({ favorites: { stations: [], routes: [] }, onnearby });

  expect(screen.getByRole("heading", { name: "還沒有最愛" })).toBeTruthy();
  expect(
    screen.getByText(
      "在車站的路線旁按星號，只存那個方向；在路線頁上方按星號，存整條路線。",
    ),
  ).toBeTruthy();
  await fireEvent.click(screen.getByRole("button", { name: "看附近站牌" }));

  expect(onnearby).toHaveBeenCalledOnce();
});

describe("an open row and the next answer", () => {
  const GONE: FavoriteStation[] = TIMES.map((station) => ({
    ...station,
    rows: station.rows.filter((r) => r.routeId !== "LHY30101"),
  }));
  let answer: FavoriteStation[] = TIMES;
  let seen: RouteMap | null = null;

  beforeEach(() => {
    vi.useFakeTimers();
    answer = TIMES;
    seen = null;
    mockIPC((cmd, args) => {
      if (cmd === "favorite_times") return { stations: answer, ageS: 0 };
      if (cmd === "check_route") return routeAnswer;
      if (cmd === "route_line") return [];
      if (cmd === "unlisted_routes") return unlisted;
      if (cmd === "evidence") {
        evidenceAsked.push(args);
        return BACKED;
      }
      return undefined;
    });
  });
  afterEach(() => vi.useRealTimers());

  async function openThenRefresh(next: FavoriteStation[]) {
    const view = render(FavoriteList, {
      favorites: { stations: SAVED, routes: [] },
      rider: NOWHERE,
      onopen: () => {},
      onroute: () => {},
      onremove: () => {},
      onopenroute: () => {},
      onremoveroute: () => {},
      isRouteStarred: () => true,
      onnearby: () => {},
      isStarred: () => true,
      onstar: () => {},
      get bus() {
        return seen;
      },
      set bus(next: RouteMap | null) {
        seen = next;
      },
    });
    await vi.advanceTimersByTimeAsync(0);
    await fireEvent.click(screen.getByRole("button", { name: "6 分，看證據" }));
    await vi.advanceTimersByTimeAsync(0);
    answer = next;
    await vi.advanceTimersByTimeAsync(20_000);
    return view;
  }

  test("closes when its row leaves the answer", async () => {
    await openThenRefresh(GONE);
    await vi.advanceTimersByTimeAsync(120_000);

    expect(screen.queryByText("EAL-0573")).toBeNull();
    expect(seen?.row).toBe("favorites");
    expect(evidenceAsked.length).toBe(1);
  });

  test("closes and hands the Map nothing when its Station's last Favorite goes", async () => {
    const view = await openThenRefresh(TIMES);

    await view.rerender({ favorites: { stations: [], routes: [ROUTE_2003] } });

    expect(screen.queryByText("EAL-0573")).toBeNull();
    expect(seen).toBeNull();
  });

  test("stays open while its row stays in the answer", async () => {
    await openThenRefresh(TIMES);

    expect(screen.getByText("EAL-0573")).toBeTruthy();
    expect(seen?.buses.map((b) => b.chip)).toEqual(["1 · EAL-0573"]);
  });
});
