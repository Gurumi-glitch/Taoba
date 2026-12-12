import { fireEvent, render, screen } from "@testing-library/svelte";
import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type {
  Check,
  Direction,
  Route,
  RouteStop,
  Vehicle,
} from "./bindings/ipc";
import RouteView from "./RouteView.svelte";
import type { RouteMap } from "./routeMap";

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

function show(t = target, onback = () => {}) {
  return render(RouteView, { props: { target: t, onback } });
}

let routeCalls = 0;
let served: Route = route;

beforeEach(() => {
  routeCalls = 0;
  served = route;
  mockIPC((cmd, args) => {
    if (cmd === "route") {
      routeCalls += 1;
      expect(args).toMatchObject({ group: "LHY30101,LHY30102" });
      return served;
    }
    return cmd === "route_line" ? [] : undefined;
  });
});
afterEach(() => {
  clearMocks();
  vi.useRealTimers();
});

function listed(container: HTMLElement): string[] {
  return [...container.querySelectorAll(".tb-row, .tb-busline")].map(
    (el) => el.textContent?.replace(/\s+/g, " ").trim() ?? "",
  );
}

test("lists the Stops of the tapped Direction with buses between them", async () => {
  const { container } = show();

  expect(
    await screen.findByRole("heading", { name: "往 桃園巨蛋" }),
  ).toBeTruthy();
  expect(screen.getByText("中壢 - 桃園 · 5 站 · 路上 2 輛")).toBeTruthy();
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

test("Direction tabs are named by destination and switch the list", async () => {
  const { container } = show();
  await screen.findByText("中原");

  const tabs = screen.getAllByRole("tab");
  expect(tabs.map((t) => t.textContent?.trim())).toEqual([
    "往 桃園巨蛋",
    "往 中壢分局",
  ]);
  expect(tabs.map((t) => t.getAttribute("aria-selected"))).toEqual([
    "true",
    "false",
  ]);
  await fireEvent.click(screen.getByRole("tab", { name: "往 中壢分局" }));

  expect(screen.getByRole("heading", { name: "往 中壢分局" })).toBeTruthy();
  expect(screen.getByText("中壢 - 桃園 · 1 站 · 路上 0 輛")).toBeTruthy();
  expect(listed(container)).toEqual(["桃園巨蛋 7 分"]);
});

test("opens on the tab of the tapped Direction", async () => {
  show({ ...target, routeId: "LHY30102" });

  expect(
    await screen.findByRole("heading", { name: "往 中壢分局" }),
  ).toBeTruthy();
});

test("the back button returns to the Station", async () => {
  const onback = vi.fn();
  show(target, onback);

  await fireEvent.click(screen.getByRole("button", { name: "回到東山里" }));

  expect(onback).toHaveBeenCalledOnce();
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

test("the Map gets a new route only when a bus turns grey, not each second", async () => {
  vi.useFakeTimers();
  served = {
    ...route,
    directions: [
      { ...go, vehicles: [bus("EAL-0565", 55, 0), bus("698-U7", 120, 3)] },
      back,
    ],
  };
  const handed: RouteMap[] = [];
  render(RouteView, {
    props: {
      target,
      onback: () => {},
      get map() {
        return handed.at(-1) ?? null;
      },
      set map(next) {
        if (next) handed.push(next);
      },
    },
  });
  await vi.advanceTimersByTimeAsync(0);
  const first = handed.length;

  await vi.advanceTimersByTimeAsync(10_000);

  expect(handed.slice(first).map((m) => m.buses.map((b) => b.old))).toEqual([
    [true, true],
  ]);
});

test("says why updates fail after 60 s, and 立即更新 fetches at once", async () => {
  vi.useFakeTimers();
  let fail = false;
  mockIPC((cmd) => {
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
  expect(bar?.textContent).toContain("沒有網路連線");
  expect(bar?.textContent).toContain("顯示 61 秒前的資料");
  const calls = routeCalls;
  await fireEvent.click(screen.getByRole("button", { name: "立即更新" }));
  expect(routeCalls).toBe(calls + 1);
});

test("each Stop has a star, pressed where the route is a Favorite", async () => {
  const onstar = vi.fn();
  render(RouteView, {
    props: {
      target,
      onback: () => {},
      isStarred: (t: { routeId: string; stopId: string }) =>
        t.routeId === "LHY30101" && t.stopId === "內壢國中",
      onstar,
    },
  });

  await screen.findByRole("heading", { name: "往 桃園巨蛋" });
  const stars = screen.getAllByRole("button", { name: /最愛/ });
  expect(stars.map((b) => b.getAttribute("aria-pressed"))).toEqual([
    "false",
    "false",
    "true",
    "false",
    "false",
  ]);
  expect(stars[0]?.getAttribute("aria-label")).toBe("把 1 加入最愛");
  const second = screen.getAllByRole("button", { name: "把 1 加入最愛" })[1];
  if (!second) throw new Error("no second star");
  await fireEvent.click(second);
  expect(onstar).toHaveBeenCalledWith({
    routeGroup: "LHY30101,LHY30102",
    routeId: "LHY30101",
    stopId: "中壢工業區",
  });
});

test("tapping a Stop row picks that Stop, its star only stars", async () => {
  const onstop = vi.fn();
  const onstar = vi.fn();
  render(RouteView, {
    props: { target, onback: () => {}, onstar, onstop },
  });

  await fireEvent.click(
    await screen.findByRole("button", { name: /內壢國中/ }),
  );
  expect(onstop).toHaveBeenCalledWith(go.stops[2]);

  onstop.mockClear();
  const stars = screen.getAllByRole("button", { name: "把 1 加入最愛" });
  if (!stars[2]) throw new Error("no third star");
  await fireEvent.click(stars[2]);
  expect(onstar).toHaveBeenCalledOnce();
  expect(onstop).not.toHaveBeenCalled();
});
