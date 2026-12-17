import { cleanup, fireEvent, render, screen } from "@testing-library/svelte";
import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import {
  afterEach,
  beforeEach,
  expect,
  onTestFinished,
  test,
  vi,
} from "vitest";
import type {
  Check,
  Direction,
  Route,
  RouteStop,
  Timetable,
  Vehicle,
} from "./bindings/ipc";
import golden from "../../src-tauri/golden/timetable_1.json";
import { flushSync } from "svelte";
import { LiveAnswer } from "./liveAnswer.svelte";
import { LiveTimetable } from "./liveTimetable.svelte";
import { deferred } from "./deferred";
import {
  drawnRoute,
  liveRouteMap,
  type DrawnRoute,
} from "./liveRouteMap.svelte";
import RouteView, { type RouteTarget } from "./RouteView.svelte";
import { NO_TIMETABLE } from "./TimesRow.svelte";
import { routeShape, type RouteMap } from "./routeMap";

const BACKED: Check = { kind: "backed", slip: null, stalledMinutes: null };

function stop(
  name: string,
  eta: RouteStop["eta"],
  vehiclePlate: string | null = null,
  check: Check = BACKED,
): RouteStop {
  return {
    stopId: name,
    name,
    position: { lon: 121.2, lat: 24.9 },
    eta,
    vehiclePlate,
    check,
  };
}

function bus(plate: string, positionAgeS: number, afterStop: number): Vehicle {
  return {
    plate,
    position: { lon: 121.2, lat: 24.9 },
    gpsTime: "2026-12-10T08:40:03Z",
    positionAgeS,
    afterStop,
    speedKmh: 18,
    accessible: false,
  };
}

const go: Direction = {
  routeId: "LHY30101",
  destination: "桃園巨蛋",
  stops: [
    stop("中原", { kind: "scheduled", hour: 16, minute: 42 }),
    stop("中壢工業區", { kind: "arriving" }, "EAL-0565"),
    stop("內壢國中", { kind: "minutes", value: 3 }, "EAL-0565"),
    stop("自立新村", { kind: "minutes", value: 5 }, "EAL-0565"),
    stop("日月光公司", { kind: "minutes", value: 2 }, "698-U7"),
  ],
  vehicles: [bus("EAL-0565", 10, 0), bus("698-U7", 120, 3)],
};

const back: Direction = {
  routeId: "LHY30102",
  destination: "中壢分局",
  stops: [stop("桃園巨蛋", { kind: "minutes", value: 7 })],
  vehicles: [],
};

const route: Route = {
  number: "1",
  name: "中壢 - 桃園",
  directions: [go, back],
  ageS: 0,
};

const target = {
  routeGroup: "LHY30101,LHY30102",
  routeId: "LHY30101",
  routeNo: "1",
  backTo: "東山里",
};

function show(t: RouteTarget = target) {
  return render(RouteView, {
    props: {
      target: t,
      live: new LiveAnswer<Route>(),
      week: new LiveTimetable(),
    },
  });
}

const week: Timetable = golden;
let routeCalls = 0;
let served: Route = route;
let timetableAsks: unknown[] = [];

beforeEach(() => {
  routeCalls = 0;
  served = route;
  timetableAsks = [];
  mockIPC((cmd, args) => {
    if (cmd === "route") {
      routeCalls += 1;
      expect(args).toMatchObject({ group: "LHY30101,LHY30102" });
      return served;
    }
    if (cmd === "timetable") {
      timetableAsks.push(args);
      return week;
    }
    return cmd === "route_line" ? [] : undefined;
  });
});
afterEach(() => {
  cleanup();
  clearMocks();
  vi.useRealTimers();
});

function listed(container: HTMLElement): string[] {
  return [...container.querySelectorAll(".tb-row.stop, .tb-busline")].map(
    (el) => el.textContent?.replace(/\s+/g, " ").trim() ?? "",
  );
}

test("lists the Stops of the tapped Direction with buses between them", async () => {
  const { container } = show();

  await screen.findByText("中原");
  expect(listed(container)).toEqual([
    "中原 16:42 班表．尚未發車",
    "EAL-0565 · 位置 10 秒前",
    "中壢工業區 即將進站",
    "內壢國中 3 分",
    "自立新村 5 分",
    "698-U7 · 位置 2 分鐘前",
    "日月光公司 2 分 位置 2 分鐘前",
  ]);
});

test("rows say what comparing them with the buses found", async () => {
  served = {
    ...route,
    directions: [
      {
        ...go,
        stops: [
          stop("中壢工業區", { kind: "minutes", value: 8 }, null, {
            kind: "noVehicle",
          }),
          stop("內壢國中", { kind: "minutes", value: 12 }, "EAL-0565", {
            kind: "backed",
            slip: { times: 2, minutes: 5 },
            stalledMinutes: 4,
          }),
        ],
        vehicles: [bus("EAL-0565", 10, 0)],
      },
    ],
  };
  const { container } = show();
  await screen.findByText("中壢工業區");

  expect(listed(container)).toEqual([
    "中壢工業區 沒有車在路上 8 分 網站預估",
    "EAL-0565 · 位置 10 秒前",
    "內壢國中 已延後 2 次，共 +5 分 車輛 4 分鐘沒有移動 12 分",
  ]);
});

test("Stops the site gives the first-stop departure say 首站發車, as on route 1816 at 22:26", async () => {
  const sched = (minute: number) =>
    ({ kind: "scheduled", hour: 22, minute }) as const;
  const firstStop = { kind: "firstStop", hour: 22, minute: 30 } as const;
  const noVehicle: Check = { kind: "noVehicle" };
  served = {
    ...route,
    directions: [
      {
        ...go,
        stops: [
          stop("國光客運桃園停車場", sched(30), null, noVehicle),
          stop("建國路", sched(31), null, noVehicle),
          stop("桃園站(國光)", sched(34), null, noVehicle),
          stop("民生成功路口", firstStop, null, noVehicle),
          stop("成功路口", firstStop, null, noVehicle),
        ],
        vehicles: [],
      },
    ],
  };
  const { container } = show();
  await screen.findByText("成功路口");

  expect(listed(container)).toEqual([
    "國光客運桃園停車場 22:30 班表．尚未發車",
    "建國路 22:31 班表．尚未發車",
    "桃園站(國光) 22:34 班表．尚未發車",
    "民生成功路口 22:30 首站發車",
    "成功路口 22:30 首站發車",
  ]);
});

test("a bus whose position is over 60 s old is grey, and so is its ETA", async () => {
  const { container } = show();
  await screen.findByText("日月光公司");

  const buses = [...container.querySelectorAll(".tb-busline .tb-bus")];
  expect(buses.map((b) => b.classList.contains("is-old"))).toEqual([
    false,
    true,
  ]);
  const etas = [...container.querySelectorAll(".tb-eta")];
  expect(etas.map((e) => e.className.replace(/\s*svelte-\w+/g, ""))).toEqual([
    "tb-eta is-sched",
    "tb-eta is-live",
    "tb-eta is-live",
    "tb-eta is-live",
    "tb-eta is-stale",
  ]);
});

test("opens on the Direction the rider tapped", async () => {
  const { container } = show({ ...target, routeId: "LHY30102" });

  await screen.findByText("桃園巨蛋");
  expect(listed(container)).toEqual(["桃園巨蛋 7 分"]);
});

test("fills the LiveAnswer it is given, which outlives the view", async () => {
  const live = new LiveAnswer<Route>();
  const view = render(RouteView, {
    props: { target, live, week: new LiveTimetable() },
  });
  await screen.findByText("中原");

  view.unmount();

  expect(live.answer).toEqual(route);
});

test("the Stop the rider came from is marked in the list", async () => {
  const { container } = show({ ...target, fromStop: "內壢國中" });
  await screen.findByRole("button", { name: /^內壢國中/ });

  const here = [...container.querySelectorAll(".tb-row.is-here")];
  expect(here.map((r) => r.textContent?.replace(/\s+/g, " ").trim())).toEqual([
    "內壢國中 你點進來的站 3 分",
  ]);
  const dots = [...container.querySelectorAll(".tb-stopdot.is-here")];
  expect(dots).toHaveLength(1);
});

test("no Stop is marked when the route was not opened from a Stop", async () => {
  const { container } = show();
  await screen.findByText("內壢國中");

  expect(container.querySelector(".is-here")).toBeNull();
  expect(screen.queryByText("你點進來的站")).toBeNull();
});

test("switching Direction shows it without fetching the route again", async () => {
  const props = $state({
    target,
    live: new LiveAnswer<Route>(),
    week: new LiveTimetable(),
  });
  const { container } = render(RouteView, { props });
  await screen.findByText("中原");

  props.target = { ...target, routeId: "LHY30102" };
  flushSync();

  expect(listed(container)).toEqual(["桃園巨蛋 7 分"]);
  expect(routeCalls).toBe(1);
});

const turnOut: Direction = {
  ...go,
  leg: "out",
  destination: "自立新村",
  stops: go.stops.slice(0, 4),
};

const turnBack: Direction = {
  routeId: "LHY30101",
  leg: "back",
  destination: "中原",
  stops: [
    stop("自立新村", { kind: "minutes", value: 9 }),
    stop("內壢", { kind: "minutes", value: 12 }),
  ],
  vehicles: [],
};

const outAndBack: Route = { ...route, directions: [turnOut, turnBack] };

test("opens an out-and-back Route on the half the rider tapped", async () => {
  served = outAndBack;
  const { container } = show({ ...target, leg: "back" });

  await screen.findByText("內壢");
  expect(listed(container)).toEqual(["自立新村 9 分", "內壢 12 分"]);
});

test("a target saved without a leg opens the half that stops where it came from", async () => {
  served = outAndBack;
  const { container } = show({ ...target, fromStop: "內壢" });

  await screen.findByRole("button", { name: /^內壢/ });
  expect(listed(container)).toHaveLength(2);
});

test("the way back's timetable is the shared one, timed at the way out's start", async () => {
  served = outAndBack;
  const ontimetable = vi.fn();
  render(RouteView, {
    props: {
      target: { ...target, leg: "back" },
      live: new LiveAnswer<Route>(),
      week: new LiveTimetable(),
      ontimetable,
    },
  });

  await fireEvent.click(await screen.findByRole("button", { name: /時刻表/ }));

  expect(ontimetable).toHaveBeenCalledWith({
    routeId: "LHY30101",
    origin: "中原",
    destination: "中原",
  });
});

test("refreshes the route every 20 s", async () => {
  vi.useFakeTimers();
  show();
  await vi.advanceTimersByTimeAsync(0);
  expect(routeCalls).toBe(1);

  await vi.advanceTimersByTimeAsync(19_999);
  expect(routeCalls).toBe(1);
  await vi.advanceTimersByTimeAsync(1);
  expect(routeCalls).toBe(2);
});

function mapsFrom(source: () => DrawnRoute | null): RouteMap[] {
  const handed: RouteMap[] = [];
  const stop = $effect.root(() => {
    const drawn = liveRouteMap(source);
    $effect(() => {
      if (drawn.current) handed.push(drawn.current);
    });
  });
  onTestFinished(stop);
  return handed;
}

function showWithMap(shownTarget: RouteTarget): RouteMap[] {
  const live = new LiveAnswer<Route>();
  const handed = mapsFrom(() => drawnRoute({ target: shownTarget, live }));
  render(RouteView, {
    props: { target: shownTarget, live, week: new LiveTimetable() },
  });
  return handed;
}

test("the Map gets a new route only when a bus turns grey, not each second", async () => {
  vi.useFakeTimers();
  served = {
    ...route,
    directions: [
      { ...go, vehicles: [bus("EAL-0565", 55, 0), bus("698-U7", 120, 3)] },
      back,
    ],
  };
  const handed = showWithMap(target);
  await vi.advanceTimersByTimeAsync(0);
  const first = handed.length;

  await vi.advanceTimersByTimeAsync(10_000);

  expect(handed.slice(first).map((m) => m.buses.map((b) => b.old))).toEqual([
    [true, true],
  ]);
});

test("the Map keeps the route's first frame while its buses move", async () => {
  vi.useFakeTimers();
  const handed = showWithMap({ ...target, fromStop: "日月光公司" });
  await vi.advanceTimersByTimeAsync(0);
  const moved = {
    ...bus("698-U7", 10, 3),
    position: { lon: 121.3, lat: 25 },
  };
  served = {
    ...route,
    directions: [{ ...go, vehicles: [bus("EAL-0565", 10, 0), moved] }, back],
  };

  await vi.advanceTimersByTimeAsync(20_000);

  const frames = handed.map((m) => JSON.stringify([m.bounds, m.closer]));
  expect(new Set(frames).size).toBe(1);
  expect(handed.at(-1)?.buses.map((b) => b.at.lon)).toEqual([121.2, 121.3]);
});

const spread: Direction = {
  ...go,
  stops: go.stops.map((s, i) => ({
    ...s,
    position: { lon: 121.2 + i / 100, lat: 24.9 },
  })),
  vehicles: [],
};

function drawnFrom(here: string, vehicles: Vehicle[] = []): DrawnRoute {
  return {
    group: target.routeGroup,
    direction: { ...spread, vehicles },
    here,
    vehicles,
    elapsedS: 0,
  };
}

function frameAt(drawn: DrawnRoute): unknown {
  if (!drawn.direction) throw new Error("no direction");
  return routeShape({ direction: drawn.direction, lines: [], here: drawn.here })
    .bounds;
}

test("the Map frames the new Stop when the same Direction reopens from another Stop", () => {
  let drawn = $state<DrawnRoute | null>(drawnFrom("中原"));
  const handed = mapsFrom(() => drawn);
  flushSync();

  drawn = null;
  flushSync();
  drawn = drawnFrom("日月光公司");
  flushSync();

  expect(handed.at(-1)?.bounds).toEqual(frameAt(drawnFrom("日月光公司")));
});

test("the Map frames the new Stop when the open Direction moves to another Stop", () => {
  let drawn = $state<DrawnRoute | null>(drawnFrom("中原"));
  const handed = mapsFrom(() => drawn);
  flushSync();

  drawn = drawnFrom("日月光公司");
  flushSync();

  expect(handed.at(-1)?.bounds).toEqual(frameAt(drawnFrom("日月光公司")));
});

test("the Map frames today's buses when a closed Route reopens from the same Stop", () => {
  const at = (lon: number): Vehicle => ({
    ...bus("EAL-0565", 10, 0),
    position: { lon, lat: 24.95 },
  });
  let drawn = $state<DrawnRoute | null>(drawnFrom("日月光公司", [at(121.1)]));
  const handed = mapsFrom(() => drawn);
  flushSync();

  drawn = null;
  flushSync();
  const reopened = drawnFrom("日月光公司", [at(121.15)]);
  drawn = reopened;
  flushSync();

  expect(handed.at(-1)?.bounds).toEqual(frameAt(reopened));
});

test("says updates failed after 60 s, and 立即更新 fetches at once", async () => {
  vi.useFakeTimers();
  let fail = false;
  mockIPC((cmd) => {
    if (cmd === "timetable") return week;
    if (cmd !== "route") return [];
    routeCalls += 1;
    const offline = { kind: "offline", message: "沒有網路連線" };
    return fail ? Promise.reject(offline) : route;
  });
  const { container } = show();
  await vi.advanceTimersByTimeAsync(0);
  fail = true;

  await vi.advanceTimersByTimeAsync(61_000);

  const bar = container.querySelector(".tb-status.is-failed");
  expect(bar?.textContent).toContain("更新失敗，顯示 61 秒前的資料");
  const calls = routeCalls;
  await fireEvent.click(screen.getByRole("button", { name: /立即更新$/ }));
  expect(routeCalls).toBe(calls + 1);
});

test("a Stop row has no star; tapping it picks that Stop", async () => {
  const onstop = vi.fn();
  render(RouteView, {
    props: {
      target,
      live: new LiveAnswer<Route>(),
      week: new LiveTimetable(),
      onstop,
    },
  });

  await fireEvent.click(
    await screen.findByRole("button", { name: /內壢國中/ }),
  );

  expect(onstop).toHaveBeenCalledWith(go.stops[2]);
  expect(screen.queryByRole("button", { name: /最愛/ })).toBeNull();
});

test("shows today's first and last bus of the shown Direction, asked once", async () => {
  vi.useFakeTimers({ toFake: ["Date", "setInterval", "setTimeout"] });
  vi.setSystemTime(new Date("2026-12-12T00:15:00Z"));
  show();
  await vi.advanceTimersByTimeAsync(20_000);

  const row = screen.getByRole("button", { name: /時刻表/ });
  expect(row.textContent).toContain("今天 首班 05:25 · 末班 22:30");
  expect(row.textContent).toContain("中原發車時間");
  expect(routeCalls).toBe(2);
  expect(timetableAsks).toEqual([
    { group: "LHY30101,LHY30102", date: "2026-12-12", priority: "tap" },
  ]);
});

test("asks for the new day's timetable once Taipei passes midnight", async () => {
  vi.useFakeTimers({ toFake: ["Date", "setInterval", "setTimeout"] });
  vi.setSystemTime(new Date("2026-12-12T15:50:00Z")); // Sat 23:50 in Taipei
  const sunday: Timetable["directions"][number]["days"] = [
    {
      weekday: 7,
      departures: [
        { hour: 6, minute: 0 },
        { hour: 21, minute: 0 },
      ],
    },
  ];
  mockIPC((cmd, args) => {
    if (cmd === "timetable") {
      timetableAsks.push(args);
      const saturday = args && "date" in args && args.date === "2026-12-12";
      if (saturday) return week;
      return { directions: [{ routeId: "LHY30101", days: sunday }] };
    }
    return cmd === "route" ? route : [];
  });
  show();
  await vi.advanceTimersByTimeAsync(0);
  const row = () => screen.getByRole("button", { name: /時刻表/ });
  expect(row().textContent).toContain("今天 首班 05:25 · 末班 22:30");

  await vi.advanceTimersByTimeAsync(20 * 60_000); // Sun 00:10 in Taipei

  expect(timetableAsks).toEqual([
    { group: "LHY30101,LHY30102", date: "2026-12-12", priority: "tap" },
    { group: "LHY30101,LHY30102", date: "2026-12-13", priority: "poll" },
  ]);
  expect(row().textContent).toContain("今天 首班 06:00 · 末班 21:00");
});

test("a new day on the device's clock alone asks no new timetable", async () => {
  vi.useFakeTimers({ toFake: ["Date", "setInterval", "setTimeout"] });
  vi.setSystemTime(new Date("2026-12-12T23:50:00Z")); // Sun 07:50 in Taipei
  show();

  await vi.advanceTimersByTimeAsync(20 * 60_000); // Sun 08:10 in Taipei

  expect(timetableAsks).toEqual([
    { group: "LHY30101,LHY30102", date: "2026-12-13", priority: "tap" },
  ]);
});

const offline = { kind: "offline", message: "沒有網路連線" };

function serveTimetable(answer: () => Promise<Timetable>): void {
  mockIPC((cmd, args) => {
    if (cmd === "timetable") {
      timetableAsks.push(args);
      return answer();
    }
    return cmd === "route" ? route : [];
  });
}

test("a timetable that failed to load is asked again 20 s later", async () => {
  vi.useFakeTimers({ toFake: ["Date", "setInterval", "setTimeout"] });
  let fail = true;
  serveTimetable(() =>
    fail ? Promise.reject(offline) : Promise.resolve(week),
  );
  show();
  await vi.advanceTimersByTimeAsync(0);
  expect(screen.getByText("時刻表沒有載入：沒有網路連線")).toBeTruthy();
  fail = false;

  await vi.advanceTimersByTimeAsync(20_000);

  const row = screen.getByRole("button", { name: /時刻表/ });
  expect(row.textContent).toContain("今天 首班 05:25 · 末班 22:30");
});

test("立即更新 asks again for a timetable that failed to load", async () => {
  vi.useFakeTimers({ toFake: ["Date", "setInterval", "setTimeout"] });
  let offline = true;
  let routeDown = false;
  mockIPC((cmd) => {
    const failure = { kind: "offline", message: "沒有網路連線" };
    if (cmd === "timetable") return offline ? Promise.reject(failure) : week;
    if (cmd !== "route") return [];
    return routeDown ? Promise.reject(failure) : route;
  });
  show();
  await vi.advanceTimersByTimeAsync(0);
  routeDown = true;
  await vi.advanceTimersByTimeAsync(61_000);
  expect(screen.getByText("時刻表沒有載入：沒有網路連線")).toBeTruthy();
  offline = false;
  routeDown = false;

  await fireEvent.click(screen.getByRole("button", { name: /立即更新$/ }));
  await vi.advanceTimersByTimeAsync(0);

  const row = screen.getByRole("button", { name: /時刻表/ });
  expect(row.textContent).toContain("今天 首班 05:25 · 末班 22:30");
});

test("再試一次 asks again for the failed timetable alone, once", async () => {
  vi.useFakeTimers({ toFake: ["Date", "setInterval", "setTimeout"] });
  let answer = (): Promise<Timetable> => Promise.reject(offline);
  mockIPC((cmd, args) => {
    if (cmd === "timetable") {
      timetableAsks.push(args);
      return answer();
    }
    if (cmd === "route") routeCalls += 1;
    return cmd === "route" ? route : [];
  });
  show();
  await vi.advanceTimersByTimeAsync(0);
  expect(screen.getByText("時刻表沒有載入：沒有網路連線")).toBeTruthy();
  const routesAsked = routeCalls;
  const later = deferred<Timetable>();
  answer = () => later.promise;

  const retry = screen.getByRole<HTMLButtonElement>("button", {
    name: "再試一次",
  });
  await fireEvent.click(retry);
  await fireEvent.click(retry);

  expect(retry.disabled).toBe(true);
  expect(timetableAsks).toHaveLength(2);
  later.resolve(week);
  await vi.advanceTimersByTimeAsync(0);
  const row = screen.getByRole("button", { name: /時刻表/ });
  expect(row.textContent).toContain("今天 首班 05:25 · 末班 22:30");
  expect(screen.queryByRole("button", { name: "再試一次" })).toBeNull();
  expect(timetableAsks).toHaveLength(2);
  expect(routeCalls).toBe(routesAsked);
});

test("a timetable two Taipei days old is not shown as one the site lacks", async () => {
  vi.useFakeTimers({ toFake: ["Date", "setInterval", "setTimeout"] });
  vi.setSystemTime(new Date("2026-12-12T15:59:30Z")); // Sat 23:59:30 in Taipei
  const later = deferred<Timetable>();
  serveTimetable(() =>
    timetableAsks.length === 1 ? Promise.resolve(week) : later.promise,
  );
  show();
  await vi.advanceTimersByTimeAsync(0);

  vi.setSystemTime(new Date("2026-12-14T16:00:05Z")); // Tue 00:00:05
  await vi.advanceTimersByTimeAsync(1_000);

  expect(screen.queryByText(NO_TIMETABLE)).toBeNull();
  expect(screen.queryByRole("button", { name: /時刻表/ })).toBeNull();
  later.resolve(week);
  await vi.advanceTimersByTimeAsync(20_000);
  expect(timetableAsks).toHaveLength(2);
  expect(screen.getByRole("button", { name: /時刻表/ })).toBeTruthy();
});

test("再試一次 asks at a tap's priority; retries on their own do not", async () => {
  vi.useFakeTimers({ toFake: ["Date", "setInterval", "setTimeout"] });
  serveTimetable(() => Promise.reject(offline));
  show();
  await vi.advanceTimersByTimeAsync(20_000);

  await fireEvent.click(screen.getByRole("button", { name: "再試一次" }));
  await vi.advanceTimersByTimeAsync(0);

  const priorities = timetableAsks.map(
    (a) => typeof a === "object" && a && "priority" in a && a.priority,
  );
  expect(priorities).toEqual(["tap", "poll", "tap"]);
});

test("a timetable the site changed the format of is not asked again on its own", async () => {
  vi.useFakeTimers({ toFake: ["Date", "setInterval", "setTimeout"] });
  const changed = { kind: "formatChanged", message: "公車網站改版了" };
  serveTimetable(() => Promise.reject(changed));
  show();

  await vi.advanceTimersByTimeAsync(120_000);

  expect(timetableAsks).toHaveLength(1);
});

test("a failed timetable is asked again less and less often", async () => {
  vi.useFakeTimers({ toFake: ["Date", "setInterval", "setTimeout"] });
  serveTimetable(() => Promise.reject(offline));
  show();

  await vi.advanceTimersByTimeAsync(100_000);

  expect(timetableAsks).toHaveLength(3); // at 0, 20 and 60 s
});

test("a failed timetable is not asked again while an ask is under way", async () => {
  vi.useFakeTimers({ toFake: ["Date", "setInterval", "setTimeout"] });
  serveTimetable(() =>
    timetableAsks.length === 1
      ? Promise.reject(offline)
      : new Promise((answer) => setTimeout(answer, 60_000, week)),
  );
  show();

  await vi.advanceTimersByTimeAsync(50_000);

  expect(timetableAsks).toHaveLength(2);
});

test("a closed Route page asks for no timetable", async () => {
  vi.useFakeTimers({ toFake: ["Date", "setInterval", "setTimeout"] });
  mockIPC((cmd, args) => {
    if (cmd === "timetable") {
      timetableAsks.push(args);
      return Promise.reject(offline);
    }
    if (cmd !== "route") return [];
    return new Promise((answer) => setTimeout(answer, 1_000, route));
  });
  const { unmount } = show();
  await vi.advanceTimersByTimeAsync(500);

  unmount();
  await vi.advanceTimersByTimeAsync(60_000);

  expect(timetableAsks).toHaveLength(1);
});

test("tapping the times opens the timetable of the shown Direction", async () => {
  const ontimetable = vi.fn();
  render(RouteView, {
    props: {
      target: { ...target, routeId: "LHY30102" },
      live: new LiveAnswer<Route>(),
      week: new LiveTimetable(),
      ontimetable,
    },
  });

  await fireEvent.click(await screen.findByRole("button", { name: /時刻表/ }));

  expect(ontimetable).toHaveBeenCalledWith({
    routeId: "LHY30102",
    origin: "桃園巨蛋",
    destination: "中壢分局",
  });
});

test("a timetable that fails to load says why above the stops", async () => {
  mockIPC((cmd) => {
    if (cmd === "timetable") {
      return Promise.reject({ kind: "offline", message: "沒有網路連線" });
    }
    return cmd === "route" ? route : [];
  });
  show();

  expect(await screen.findByText("時刻表沒有載入：沒有網路連線")).toBeTruthy();
});
