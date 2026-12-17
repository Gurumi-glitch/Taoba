import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/svelte";
import { Channel } from "@tauri-apps/api/core";
import { clearMocks, mockConvertFileSrc, mockIPC } from "@tauri-apps/api/mocks";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import timetable from "../src-tauri/golden/timetable_1.json";
import App from "./App.svelte";
import { deferred } from "./lib/deferred";
import { fakeGpu, maps } from "./lib/fakeMap";
import { T105_AT_13209, T105_ROUTE_FAVORITE } from "./lib/favoriteFixtures";
import { taipeiDate } from "./lib/timetable";
vi.mock("maplibre-gl", async (original) =>
  (await import("./lib/fakeMap")).fakeMaplibre(original),
);

import type {
  CommandError,
  Eta,
  Evidence,
  Favorites,
  StationFavorite,
  ListedRoute,
  ListedStation,
  Nearby,
  Point,
  Route,
  RouteFavorite,
  RouteLine,
  RouteStop,
  Station,
  Timetable,
  Vehicle,
} from "./lib/bindings/ipc";

const AROUND_STATION: Nearby = {
  radiusM: 300,
  widenedFromM: null,
  ageS: 0,
  stations: [
    {
      name: "大林延平路口",
      stopId: "3674",
      at: { lat: 24.98759, lon: 121.31372 },
      distanceM: 162,
      next: { routeNo: "168", eta: { kind: "minutes", value: 4 } },
    },
    {
      name: "復興中正路口(桃園火車站)",
      stopId: "13209",
      at: { lat: 24.990577, lon: 121.313636 },
      distanceM: 178,
      next: { routeNo: "9023", eta: { kind: "arriving" } },
    },
    {
      name: "復興中正路口",
      stopId: "9572",
      at: { lat: 24.9907, lon: 121.3138 },
      distanceM: 190,
      next: {
        routeNo: "129",
        eta: { kind: "scheduled", hour: 17, minute: 46 },
      },
    },
    {
      name: "桃園客運桃園總站",
      stopId: "7036",
      at: { lat: 24.9893, lon: 121.3155 },
      distanceM: 282,
      next: null,
    },
  ],
};

const STATION_13209: Station = {
  stopId: "13209",
  name: "復興中正路口(桃園火車站)",
  position: { lat: 24.990577, lon: 121.313636 },
  poles: [
    {
      id: "1340",
      letter: null,
      position: { lat: 24.990577, lon: 121.313636 },
      stopIds: ["13209"],
    },
  ],
  rows: [
    {
      routeId: "LHY10501",
      routeGroup: "LHY10501",
      routeNo: "T105",
      destination: "桃園區公所",
      stopId: "13209",
      pole: "1340",
      eta: { kind: "arriving" },
      tripChangesKnown: true,
    },
  ],
  ageS: 0,
};

const STATION_WITH_POLES: Station = {
  ...STATION_13209,
  poles: [
    {
      id: "1340",
      letter: "A",
      position: { lat: 24.990577, lon: 121.313636 },
      stopIds: ["13209"],
    },
    {
      id: "1341",
      letter: "B",
      position: { lat: 24.990713, lon: 121.313449 },
      stopIds: ["3501"],
    },
  ],
};

const ROUTE_T105: Route = {
  number: "T105",
  name: "桃園火車站 - 桃園區公所",
  directions: [
    {
      routeId: "LHY10501",
      destination: "桃園區公所",
      stops: [
        {
          stopId: "13209",
          name: "桃園火車站",
          position: { lat: 24.990577, lon: 121.313636 },
          eta: { kind: "minutes", value: 4 },
          vehiclePlate: null,
          check: { kind: "noVehicle" },
        },
      ],
      vehicles: [],
    },
  ],
  ageS: 0,
};

const TIMETABLE_T105: Timetable = {
  directions: [
    { routeId: "LHY10501", days: timetable.directions[0]?.days ?? [] },
  ],
};

const ROUTES: ListedRoute[] = [
  {
    routeId: "LHY34201",
    routeGroup: "LHY34201",
    routeNo: "101",
    name: "桃園巨蛋 - 果菜市場",
  },
  {
    routeId: "LHY10501",
    routeGroup: "LHY10501",
    routeNo: "T105",
    name: "桃園火車站 - 桃園區公所",
  },
  {
    routeId: "LHY30101",
    routeGroup: "LHY30101,LHY30102",
    routeNo: "1",
    name: "中壢 - 桃園",
  },
  {
    routeId: "LHY505711",
    routeGroup: "LHY505711",
    routeNo: "5057A",
    name: "桃園 - 長庚醫院(繞體育大學)",
  },
  {
    routeId: "THB902301_1",
    routeGroup: "THB902301_1,THB902302_2",
    routeNo: "9023",
    name: "桃園 - 臺北市士林區",
  },
];

const STATIONS: ListedStation[] = [
  { name: "東山里", stopId: "4856", at: { lat: 24.96, lon: 121.3 } },
  {
    name: "復興中正路口(桃園火車站)",
    stopId: "13209",
    at: { lat: 24.990577, lon: 121.313636 },
  },
  { name: "中正東山路口", stopId: "777", at: { lat: 24.97, lon: 121.3 } },
];

const TAOYUAN_STATION: Point = { lat: 24.990577, lon: 121.313636 };
const RIDER: Point = { lat: 24.9885, lon: 121.3121 };
const FAR_CENTRE: Point = { lat: 25, lon: 121.2 };

type Permission = "granted" | "denied" | "prompt" | "prompt-with-rationale";

type Phone = {
  permission: Permission;
  answer?: Permission;
  coarse?: Permission;
  coarseAnswer?: Permission;
  accuracy?: number;
  requestFails?: boolean;
  deviceOff?: boolean;
  settingsTurnOn?: boolean;
  settingsHidesApp?: boolean;
  settingsAllow?: boolean;
} | null;

let sent: { cmd: string; args: unknown }[] = [];
let fixGate: Promise<void> = Promise.resolve();
let requestGate: Promise<void> = Promise.resolve();
let fixAt: Point = RIDER;

const EVIDENCE_T105: Evidence = {
  check: { kind: "backed", slip: null, stalledMinutes: null },
  vehicle: {
    plate: "EAL-0573",
    position: { lat: 24.99, lon: 121.31 },
    positionAgeS: 9,
    speedKmh: 18.2,
    accessible: false,
    passed: { name: "桃園火車站", stopsAway: 1 },
  },
  history: [],
  ageS: 0,
};

let saved: StationFavorite[] = [];
let savedRoutes: RouteFavorite[] = [];
let savedRevision = 0;
let favoriteGate: Promise<void> = Promise.resolve();
let starChangeFailure: unknown = null;
let favoritesLoadGate: Promise<void> = Promise.resolve();
let favoritesLoadFailure: unknown = null;
let stationFailure: CommandError | null = null;
let stationAnswer: Station = STATION_13209;
let stationsAnswer: ListedStation[] = STATIONS;
let routesAnswer: ListedRoute[] = ROUTES;
let routesFailure: unknown = null;
let stationsFailure: unknown = null;
let routeLineFailure: unknown = null;
let routeAnswer: Route = ROUTE_T105;
let routeLineAnswer: RouteLine[] = [];
let routeGate: Promise<void> = Promise.resolve();
let timetableOn: (date: unknown) => Promise<Timetable> = () =>
  Promise.resolve(TIMETABLE_T105);
let reportGate: Promise<void> = Promise.resolve();
let systemBack: Channel<{ canGoBack: boolean }> | null = null;

function listedFavorites(): Favorites {
  return { stations: saved, routes: savedRoutes, revision: savedRevision };
}

function written(change: () => void): Favorites {
  change();
  savedRevision += 1;
  return listedFavorites();
}

function favoritesAnswer(cmd: string): unknown {
  switch (cmd) {
    case "favorites":
      return listedFavorites();
    case "add_favorite":
      return written(() => (saved = [T105_AT_13209]));
    case "remove_favorite":
      return written(() => (saved = []));
    case "add_route_favorite":
      return written(() => (savedRoutes = [T105_ROUTE_FAVORITE]));
    case "remove_route_favorite":
      return written(() => (savedRoutes = []));
    case "favorite_times":
      return {
        stations: saved.map((f) => ({
          stopId: f.station,
          name: f.stationName,
          at: f.at,
          rows: f.directions.map((d) => ({
            ...d,
            routeGroup: f.routeGroup,
            routeNo: f.routeNo,
            eta: { kind: "arriving" },
            tripChangesKnown: true,
          })),
          missing: [],
        })),
        ageS: 0,
      };
  }
  return undefined;
}

function hasHandler(
  args: unknown,
): args is { handler: Channel<{ canGoBack: boolean }> } {
  return (
    typeof args === "object" &&
    args !== null &&
    "handler" in args &&
    args.handler instanceof Channel
  );
}

function backend(phone: Phone, found: Nearby = AROUND_STATION): void {
  sent = [];
  let permission = phone?.permission;
  let coarse = phone?.coarse;
  let deviceOff = phone?.deviceOff ?? false;
  let requestsSent = 0;
  mockIPC((cmd, args) => {
    sent.push({ cmd, args });
    switch (cmd) {
      case "app_info":
        return {
          version: "1.2.3",
          reportMaxChars: 4000,
          reportModelMaxChars: 64,
        };
      case "log_warning":
      case "cancel":
        return undefined;
      case "send_report":
        return reportGate.then(() => undefined);
      case "nearby":
        return found;
      case "station":
        return stationFailure ? Promise.reject(stationFailure) : stationAnswer;
      case "route":
      case "check_route":
        return routeGate.then(() => routeAnswer);
      case "route_line":
        if (routeLineFailure) throw routeLineFailure;
        return routeLineAnswer;
      case "timetable":
        return timetableOn(
          typeof args === "object" && args && "date" in args && args.date,
        );
      case "evidence":
        return EVIDENCE_T105;
      case "routes":
        return routeGate.then(() => {
          if (routesFailure) throw routesFailure;
          return routesAnswer;
        });
      case "unlisted_routes":
        return [];
      case "stations":
        if (stationsFailure) throw stationsFailure;
        return stationsAnswer;
      case "favorites": {
        const failure = favoritesLoadFailure;
        const listWhenAsked = favoritesAnswer(cmd);
        return favoritesLoadGate.then(() => {
          if (failure) throw failure;
          return listWhenAsked;
        });
      }
      case "favorite_times":
        return favoritesAnswer(cmd);
      case "add_favorite":
      case "remove_favorite":
      case "add_route_favorite":
      case "remove_route_favorite": {
        const failure = starChangeFailure;
        const answer = failure ? undefined : favoritesAnswer(cmd);
        return favoriteGate.then(() => {
          if (failure) throw failure;
          return answer;
        });
      }
      case "plugin:app|register_listener":
        if (!hasHandler(args)) throw new Error("no back-button handler");
        systemBack = args.handler;
        return undefined;
      case "plugin:app|remove_listener":
        systemBack = null;
        return undefined;
    }
    if (!phone) throw new Error(`plugin geolocation not found`);
    const status = () => ({
      location: permission,
      coarseLocation: coarse ?? permission,
    });
    const answerOnlyTheLatestRequest = async (mine: number) => {
      await requestGate;
      if (mine !== requestsSent) return new Promise(() => {});
      permission = phone.answer ?? permission;
      coarse = phone.coarseAnswer ?? coarse;
      return status();
    };
    switch (cmd) {
      case "plugin:location-settings|is_location_enabled":
        return !deviceOff;
      case "plugin:location-settings|open_settings":
        if (phone.settingsTurnOn) deviceOff = false;
        if (phone.settingsAllow) permission = "granted";
        if (phone.settingsHidesApp) backgroundThenForeground();
        return undefined;
      case "plugin:geolocation|check_permissions":
        if (deviceOff) throw new Error("Location services are disabled.");
        return status();
      case "plugin:geolocation|request_permissions":
        if (deviceOff) throw new Error("Location services are disabled.");
        if (phone.requestFails) throw new Error("permission request failed");
        return answerOnlyTheLatestRequest((requestsSent += 1));
      case "plugin:geolocation|get_current_position":
        return fixGate.then(() => ({
          timestamp: 0,
          coords: {
            latitude: fixAt.lat,
            longitude: fixAt.lon,
            accuracy: phone.accuracy ?? 20,
          },
        }));
    }
  });
}

function asks(cmd: string): unknown[] {
  return sent.filter((s) => s.cmd === cmd).map((s) => withoutRequestId(s.args));
}

function withoutRequestId(args: unknown): unknown {
  if (typeof args !== "object" || args === null) return args;
  return Object.fromEntries(
    Object.entries(args).filter(([key]) => key !== "id"),
  );
}

function asked(cmd: string): boolean {
  return sent.some((s) => s.cmd === cmd);
}

class NoResizeObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
}

function osScheme(light: boolean) {
  const list = Object.assign(new EventTarget(), { matches: light });
  const other = Object.assign(new EventTarget(), { matches: false });
  vi.stubGlobal("matchMedia", (query: string) =>
    query.includes("prefers-color-scheme: light") ? list : other,
  );
  return {
    flip(next: boolean) {
      list.matches = next;
      list.dispatchEvent(new Event("change"));
    },
  };
}

let scrolled: { text: string; block: unknown }[] = [];

beforeEach(() => {
  scrolled = [];
  Object.defineProperty(Element.prototype, "scrollIntoView", {
    configurable: true,
    value: function (this: Element, options?: ScrollIntoViewOptions) {
      const text = this.textContent?.replace(/\s+/g, " ").trim() ?? "";
      scrolled.push({ text, block: options?.block });
    },
  });
  vi.stubGlobal("ResizeObserver", NoResizeObserver);
  fakeGpu.missing = true;
  osScheme(false);
  delete document.documentElement.dataset.theme;
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
  localStorage.clear();
  window.innerWidth = 390;
  saved = [];
  savedRoutes = [];
  savedRevision = 0;
  favoriteGate = Promise.resolve();
  starChangeFailure = null;
  favoritesLoadGate = Promise.resolve();
  favoritesLoadFailure = null;
  stationFailure = null;
  routesFailure = null;
  stationsFailure = null;
  routeLineFailure = null;
  stationAnswer = STATION_13209;
  fixGate = Promise.resolve();
  requestGate = Promise.resolve();
  fixAt = RIDER;
  stationsAnswer = STATIONS;
  routesAnswer = ROUTES;
  routeAnswer = ROUTE_T105;
  routeLineAnswer = [];
  routeGate = Promise.resolve();
  timetableOn = () => Promise.resolve(TIMETABLE_T105);
  reportGate = Promise.resolve();
  systemBack = null;
  backend(null);
  mockConvertFileSrc("linux");
});
afterEach(() => {
  cleanup();
  clearMocks();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

test("says the map cannot be drawn when WebGL is missing", async () => {
  render(App);

  expect(
    await screen.findByText("地圖無法顯示：這台裝置不支援 WebGL2"),
  ).toBeTruthy();
});

test("is dark when the OS asks for no light scheme", async () => {
  render(App);

  await waitFor(() =>
    expect(document.documentElement.dataset.theme).toBe("dark"),
  );
});

test("follows the OS colour scheme while running", async () => {
  const os = osScheme(true);
  render(App);
  await waitFor(() =>
    expect(document.documentElement.dataset.theme).toBe("light"),
  );

  os.flip(false);

  await waitFor(() =>
    expect(document.documentElement.dataset.theme).toBe("dark"),
  );
});

test("the gear opens 設定 with 關於, and back returns to 附近", async () => {
  render(App);
  await screen.findByRole("link", { name: /大林延平路口/ });

  await fireEvent.click(screen.getByRole("button", { name: "設定" }));

  const sheet = await screen.findByRole("region", { name: "設定" });
  expect(sheet.style.height).toBe("var(--sheet-full)");
  expect(within(sheet).getByRole("heading", { name: "設定" })).toBeTruthy();
  expect(await within(sheet).findByText("1.2.3")).toBeTruthy();
  await fireEvent.click(screen.getByRole("button", { name: "返回" }));
  expect(
    await screen.findByRole("link", { name: /大林延平路口/ }),
  ).toBeTruthy();
  expect(screen.getByRole("region", { name: "附近" }).style.height).toBe(
    "var(--sheet-half)",
  );
});

async function chooseAppearance(name: string): Promise<void> {
  const group = await screen.findByRole("radiogroup", { name: "外觀" });
  await fireEvent.click(within(group).getByRole("radio", { name }));
}

async function openSettings(): Promise<void> {
  await fireEvent.click(screen.getByRole("button", { name: "設定" }));
}

test("外觀 starts on 系統; 淺色 and 深色 hold against the OS", async () => {
  const os = osScheme(false);
  render(App);
  await openSettings();
  const system = await screen.findByRole("radio", { name: "系統" });
  expect(system.getAttribute("aria-checked")).toBe("true");

  await chooseAppearance("淺色");
  expect(document.documentElement.dataset.theme).toBe("light");
  os.flip(false);
  await chooseAppearance("深色");
  os.flip(true);

  await waitFor(() =>
    expect(document.documentElement.dataset.theme).toBe("dark"),
  );
  const dark = screen.getByRole("radio", { name: "深色" });
  expect(dark.getAttribute("aria-checked")).toBe("true");
  expect(system.getAttribute("aria-checked")).toBe("false");
});

test("系統 follows the OS again, live", async () => {
  const os = osScheme(false);
  render(App);
  await openSettings();
  await chooseAppearance("淺色");

  await chooseAppearance("系統");
  expect(document.documentElement.dataset.theme).toBe("dark");
  os.flip(true);

  await waitFor(() =>
    expect(document.documentElement.dataset.theme).toBe("light"),
  );
});

test("arrow keys move the 外觀 choice and its focus, wrapping around", async () => {
  render(App);
  await openSettings();
  const system = await screen.findByRole("radio", { name: "系統" });
  const tabbable = () =>
    screen.getAllByRole("radio").filter((r) => r.tabIndex === 0);
  expect(tabbable()).toEqual([system]);

  await fireEvent.keyDown(system, { key: "ArrowRight" });
  const light = screen.getByRole("radio", { name: "淺色" });
  expect(light.getAttribute("aria-checked")).toBe("true");
  expect(document.activeElement).toBe(light);
  expect(document.documentElement.dataset.theme).toBe("light");

  await fireEvent.keyDown(light, { key: "ArrowLeft" });
  await fireEvent.keyDown(system, { key: "ArrowUp" });
  const dark = screen.getByRole("radio", { name: "深色" });
  expect(dark.getAttribute("aria-checked")).toBe("true");
  expect(tabbable()).toEqual([dark]);
});

test("the 系統 hint names a computer on the desktop", async () => {
  render(App);
  await openSettings();

  expect(
    await screen.findByText("系統：跟著電腦的深色模式切換。"),
  ).toBeTruthy();
});

test("the 外觀 choice is kept across a restart", async () => {
  render(App);
  await openSettings();
  await chooseAppearance("淺色");
  cleanup();

  render(App);

  await waitFor(() =>
    expect(document.documentElement.dataset.theme).toBe("light"),
  );
  await openSettings();
  const light = await screen.findByRole("radio", { name: "淺色" });
  expect(light.getAttribute("aria-checked")).toBe("true");
});

test("typing replaces the gear with 取消, and 取消 brings it back", async () => {
  render(App);
  const box = screen.getByRole("searchbox", { name: "搜尋路線或站名" });

  await fireEvent.input(box, { target: { value: "火星" } });

  expect(screen.queryByRole("button", { name: "設定" })).toBeNull();
  await fireEvent.click(screen.getByRole("button", { name: "取消" }));
  expect(screen.getByRole("button", { name: "設定" })).toBeTruthy();
});

test("search from 設定 replaces it: back walks to Home", async () => {
  render(App);
  await screen.findByRole("link", { name: /大林延平路口/ });
  await openSettings();
  await screen.findByRole("region", { name: "設定" });

  screen.getByRole("searchbox", { name: "搜尋路線或站名" }).focus();
  await screen.findByRole("region", { name: "搜尋" });
  await pressEsc();

  expect(
    await screen.findByRole("link", { name: /大林延平路口/ }),
  ).toBeTruthy();
  expect(screen.getByRole("region", { name: "附近" }).style.height).toBe(
    "var(--sheet-half)",
  );
});

test("設定 over a Station: back returns to the Station", async () => {
  render(App);
  await fireEvent.click(
    await screen.findByRole("link", { name: /^復興中正路口\(桃園火車站\)/ }),
  );
  await screen.findByRole("heading", { name: "復興中正路口(桃園火車站)" });

  await openSettings();
  await screen.findByRole("region", { name: "設定" });
  await pressEsc();

  expect(
    await screen.findByRole("heading", { name: "復興中正路口(桃園火車站)" }),
  ).toBeTruthy();
});

test("on a desktop 設定 opens in the panel with its own ‹ 返回（Esc）", async () => {
  window.innerWidth = 1280;
  render(App);
  const panel = screen.getByRole("complementary", { name: "站牌與路線" });

  await openSettings();

  expect(within(panel).getByRole("heading", { name: "設定" })).toBeTruthy();
  const back = within(panel).getByRole("button", { name: "返回" });
  expect(back.title).toBe("返回（Esc）");
  await fireEvent.click(back);
  expect(within(panel).queryByRole("heading", { name: "設定" })).toBeNull();
});

async function report(text: string): Promise<HTMLElement> {
  await fireEvent.click(screen.getByRole("button", { name: "回報問題" }));
  const field = await screen.findByRole("textbox", {
    name: "發生什麼事？你原本想做什麼？",
  });
  await fireEvent.input(field, { target: { value: text } });
  return field;
}

test("回報問題 on the map opens the report over 附近, and back returns", async () => {
  render(App);
  await screen.findByRole("link", { name: /大林延平路口/ });

  await report("1 路的時間不對");

  const sheet = screen.getByRole("region", { name: "回報問題" });
  expect(sheet.style.height).toBe("var(--sheet-full)");
  expect(within(sheet).getByRole("heading", { name: "回報問題" })).toBeTruthy();
  expect(
    await within(sheet).findByText(/App 版本 1\.2\.3 和目前畫面「附近」/),
  ).toBeTruthy();
  expect(screen.queryByRole("button", { name: "回報問題" })).toBeNull();
  await pressEsc();
  expect(
    await screen.findByRole("link", { name: /大林延平路口/ }),
  ).toBeTruthy();
  expect(screen.getByRole("button", { name: "回報問題" })).toBeTruthy();
});

test("a sent report names the screen it came from, and 完成 closes it", async () => {
  render(App);
  await fireEvent.click(
    await screen.findByRole("link", { name: /^復興中正路口\(桃園火車站\)/ }),
  );
  await screen.findByRole("heading", { name: "復興中正路口(桃園火車站)" });

  await report("站名不對");
  await fireEvent.click(screen.getByRole("button", { name: "送出" }));
  await fireEvent.click(await screen.findByRole("button", { name: "完成" }));

  expect(asks("send_report")).toEqual([
    {
      kind: "problem",
      text: "站名不對",
      model: "",
      screen: "復興中正路口(桃園火車站)",
    },
  ]);
  expect(
    await screen.findByRole("heading", { name: "復興中正路口(桃園火車站)" }),
  ).toBeTruthy();
});

test("on a desktop 回報問題 sits with the map controls and opens in the panel", async () => {
  window.innerWidth = 1280;
  render(App);
  const panel = screen.getByRole("complementary", { name: "站牌與路線" });

  await report("地圖太暗");

  expect(within(panel).getByRole("heading", { name: "回報問題" })).toBeTruthy();
  await fireEvent.click(within(panel).getByRole("button", { name: "返回" }));
  expect(within(panel).queryByRole("heading", { name: "回報問題" })).toBeNull();
});

test("回報問題 over search results keeps them: back returns with the text", async () => {
  window.innerWidth = 1280;
  render(App);
  const box = screen.getByRole("searchbox", { name: "搜尋路線或站名" });
  await fireEvent.input(box, { target: { value: "T105" } });
  await screen.findByRole("button", { name: /T105/ });

  await report("搜尋找不到");

  const panel = screen.getByRole("complementary", { name: "站牌與路線" });
  expect(within(panel).getByRole("heading", { name: "回報問題" })).toBeTruthy();
  expect(screen.queryByRole("button", { name: /T105/ })).toBeNull();
  await fireEvent.click(within(panel).getByRole("button", { name: "返回" }));
  expect(await screen.findByRole("button", { name: /T105/ })).toBeTruthy();
  expect(box).toHaveProperty("value", "T105");
});

test("取消 under 回報問題 leaves search and the report together", async () => {
  window.innerWidth = 1280;
  render(App);
  await screen.findByRole("link", { name: /大林延平路口/ });
  await searchFor("t1");
  await report("搜尋找不到");

  await fireEvent.click(screen.getByRole("button", { name: "取消" }));

  expect(screen.queryByRole("heading", { name: "回報問題" })).toBeNull();
  expect(
    await screen.findByRole("link", { name: /大林延平路口/ }),
  ).toBeTruthy();
});

test("a draft outlasts 設定 replacing the report, and goes once sent", async () => {
  render(App);
  await report("草稿");
  await openSettings();
  await screen.findByRole("region", { name: "設定" });
  await pressEsc();

  await fireEvent.click(screen.getByRole("button", { name: "回報問題" }));
  const field = await screen.findByRole("textbox", {
    name: "發生什麼事？你原本想做什麼？",
  });
  expect(field).toHaveProperty("value", "草稿");
  await fireEvent.click(screen.getByRole("button", { name: "送出" }));
  await fireEvent.click(await screen.findByRole("button", { name: "完成" }));

  await fireEvent.click(screen.getByRole("button", { name: "回報問題" }));
  expect(
    await screen.findByRole("textbox", {
      name: "發生什麼事？你原本想做什麼？",
    }),
  ).toHaveProperty("value", "");
});

test("a report left while 送出中 is not sent twice, and shows its result when reopened", async () => {
  const land = deferred();
  reportGate = land.promise;
  render(App);
  await report("站名不對");
  await fireEvent.click(screen.getByRole("button", { name: "送出" }));
  await pressEsc();
  await fireEvent.click(screen.getByRole("button", { name: "回報問題" }));

  const send = await screen.findByRole("button", { name: /^送出/ });
  expect(send).toHaveProperty("disabled", true);
  await fireEvent.click(send);
  land.resolve();
  expect(await screen.findByText("已送出，謝謝你。")).toBeTruthy();
  expect(asks("send_report")).toHaveLength(1);
});

test("a report that fails after its form was left shows 送不出去 when reopened", async () => {
  let fail!: (reason: unknown) => void;
  reportGate = new Promise((_, reject) => (fail = reject));
  render(App);
  await report("站名不對");
  await fireEvent.click(screen.getByRole("button", { name: "送出" }));
  await pressEsc();
  fail({ kind: "unavailable", message: "回報沒有送出" });

  await fireEvent.click(screen.getByRole("button", { name: "回報問題" }));
  expect(
    await screen.findByText("送不出去，內容還在，稍後再試一次"),
  ).toBeTruthy();
  expect(
    screen.getByRole("textbox", { name: "發生什麼事？你原本想做什麼？" }),
  ).toHaveProperty("value", "站名不對");
});

async function reopenReport(): Promise<void> {
  await openSettings();
  await screen.findByRole("region", { name: "設定" });
  await pressEsc();
  await fireEvent.click(screen.getByRole("button", { name: "回報問題" }));
}

function modelBox(): HTMLElement {
  return screen.getByRole("textbox", { name: "手機型號（選填）" });
}

test("a reopened draft keeps its kind, text and phone model", async () => {
  render(App);
  await fireEvent.click(screen.getByRole("button", { name: "回報問題" }));
  await fireEvent.click(await screen.findByRole("radio", { name: "功能建議" }));
  await fireEvent.input(
    screen.getByRole("textbox", { name: "你想要什麼？用在什麼情況？" }),
    { target: { value: "字大一點" } },
  );
  await fireEvent.input(modelBox(), { target: { value: "範例手機 X1" } });

  await reopenReport();

  expect(await screen.findByRole("radio", { name: "功能建議" })).toHaveProperty(
    "ariaChecked",
    "true",
  );
  expect(
    screen.getByRole("textbox", { name: "你想要什麼？用在什麼情況？" }),
  ).toHaveProperty("value", "字大一點");
  expect(modelBox()).toHaveProperty("value", "範例手機 X1");
  await fireEvent.click(screen.getByRole("button", { name: "送出" }));
  await fireEvent.click(await screen.findByRole("button", { name: "完成" }));
  expect(asks("send_report")).toEqual([
    {
      kind: "suggestion",
      text: "字大一點",
      model: "範例手機 X1",
      screen: "附近",
    },
  ]);

  await fireEvent.click(screen.getByRole("button", { name: "回報問題" }));
  expect(await screen.findByRole("radio", { name: "問題回報" })).toHaveProperty(
    "ariaChecked",
    "true",
  );
  expect(
    screen.getByRole("textbox", { name: "發生什麼事？你原本想做什麼？" }),
  ).toHaveProperty("value", "");
  expect(modelBox()).toHaveProperty("value", "");
});

test("a report from a Station that failed to load names 站牌", async () => {
  stationFailure = { kind: "unavailable", message: "公車網站暫時沒有回應" };
  render(App);
  await fireEvent.click(
    await screen.findByRole("link", { name: /^復興中正路口\(桃園火車站\)/ }),
  );
  await screen.findByText("公車網站暫時沒有回應");

  await report("打不開");

  expect(await screen.findByText(/和目前畫面「站牌」/)).toBeTruthy();
});

test("credits the basemap on the map", () => {
  render(App);

  expect(screen.getByText("© 內政部國土測繪中心")).toBeTruthy();
});

test("on a phone the handle cycles the sheet half, full, peek", async () => {
  window.innerWidth = 390;
  render(App);
  const sheet = screen.getByRole("region", { name: "附近" });

  expect(sheet.style.height).toBe("var(--sheet-half)");
  await fireEvent.click(screen.getByRole("button", { name: "展開面板" }));
  expect(sheet.style.height).toBe("var(--sheet-full)");
  await fireEvent.click(screen.getByRole("button", { name: "收起面板" }));
  expect(sheet.style.height).toBe("var(--sheet-peek)");
  await fireEvent.click(screen.getByRole("button", { name: "拉高面板" }));
  expect(sheet.style.height).toBe("var(--sheet-half)");
});

test("a Station raises the sheet, a route lowers it to half", async () => {
  render(App);
  const sheet = screen.getByRole("region", { name: "附近" });

  await fireEvent.click(
    await screen.findByRole("link", { name: /^復興中正路口\(桃園火車站\)/ }),
  );
  expect(sheet.style.height).toBe("var(--sheet-station)");
  await fireEvent.click(
    await screen.findByText("T105", { selector: ".tb-pill" }),
  );
  expect(screen.getByRole("region", { name: "路線 T105" }).style.height).toBe(
    "var(--sheet-half)",
  );
  await fireEvent.click(
    screen.getByRole("button", { name: "回到復興中正路口(桃園火車站)" }),
  );
  expect(sheet.style.height).toBe("var(--sheet-station)");
  await fireEvent.click(screen.getByRole("button", { name: "回到附近" }));
  expect(sheet.style.height).toBe("var(--sheet-half)");
});

test("a route's Stop rows carry no star; the only star is the head's", async () => {
  render(App);
  await fireEvent.click(
    await screen.findByRole("link", { name: /^復興中正路口\(桃園火車站\)/ }),
  );
  await fireEvent.click(
    await screen.findByText("T105", { selector: ".tb-pill" }),
  );
  const sheet = screen.getByRole("region", { name: "路線 T105" });
  await within(sheet).findByRole("button", { name: /^桃園火車站/ });

  expect(
    within(sheet)
      .getAllByRole("button", { name: /最愛/ })
      .map((b) => b.getAttribute("aria-label")),
  ).toEqual(["把 T105 加入最愛"]);
});

test("picking a Stop from a full sheet lowers it to half", async () => {
  render(App);
  await fireEvent.click(
    await screen.findByRole("link", { name: /^復興中正路口\(桃園火車站\)/ }),
  );
  await fireEvent.click(
    await screen.findByText("T105", { selector: ".tb-pill" }),
  );
  const sheet = screen.getByRole("region", { name: "路線 T105" });
  await fireEvent.click(screen.getByRole("button", { name: "展開面板" }));
  expect(sheet.style.height).toBe("var(--sheet-full)");

  await fireEvent.click(
    await screen.findByRole("button", { name: /^桃園火車站/ }),
  );

  expect(sheet.style.height).toBe("var(--sheet-half)");
});

test("a Station with Pole letters opens at the Station height", async () => {
  stationAnswer = STATION_WITH_POLES;
  render(App);

  await fireEvent.click(
    await screen.findByRole("link", { name: /^復興中正路口\(桃園火車站\)/ }),
  );
  await screen.findByText(/2 支站牌柱/);

  expect(screen.getByRole("region", { name: "附近" }).style.height).toBe(
    "var(--sheet-station)",
  );
});

test("on a desktop a side panel replaces the sheet", () => {
  window.innerWidth = 1280;
  render(App);

  expect(
    screen.getByRole("complementary", { name: "站牌與路線" }),
  ).toBeTruthy();
  expect(screen.queryByRole("button", { name: "展開面板" })).toBeNull();
  expect(screen.getByRole("button", { name: "放大" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "縮小" })).toBeTruthy();
});

test("opens on the Stations near 桃園火車站 when there is no location", async () => {
  render(App);

  const row = await screen.findByRole("link", { name: /大林延平路口/ });
  expect(row.textContent).toContain("162 公尺");
  expect(row.textContent).not.toContain("條路線");
  expect(within(row).getByText("168").className).toContain("tb-pill");
  expect(within(row).getByText("4 分")).toBeTruthy();
  expect(asks("nearby")).toEqual([{ at: TAOYUAN_STATION, priority: "tap" }]);
  expect(screen.queryByRole("button", { name: "回到我的位置" })).toBeNull();
  expect(screen.queryByRole("button", { name: "開啟定位" })).toBeNull();
});

test("lists every Station by distance, with or without a next bus", async () => {
  render(App);

  await screen.findByRole("link", { name: /大林延平路口/ });
  const names = screen
    .getAllByRole("link")
    .map((row) => row.querySelector(".body")?.textContent);
  expect(names).toEqual([
    "大林延平路口",
    "復興中正路口(桃園火車站)",
    "復興中正路口",
    "桃園客運桃園總站",
  ]);
  const last = screen.getByRole("link", { name: /桃園客運桃園總站/ });
  expect(last.querySelector(".tb-pill")).toBeNull();
});

test("opens on the last map centre stored on the device", async () => {
  localStorage.setItem("mapCentre", JSON.stringify({ lat: 25, lon: 121.2 }));
  render(App);

  await screen.findByRole("link", { name: /大林延平路口/ });
  expect(asks("nearby")).toEqual([
    { at: { lat: 25, lon: 121.2 }, priority: "tap" },
  ]);
});

test("tapping a row opens its Station, and back returns to 附近", async () => {
  render(App);

  await fireEvent.click(
    await screen.findByRole("link", { name: /^復興中正路口\(桃園火車站\)/ }),
  );

  expect(
    await screen.findByRole("heading", { name: "復興中正路口(桃園火車站)" }),
  ).toBeTruthy();
  expect(asks("station")[0]).toEqual({
    stopId: "13209",
    priority: "tap",
  });
  await fireEvent.click(screen.getByRole("button", { name: "回到附近" }));
  expect(
    await screen.findByRole("link", { name: /大林延平路口/ }),
  ).toBeTruthy();
});

test("says when 300 m held no Station and 1000 m is listed", async () => {
  backend(null, { ...AROUND_STATION, radiusM: 1000, widenedFromM: 300 });
  render(App);

  expect(
    await screen.findByText("300 公尺內沒有站牌，改列 1000 公尺內的站牌"),
  ).toBeTruthy();
});

test("refreshes the next buses every 60 s while 附近 shows", async () => {
  vi.useFakeTimers();
  render(App);
  await vi.advanceTimersByTimeAsync(0);
  expect(asks("nearby")).toHaveLength(1);

  await vi.advanceTimersByTimeAsync(59_000);
  expect(asks("nearby")).toHaveLength(1);
  await vi.advanceTimersByTimeAsync(1_000);
  expect(asks("nearby")).toHaveLength(2);
});

test("with location, lists the Stations around the rider", async () => {
  onAndroid();
  backend({ permission: "granted" });
  render(App);

  await screen.findByRole("link", { name: /大林延平路口/ });
  expect(asks("nearby")).toEqual([
    { at: { lat: 24.9885, lon: 121.3121 }, priority: "tap" },
  ]);
  expect(screen.getByRole("button", { name: "回到我的位置" })).toBeTruthy();
});

test("the first frame already shows skeleton rows", () => {
  render(App);

  expect(screen.getByLabelText("載入中")).toBeTruthy();
});

test("a slow GPS fix still shows the shell with skeleton rows", async () => {
  backend({ permission: "granted" });
  fixGate = new Promise(() => {});
  render(App);

  const loading = await screen.findByLabelText("載入中");
  expect(loading.querySelectorAll(".tb-skel-row")).toHaveLength(5);
  expect(navItem("附近").getAttribute("aria-current")).toBe("page");
  expect(screen.getByText("更新中")).toBeTruthy();
  expect(asks("nearby")).toEqual([]);
});

test("shows the system prompt on first open, then never by itself", async () => {
  backend({ permission: "prompt", answer: "denied" });
  render(App);

  expect(await screen.findByRole("button", { name: "開啟定位" })).toBeTruthy();
  expect(asked("plugin:geolocation|request_permissions")).toBe(true);
  expect(asks("nearby")).toEqual([{ at: TAOYUAN_STATION, priority: "tap" }]);
});

test("after a denial the app waits for 開啟定位", async () => {
  backend({ permission: "prompt-with-rationale", answer: "granted" });
  render(App);

  await fireEvent.click(
    await screen.findByRole("button", { name: "開啟定位" }),
  );

  await vi.waitFor(() =>
    expect(asks("nearby")).toContainEqual({
      at: { lat: 24.9885, lon: 121.3121 },
      priority: "tap",
    }),
  );
  expect(
    sent.filter((s) => s.cmd.includes("request_permissions")),
  ).toHaveLength(1);
  expect(screen.queryByRole("button", { name: "開啟定位" })).toBeNull();
});

const LOCATE = "回到我的位置";
const ASK_TITLE = "開啟定位，看你附近的站牌";
const ASK_BODY = "開啟後，地圖會移到你所在的地方，附近會列出離你最近的站牌。";
const PRIVACY = "位置只用來向公車網站查附近的站牌，不會傳給開發者。";
const OPEN_SETTINGS = "plugin:location-settings|open_settings";
const REQUEST = "plugin:geolocation|request_permissions";

const DIALOGS = [
  {
    reason: "device-off",
    phone: { permission: "granted", deviceOff: true },
    title: ASK_TITLE,
    body: ASK_BODY,
    hint: `按「開啟定位」會打開手機的定位設定，打開後回到桃吧！就好。${PRIVACY}`,
    ok: "開啟定位",
    sends: { cmd: OPEN_SETTINGS, args: { page: "location" } },
  },
  {
    reason: "ask",
    phone: { permission: "prompt-with-rationale" },
    title: ASK_TITLE,
    body: ASK_BODY,
    hint: `按「開啟定位」後，手機會問你要不要讓桃吧！使用位置。${PRIVACY}`,
    ok: "開啟定位",
    sends: { cmd: REQUEST, args: { permissions: ["location"] } },
  },
  {
    reason: "coarse",
    phone: {
      permission: "prompt-with-rationale",
      coarse: "granted",
      accuracy: 2000,
    },
    title: "開啟精確位置",
    body: "現在只有大約位置，附近的站牌可能不準。",
    hint: `按「開啟精確位置」後，手機會問你要不要讓桃吧！使用精確位置。${PRIVACY}`,
    ok: "開啟精確位置",
    sends: { cmd: REQUEST, args: { permissions: ["location"] } },
  },
  {
    reason: "blocked",
    phone: { permission: "denied" },
    title: "手機設定關掉了位置權限",
    body: "手機不會再問一次。要用定位，請到手機的 設定 › 應用程式 › 桃吧！ › 權限，打開位置。",
    hint: "打開後回到桃吧！，再按一次「回到我的位置」。",
    ok: "開啟設定",
    sends: { cmd: OPEN_SETTINGS, args: { page: "app" } },
  },
] satisfies {
  reason: string;
  phone: NonNullable<Phone>;
  title: string;
  body: string;
  hint: string;
  ok: string;
  sends: { cmd: string; args: unknown };
}[];

async function tapLocate(): Promise<HTMLElement> {
  const button = await screen.findByRole("button", { name: LOCATE });
  await fireEvent.click(button);
  return button;
}

function cameraCentre(): unknown {
  return maps.at(-1)?.camera.center;
}

test.each([
  { state: "off", phone: { permission: "denied" } },
  { state: "not asked", phone: { permission: "prompt", answer: "prompt" } },
  { state: "approximate", phone: { permission: "granted", accuracy: 2000 } },
  { state: "device off", phone: { permission: "granted", deviceOff: true } },
] satisfies { state: string; phone: NonNullable<Phone> }[])(
  "on a phone, 回到我的位置 shows while location is $state",
  async ({ phone }) => {
    onAndroid();
    backend(phone);
    render(App);
    await screen.findByRole("link", { name: /大林延平路口/ });

    expect(screen.getByRole("button", { name: LOCATE })).toBeTruthy();
    expect(screen.queryByRole("dialog")).toBeNull();
  },
);

test("the desktop app shows no 回到我的位置, even in a phone-sized window", async () => {
  backend({ permission: "granted" });
  render(App);
  await screen.findByRole("link", { name: /大林延平路口/ });

  expect(screen.queryByRole("button", { name: LOCATE })).toBeNull();
  expect(screen.queryByRole("dialog")).toBeNull();
});

test("on iOS, 回到我的位置 shows once the rider is found and moves the map with no dialog", async () => {
  fakeGpu.missing = false;
  onIos();
  backend({ permission: "granted" });
  render(App);
  const locate = await screen.findByRole("button", { name: LOCATE });
  maps.at(-1)?.jumpTo({ center: [121.2, 25], zoom: 16 });

  await fireEvent.click(locate);

  await waitFor(() => expect(cameraCentre()).toEqual([RIDER.lon, RIDER.lat]));
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(
    sent.filter((c) => c.cmd.startsWith("plugin:location-settings")),
  ).toEqual([]);
});

test("on iOS, 回到我的位置 stays hidden while the rider is not found", async () => {
  onIos();
  backend({ permission: "prompt", answer: "denied" });
  render(App);
  await screen.findByRole("link", { name: /大林延平路口/ });

  expect(screen.queryByRole("button", { name: LOCATE })).toBeNull();
});

test.each(DIALOGS)(
  "$reason: 回到我的位置 opens the location dialog in its own words",
  async ({ phone, title, body, hint, ok }) => {
    onAndroid();
    backend(phone);
    render(App);

    await tapLocate();

    const dialog = await screen.findByRole("dialog", { name: title });
    expect(dialog.getAttribute("aria-modal")).toBe("true");
    expect(within(dialog).getByText(body)).toBeTruthy();
    expect(within(dialog).getByText(hint)).toBeTruthy();
    expect(
      within(dialog)
        .getAllByRole("button")
        .map((b) => b.textContent?.trim()),
    ).toEqual(["取消", ok]);
    expect(document.activeElement).toBe(
      within(dialog).getByRole("heading", { name: title }),
    );
  },
);

test.each(DIALOGS)(
  "$reason: the dialog's main button calls Android for it and closes",
  async ({ phone, title, ok, sends }) => {
    onAndroid();
    backend(phone);
    render(App);
    const locate = await tapLocate();
    const dialog = await screen.findByRole("dialog", { name: title });

    await fireEvent.click(within(dialog).getByRole("button", { name: ok }));

    await waitFor(() => expect(asks(sends.cmd)).toEqual([sends.args]));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(locate);
  },
);

test.each([
  { way: "取消", close: () => fireEvent.click(screen.getByText("取消")) },
  { way: "Esc", close: pressEsc },
  { way: "Android back", close: androidBack },
  {
    way: "a tap on the scrim",
    close: () =>
      fireEvent.click(document.querySelector(".tb-scrim") ?? document),
  },
])(
  "$way closes the dialog, changes nothing and gives focus back to 回到我的位置",
  async ({ close }) => {
    fakeGpu.missing = false;
    onAndroid();
    backend({ permission: "denied" });
    render(App);
    const locate = await tapLocate();
    await screen.findByRole("dialog");
    const before = cameraCentre();

    await close();

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(document.activeElement).toBe(locate);
    expect(asked(OPEN_SETTINGS)).toBe(false);
    expect(cameraCentre()).toEqual(before);
  },
);

test("a tap inside the dialog keeps it open", async () => {
  onAndroid();
  backend({ permission: "denied" });
  render(App);
  await tapLocate();
  const dialog = await screen.findByRole("dialog");

  await fireEvent.click(within(dialog).getByText(/手機不會再問一次/));

  expect(screen.getByRole("dialog")).toBe(dialog);
});

test("Tab stays inside the dialog", async () => {
  onAndroid();
  backend({ permission: "denied" });
  render(App);
  await tapLocate();
  const dialog = await screen.findByRole("dialog");
  const [cancel, settings] = within(dialog).getAllByRole("button");

  settings?.focus();
  await fireEvent.keyDown(window, { key: "Tab" });
  expect(document.activeElement).toBe(cancel);

  await fireEvent.keyDown(window, { key: "Tab", shiftKey: true });
  expect(document.activeElement).toBe(settings);
});

test("with location on and granted, 回到我的位置 moves the map to the rider with no dialog", async () => {
  fakeGpu.missing = false;
  onAndroid();
  backend({ permission: "granted" });
  render(App);
  const locate = await screen.findByRole("button", { name: LOCATE });
  maps.at(-1)?.jumpTo({ center: [121.2, 25], zoom: 16 });

  await fireEvent.click(locate);

  await waitFor(() => expect(cameraCentre()).toEqual([RIDER.lon, RIDER.lat]));
  expect(screen.queryByRole("dialog")).toBeNull();
});

test.each([
  { permission: "granted", asksAgain: 0 },
  { permission: "prompt-with-rationale", asksAgain: 1 },
  { permission: "denied", asksAgain: 1 },
] satisfies { permission: Permission; asksAgain: number }[])(
  "device location turned on in settings ($permission): the tap goes on with no second dialog",
  async ({ permission, asksAgain }) => {
    fakeGpu.missing = false;
    onAndroid();
    backend({
      permission,
      answer: "granted",
      deviceOff: true,
      settingsTurnOn: true,
    });
    render(App);
    await tapLocate();
    const dialog = await screen.findByRole("dialog");
    maps.at(-1)?.jumpTo({ center: [121.2, 25], zoom: 16 });

    await fireEvent.click(
      within(dialog).getByRole("button", { name: "開啟定位" }),
    );

    await waitFor(() => expect(cameraCentre()).toEqual([RIDER.lon, RIDER.lat]));
    expect(asks(REQUEST)).toHaveLength(asksAgain);
    expect(screen.queryByRole("dialog")).toBeNull();
  },
);

test("device location still off after settings: nothing more happens", async () => {
  onAndroid();
  backend({ permission: "granted", deviceOff: true });
  render(App);
  await tapLocate();
  const dialog = await screen.findByRole("dialog");

  await fireEvent.click(
    within(dialog).getByRole("button", { name: "開啟定位" }),
  );

  await waitFor(() => expect(asks(OPEN_SETTINGS)).toHaveLength(1));
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(asked(REQUEST)).toBe(false);
  expect(asked("plugin:geolocation|get_current_position")).toBe(false);
});

test("back from the location settings, Android is asked for the permission once and both the map and 附近 finish", async () => {
  fakeGpu.missing = false;
  onAndroid();
  const answer = deferred();
  requestGate = answer.promise;
  backend({
    permission: "prompt",
    answer: "granted",
    deviceOff: true,
    settingsTurnOn: true,
    settingsHidesApp: true,
  });
  render(App);
  await screen.findByRole("link", { name: /大林延平路口/ });
  await tapLocate();
  const dialog = await screen.findByRole("dialog");
  maps.at(-1)?.jumpTo({ center: [121.2, 25], zoom: 16 });

  await fireEvent.click(
    within(dialog).getByRole("button", { name: "開啟定位" }),
  );
  await waitFor(() => expect(asked(REQUEST)).toBe(true));
  await new Promise((settle) => setTimeout(settle, 0));
  answer.resolve();

  await waitFor(() => expect(cameraCentre()).toEqual([RIDER.lon, RIDER.lat]));
  await waitFor(() =>
    expect(asks("nearby").at(-1)).toEqual({ at: RIDER, priority: "tap" }),
  );
  expect(asks(REQUEST)).toHaveLength(1);
});

test.each([
  { given: "precise", answer: "granted", coarseAnswer: undefined },
  { given: "approximate", answer: "denied", coarseAnswer: "granted" },
] satisfies {
  given: string;
  answer: Permission;
  coarseAnswer: Permission | undefined;
}[])(
  "a stale 'denied for good' is checked with Android first: $given location moves the map with no dialog",
  async ({ answer, coarseAnswer }) => {
    fakeGpu.missing = false;
    onAndroid();
    backend({ permission: "denied", answer, coarseAnswer });
    render(App);
    await screen.findByRole("link", { name: /大林延平路口/ });
    maps.at(-1)?.jumpTo({ center: [121.2, 25], zoom: 16 });

    await tapLocate();

    await waitFor(() => expect(cameraCentre()).toEqual([RIDER.lon, RIDER.lat]));
    expect(asks(REQUEST)).toEqual([{ permissions: ["location"] }]);
    expect(screen.queryByRole("dialog")).toBeNull();
  },
);

test("denied for good, Android answers at once and only then 開啟設定 shows", async () => {
  onAndroid();
  backend({ permission: "denied" });
  render(App);
  await screen.findByRole("link", { name: /大林延平路口/ });

  await tapLocate();

  expect(
    await screen.findByRole("dialog", { name: "手機設定關掉了位置權限" }),
  ).toBeTruthy();
  expect(asks(REQUEST)).toEqual([{ permissions: ["location"] }]);
});

test("after a stale 'denied for good', a fresh no closes quietly with no dialog", async () => {
  fakeGpu.missing = false;
  onAndroid();
  backend({ permission: "denied", answer: "prompt-with-rationale" });
  render(App);
  await screen.findByRole("link", { name: /大林延平路口/ });
  const before = cameraCentre();

  await tapLocate();

  await waitFor(() => expect(asks(REQUEST)).toHaveLength(1));
  await new Promise((settle) => setTimeout(settle, 0));
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(asked("plugin:geolocation|get_current_position")).toBe(false);
  expect(cameraCentre()).toEqual(before);
});

test.each(DIALOGS.filter((d) => d.reason === "ask" || d.reason === "coarse"))(
  "two quick taps on 回到我的位置 open one $reason dialog and leave the map alone",
  async ({ phone, title }) => {
    fakeGpu.missing = false;
    onAndroid();
    backend(phone);
    render(App);
    await screen.findByRole("link", { name: /大林延平路口/ });
    const button = screen.getByRole("button", { name: LOCATE });
    const before = cameraCentre();

    button.click();
    button.click();

    await screen.findByRole("dialog", { name: title });
    await new Promise((settle) => setTimeout(settle, 0));
    expect(screen.getAllByRole("dialog")).toHaveLength(1);
    expect(cameraCentre()).toEqual(before);
  },
);

test("location allowed in Android's settings after 開啟設定 keeps an open Route framed", async () => {
  fakeGpu.missing = false;
  savedRoutes = [T105_ROUTE_FAVORITE];
  routeLineAnswer = [{ routeId: "LHY10501", points: [TAOYUAN_STATION, RIDER] }];
  onAndroid();
  backend({
    permission: "denied",
    settingsAllow: true,
    settingsHidesApp: true,
  });
  render(App);
  await fireEvent.click(await screen.findByRole("link", { name: /^T105/ }));
  await screen.findByRole("heading", { name: "往 桃園區公所" });
  await new Promise((settle) => setTimeout(settle, 0));
  const framed = maps.at(-1)?.camera;
  expect(maps.at(-1)?.framedPadding).toBeDefined();

  await tapLocate();
  await fireEvent.click(
    within(
      await screen.findByRole("dialog", { name: "手機設定關掉了位置權限" }),
    ).getByRole("button", { name: "開啟設定" }),
  );

  await waitFor(() =>
    expect(asked("plugin:geolocation|get_current_position")).toBe(true),
  );
  await new Promise((settle) => setTimeout(settle, 0));
  expect(maps.at(-1)?.camera).toEqual(framed);
});

test("a denial for good closes the dialog; only the next tap offers 開啟設定", async () => {
  onAndroid();
  backend({ permission: "prompt-with-rationale", answer: "denied" });
  render(App);
  await tapLocate();
  await fireEvent.click(
    within(await screen.findByRole("dialog")).getByRole("button", {
      name: "開啟定位",
    }),
  );
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(asked(OPEN_SETTINGS)).toBe(false);

  await tapLocate();

  expect(
    await screen.findByRole("dialog", { name: "手機設定關掉了位置權限" }),
  ).toBeTruthy();
});

test("開啟設定 leaves the map alone when the rider comes back", async () => {
  fakeGpu.missing = false;
  onAndroid();
  backend({ permission: "denied" });
  render(App);
  await tapLocate();
  const before = cameraCentre();

  await fireEvent.click(
    within(await screen.findByRole("dialog")).getByRole("button", {
      name: "開啟設定",
    }),
  );

  await waitFor(() => expect(asks(OPEN_SETTINGS)).toHaveLength(1));
  expect(asked("plugin:geolocation|get_current_position")).toBe(false);
  expect(cameraCentre()).toEqual(before);
});

test("with approximate location, the dialog shows once a visit, then 回到我的位置 moves to the approximate place", async () => {
  fakeGpu.missing = false;
  onAndroid();
  backend({
    permission: "prompt-with-rationale",
    coarse: "granted",
    accuracy: 2000,
  });
  render(App);
  await tapLocate();
  await fireEvent.click(
    within(await screen.findByRole("dialog")).getByRole("button", {
      name: "開啟精確位置",
    }),
  );
  await waitFor(() => expect(cameraCentre()).toEqual([RIDER.lon, RIDER.lat]));
  maps.at(-1)?.jumpTo({ center: [121.2, 25], zoom: 16 });

  await tapLocate();

  await waitFor(() => expect(cameraCentre()).toEqual([RIDER.lon, RIDER.lat]));
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(asks(REQUEST)).toHaveLength(1);
});

test("a failed permission request shows an error on 附近", async () => {
  backend({ permission: "prompt", requestFails: true });
  render(App);

  expect(await screen.findByText("這個 app 出錯了，無法更新")).toBeTruthy();
});

test("a fix worse than 500 m counts as no location", async () => {
  backend({ permission: "granted", accuracy: 800 });
  render(App);

  expect(
    await screen.findByText("只有大約位置，附近站牌可能不準"),
  ).toBeTruthy();
  expect(screen.getByRole("button", { name: "開啟精確位置" })).toBeTruthy();
  expect(asks("nearby")).toEqual([{ at: TAOYUAN_STATION, priority: "tap" }]);
});

test("on a desktop the Station's ‹ 返回 works like Esc", async () => {
  window.innerWidth = 1280;
  render(App);
  await fireEvent.click(
    await screen.findByRole("link", { name: /^復興中正路口\(桃園火車站\)/ }),
  );
  await screen.findByRole("heading", { name: "復興中正路口(桃園火車站)" });

  const back = screen.getByRole("button", { name: "返回" });
  expect(back.title).toBe("返回（Esc）");
  await fireEvent.click(back);

  expect(
    await screen.findByRole("link", { name: /大林延平路口/ }),
  ).toBeTruthy();
  expect(screen.queryByRole("button", { name: "返回" })).toBeNull();
});

test("on a desktop the Route's ‹ 返回 works like Esc", async () => {
  window.innerWidth = 1280;
  render(App);
  await openT105();

  const back = screen.getByRole("button", { name: "返回" });
  expect(back.title).toBe("返回（Esc）");
  await fireEvent.click(back);

  expect(
    await screen.findByRole("heading", { name: "復興中正路口(桃園火車站)" }),
  ).toBeTruthy();
  expect(screen.queryByRole("heading", { name: "往 桃園區公所" })).toBeNull();
});

test("on a desktop the 附近 tab closes the Station", async () => {
  window.innerWidth = 1280;
  render(App);

  await fireEvent.click(
    await screen.findByRole("link", { name: /^復興中正路口\(桃園火車站\)/ }),
  );
  await screen.findByRole("heading", { name: "復興中正路口(桃園火車站)" });
  await fireEvent.click(screen.getByRole("tab", { name: "附近" }));

  expect(
    await screen.findByRole("link", { name: /大林延平路口/ }),
  ).toBeTruthy();
});

test("on a desktop the 附近 tab shows the panel from its top", async () => {
  window.innerWidth = 1280;
  render(App);
  await fireEvent.click(
    await screen.findByRole("link", { name: /^復興中正路口\(桃園火車站\)/ }),
  );
  await screen.findByRole("heading", { name: "復興中正路口(桃園火車站)" });
  const panel = screen.getByRole("complementary", { name: "站牌與路線" });
  panel.scrollTop = 300;

  await fireEvent.click(screen.getByRole("tab", { name: "附近" }));

  expect(panel.scrollTop).toBe(0);
});

test("on a desktop the panel shows the three tabs at its top, also over a Route", async () => {
  window.innerWidth = 1280;
  render(App);
  await openT105();

  const tabs = screen.getByRole("tablist", { name: "主選單" });
  expect(
    within(tabs)
      .getAllByRole("tab")
      .map((t) => t.textContent?.trim()),
  ).toEqual(["附近", "候車", "最愛"]);
  expect(
    within(tabs).getByRole("tab", { name: "附近", selected: true }),
  ).toBeTruthy();
  expect(screen.queryByRole("navigation", { name: "主選單" })).toBeNull();
});

function navItem(name: string): HTMLElement {
  const nav = screen.getByRole("navigation", { name: "主選單" });
  return within(nav).getByRole("button", { name });
}

test("on a phone the bottom nav shows 附近, 候車 and 最愛 on every screen", async () => {
  render(App);
  await screen.findByRole("link", { name: /大林延平路口/ });

  expect(screen.queryByRole("tablist")).toBeNull();
  expect(navItem("附近").getAttribute("aria-current")).toBe("page");
  expect(navItem("候車").getAttribute("aria-current")).toBeNull();
  await openT105();

  const nav = screen.getByRole("navigation", { name: "主選單" });
  expect(
    within(nav)
      .getAllByRole("button")
      .map((b) => b.textContent?.trim()),
  ).toEqual(["附近", "候車", "最愛"]);
});

test("tapping a route number opens its route in the sheet, and back returns", async () => {
  render(App);
  await fireEvent.click(
    await screen.findByRole("link", { name: /^復興中正路口\(桃園火車站\)/ }),
  );

  await fireEvent.click(
    await screen.findByText("T105", { selector: ".tb-pill" }),
  );

  expect(screen.getByRole("region", { name: "路線 T105" })).toBeTruthy();
  expect(
    await screen.findByRole("heading", { name: "往 桃園區公所" }),
  ).toBeTruthy();
  expect(asks("route")[0]).toEqual({
    group: "LHY10501",
    priority: "tap",
  });
  await fireEvent.click(
    screen.getByRole("button", { name: "回到復興中正路口(桃園火車站)" }),
  );
  expect(
    await screen.findByRole("heading", { name: "復興中正路口(桃園火車站)" }),
  ).toBeTruthy();
  expect(screen.getByRole("region", { name: "附近" })).toBeTruthy();
});

function markedStop(): string[] {
  return [...document.querySelectorAll(".tb-row.is-here")].map(
    (r) => r.textContent?.replace(/\s+/g, " ").trim() ?? "",
  );
}

test("a Station row opens its route with that Stop marked and the title in the drag zone", async () => {
  render(App);
  await fireEvent.click(
    await screen.findByRole("link", { name: /^復興中正路口\(桃園火車站\)/ }),
  );

  await fireEvent.click(
    await screen.findByText("T105", { selector: ".tb-pill" }),
  );

  const title = await screen.findByRole("heading", { name: "往 桃園區公所" });
  expect(title.closest(".tb-dragzone")).toBeTruthy();
  await waitFor(() =>
    expect(markedStop()).toEqual([
      "桃園火車站 你點進來的站 沒有車在路上 4 分 網站預估",
    ]),
  );
});

test("a route opens at the top of its list, whatever the Station's scroll", async () => {
  render(App);
  const list = document.querySelector(".content");
  if (!list) throw new Error("no sheet content");
  await fireEvent.click(
    await screen.findByRole("link", { name: /^復興中正路口\(桃園火車站\)/ }),
  );
  await screen.findByText("T105", { selector: ".tb-pill" });
  list.scrollTop = 80;

  await fireEvent.click(screen.getByText("T105", { selector: ".tb-pill" }));

  await waitFor(() => expect(list.scrollTop).toBe(0));
});

test("a 最愛 row opens its route with the saved Stop marked", async () => {
  saved = [T105_AT_13209];
  render(App);

  await fireEvent.click(
    await screen.findByText("T105", { selector: ".tb-pill" }),
  );

  await waitFor(() =>
    expect(markedStop()).toEqual([
      "桃園火車站 你點進來的站 沒有車在路上 4 分 網站預估",
    ]),
  );
});

test("a route opened from search marks no Stop", async () => {
  render(App);
  await searchFor("t1");

  await fireEvent.click(screen.getByRole("button", { name: /^T105/ }));

  await screen.findByRole("heading", { name: "往 桃園區公所" });
  await screen.findByText("桃園火車站");
  expect(markedStop()).toEqual([]);
});

test("back from a route while offline, the Station keeps its data age", async () => {
  vi.useFakeTimers();
  render(App);
  await vi.advanceTimersByTimeAsync(0);
  await fireEvent.click(
    screen.getByRole("link", { name: /^復興中正路口\(桃園火車站\)/ }),
  );
  await vi.advanceTimersByTimeAsync(0);
  stationFailure = { kind: "offline", message: "沒有網路連線" };
  await fireEvent.click(screen.getByText("T105", { selector: ".tb-pill" }));
  await vi.advanceTimersByTimeAsync(180_000);

  await fireEvent.click(
    screen.getByRole("button", { name: "回到復興中正路口(桃園火車站)" }),
  );
  await vi.advanceTimersByTimeAsync(1_000);

  expect(screen.getByText("更新失敗，顯示 3 分鐘前的資料")).toBeTruthy();
  expect(screen.queryByText("資料過舊")).toBeNull();
});

async function searchFor(query: string): Promise<string[]> {
  const box = screen.getByRole("searchbox", { name: "搜尋路線或站名" });
  await fireEvent.input(box, { target: { value: query } });
  const results = await screen.findByRole("list", { name: "搜尋結果" });
  return within(results)
    .getAllByRole("button")
    .map((row) => row.textContent?.replace(/\s+/g, " ").trim() ?? "");
}

test("a route number lists the routes it starts, in number order", async () => {
  render(App);

  expect(await searchFor("1")).toEqual([
    "1 中壢 - 桃園",
    "101 桃園巨蛋 - 果菜市場",
  ]);
  expect(await searchFor("t1")).toEqual(["T105 桃園火車站 - 桃園區公所"]);
  expect(sent.find((s) => s.cmd === "routes")?.args).toEqual({
    priority: "tap",
  });
});

test("an unexpected route list failure in search shows the app failure message", async () => {
  routesFailure = "invalid args `priority` for command `routes`";
  render(App);
  const box = screen.getByRole("searchbox", { name: "搜尋路線或站名" });

  await fireEvent.input(box, { target: { value: "1" } });

  expect(await screen.findByText("這個 app 出錯了，無法更新")).toBeTruthy();
});

test("search asks a failed route list again while it stays open, and stops once it loads", async () => {
  vi.useFakeTimers();
  routesFailure = { kind: "offline", message: "沒有網路連線" };
  render(App);
  const box = screen.getByRole("searchbox", { name: "搜尋路線或站名" });
  await fireEvent.input(box, { target: { value: "T1" } });
  await vi.advanceTimersByTimeAsync(0);
  expect(screen.getByText("沒有網路連線")).toBeTruthy();

  routesFailure = null;
  await vi.advanceTimersByTimeAsync(20_000);

  expect(screen.getByRole("button", { name: /^T105/ })).toBeTruthy();
  const asked = asks("routes").length;
  await vi.advanceTimersByTimeAsync(600_000);
  expect(asks("routes").length).toBe(asked);
});

test("picking a route opens the route view, and back returns to the results", async () => {
  render(App);
  await searchFor("T1");

  await fireEvent.click(screen.getByRole("button", { name: /^T105/ }));

  expect(
    await screen.findByRole("heading", { name: "往 桃園區公所" }),
  ).toBeTruthy();
  expect(asks("route")[0]).toEqual({
    group: "LHY10501",
    priority: "tap",
  });
  await fireEvent.click(screen.getByRole("button", { name: "回到搜尋結果" }));
  expect(screen.getByRole("list", { name: "搜尋結果" })).toBeTruthy();
});

test("a name lists the Stations holding it, those starting with it first", async () => {
  render(App);

  expect(await searchFor("中正")).toEqual([
    "中正東山路口",
    "復興中正路口(桃園火車站)",
  ]);
});

test("picking a Station opens the Station view", async () => {
  render(App);
  await searchFor("東山");

  await fireEvent.click(screen.getByRole("button", { name: "東山里" }));

  expect(
    await screen.findByRole("heading", { name: "復興中正路口(桃園火車站)" }),
  ).toBeTruthy();
  expect(asks("station")[0]).toEqual({
    stopId: "4856",
    priority: "tap",
  });
});

test("回報問題 over a route picked in search: back walks route, results, Home", async () => {
  render(App);
  await screen.findByRole("link", { name: /大林延平路口/ });
  await searchFor("t1");
  await fireEvent.click(screen.getByRole("button", { name: /^T105/ }));
  await screen.findByRole("heading", { name: "往 桃園區公所" });

  await report("時間不對");
  expect(await screen.findByText(/目前畫面「路線 T105」/)).toBeTruthy();
  await pressEsc();

  expect(
    await screen.findByRole("heading", { name: "往 桃園區公所" }),
  ).toBeTruthy();
  await pressEsc();
  expect(await screen.findByRole("list", { name: "搜尋結果" })).toBeTruthy();
  expect(
    screen.getByRole("searchbox", { name: "搜尋路線或站名" }),
  ).toHaveProperty("value", "t1");
  await pressEsc();
  expect(
    await screen.findByRole("link", { name: /大林延平路口/ }),
  ).toBeTruthy();
});

test("回報問題 over a Station picked in search: back walks Station, results", async () => {
  render(App);
  await searchFor("東山");
  await fireEvent.click(screen.getByRole("button", { name: "東山里" }));
  const heading = "復興中正路口(桃園火車站)";
  await screen.findByRole("heading", { name: heading });

  await report("站名不對");
  await fireEvent.click(screen.getByRole("button", { name: "送出" }));
  await fireEvent.click(await screen.findByRole("button", { name: "完成" }));

  expect(asks("send_report")).toEqual([
    { kind: "problem", text: "站名不對", model: "", screen: heading },
  ]);
  expect(await screen.findByRole("heading", { name: heading })).toBeTruthy();
  await pressEsc();
  expect(await screen.findByRole("list", { name: "搜尋結果" })).toBeTruthy();
});

test("the search box on a picked Station brings the results back", async () => {
  render(App);
  await searchFor("東山");
  await fireEvent.click(screen.getByRole("button", { name: "東山里" }));
  const heading = "復興中正路口(桃園火車站)";
  await screen.findByRole("heading", { name: heading });

  const box = screen.getByRole("searchbox", { name: "搜尋路線或站名" });
  await fireEvent.focus(box);

  expect(screen.getByRole("list", { name: "搜尋結果" })).toBeTruthy();
  expect(screen.queryByRole("heading", { name: heading })).toBeNull();
  expect(await searchFor("中正")).toContain("中正東山路口");
});

test("on a desktop a Station picked from search keeps the tabs", async () => {
  window.innerWidth = 1280;
  render(App);
  await searchFor("東山");

  await fireEvent.click(screen.getByRole("button", { name: "東山里" }));

  await screen.findByRole("heading", { name: "復興中正路口(桃園火車站)" });
  expect(screen.getByRole("tab", { name: "附近" })).toBeTruthy();
  await fireEvent.click(screen.getByRole("tab", { name: "附近" }));
  expect(
    await screen.findByRole("link", { name: /大林延平路口/ }),
  ).toBeTruthy();
});

test("a search with no match says so, and 取消 returns to 附近", async () => {
  render(App);
  const box = screen.getByRole("searchbox", { name: "搜尋路線或站名" });

  await fireEvent.input(box, { target: { value: "火星" } });
  expect(await screen.findByText("找不到「火星」")).toBeTruthy();
  await fireEvent.click(screen.getByRole("button", { name: "取消" }));

  expect(
    await screen.findByRole("link", { name: /大林延平路口/ }),
  ).toBeTruthy();
  expect(box).toHaveProperty("value", "");
});

test("a route name matches as well as its number", async () => {
  render(App);

  expect(await searchFor("長庚")).toEqual([
    "5057A 桃園 - 長庚醫院(繞體育大學)",
  ]);
  expect(screen.getByText("長庚", { selector: "b" })).toBeTruthy();
  expect(await searchFor("50")).toEqual(["5057A 桃園 - 長庚醫院(繞體育大學)"]);
});

test("台 and 臺 match each other", async () => {
  render(App);

  expect(await searchFor("台北")).toEqual(["9023 桃園 - 臺北市士林區"]);
  expect(screen.getByText("臺北", { selector: "b" })).toBeTruthy();
  expect(await searchFor("臺北")).toEqual(["9023 桃園 - 臺北市士林區"]);
});

test("focusing the search box raises the sheet to full for 搜尋", async () => {
  render(App);

  screen.getByRole("searchbox", { name: "搜尋路線或站名" }).focus();

  const sheet = await screen.findByRole("region", { name: "搜尋" });
  expect(sheet.style.height).toBe("var(--sheet-full)");
  expect(within(sheet).queryByRole("heading", { name: "附近" })).toBeNull();
});

test("the search key closes the keyboard, keeps the sheet full, opens nothing", async () => {
  render(App);
  const box = screen.getByRole("searchbox", { name: "搜尋路線或站名" });
  box.focus();
  await searchFor("長庚");

  await fireEvent.keyDown(box, { key: "Enter", isComposing: true });
  expect(document.activeElement).toBe(box);
  await fireEvent.keyDown(box, { key: "Enter" });

  expect(document.activeElement).not.toBe(box);
  const sheet = screen.getByRole("region", { name: "搜尋" });
  expect(sheet.style.height).toBe("var(--sheet-full)");
  expect(screen.getByRole("list", { name: "搜尋結果" })).toBeTruthy();
  expect(sent.some((s) => s.cmd === "route")).toBe(false);
});

async function recentSearches(): Promise<string[]> {
  const recent = await screen.findByRole("list", { name: "最近搜尋" });
  return within(recent)
    .getAllByRole("button", { name: /^(?!刪除)/ })
    .map((row) => row.textContent?.trim() ?? "");
}

async function openFromSearch(query: string, row: RegExp): Promise<void> {
  await searchFor(query);
  await fireEvent.click(screen.getByRole("button", { name: row }));
  await pressEsc();
}

test("opened searches are kept, newest first, and tapping one searches again", async () => {
  render(App);
  await openFromSearch("T1", /^T105/);
  await openFromSearch("長庚", /^5057A/);
  await fireEvent.click(screen.getByRole("button", { name: "取消" }));
  cleanup();
  render(App);

  screen.getByRole("searchbox", { name: "搜尋路線或站名" }).focus();

  expect(await recentSearches()).toEqual(["長庚", "T1"]);
  await fireEvent.click(screen.getByRole("button", { name: "T1" }));
  expect(await searchFor("T1")).toEqual(["T105 桃園火車站 - 桃園區公所"]);
});

test("a recent search can be removed, or all of them cleared", async () => {
  render(App);
  await openFromSearch("T1", /^T105/);
  await openFromSearch("長庚", /^5057A/);
  await searchFor("1");
  await fireEvent.click(screen.getByRole("button", { name: /^101/ }));
  await pressEsc();
  await fireEvent.input(
    screen.getByRole("searchbox", { name: "搜尋路線或站名" }),
    { target: { value: "" } },
  );

  await fireEvent.click(
    await screen.findByRole("button", { name: "刪除 長庚" }),
  );
  expect(await recentSearches()).toEqual(["1", "T1"]);
  await fireEvent.click(screen.getByRole("button", { name: "全部清除" }));

  expect(screen.queryByRole("list", { name: "最近搜尋" })).toBeNull();
});

test("search opens over an open Station, and back returns to it", async () => {
  render(App);
  await fireEvent.click(
    await screen.findByRole("link", { name: /^復興中正路口\(桃園火車站\)/ }),
  );
  await screen.findByRole("heading", { name: "復興中正路口(桃園火車站)" });

  await searchFor("東山");
  expect(
    screen.queryByRole("heading", { name: "復興中正路口(桃園火車站)" }),
  ).toBeNull();
  await pressEsc();

  expect(
    await screen.findByRole("heading", { name: "復興中正路口(桃園火車站)" }),
  ).toBeTruthy();
  const sheet = screen.getByRole("region", { name: "附近" });
  expect(sheet.style.height).toBe("var(--sheet-station)");
});

test("a result picked over an open Station replaces it: back walks to Home", async () => {
  render(App);
  await fireEvent.click(
    await screen.findByRole("link", { name: /^復興中正路口\(桃園火車站\)/ }),
  );
  await screen.findByRole("heading", { name: "復興中正路口(桃園火車站)" });
  await searchFor("T1");

  await fireEvent.click(screen.getByRole("button", { name: /^T105/ }));
  await screen.findByRole("heading", { name: "往 桃園區公所" });
  await pressEsc();
  expect(await screen.findByRole("list", { name: "搜尋結果" })).toBeTruthy();
  await pressEsc();

  expect(
    await screen.findByRole("link", { name: /大林延平路口/ }),
  ).toBeTruthy();
});

test("a one-character search shows 50 Stations and says how many more", async () => {
  stationsAnswer = Array.from({ length: 877 }, (_, i) => ({
    name: `中山路${i}`,
    stopId: `${i}`,
    at: TAOYUAN_STATION,
  }));
  render(App);

  expect(await searchFor("路")).toHaveLength(50);
  expect(screen.getByText("還有 827 筆，請輸入更多字")).toBeTruthy();
});

test("on a desktop the search box sits in the panel", () => {
  window.innerWidth = 1280;
  render(App);

  const panel = screen.getByRole("complementary", { name: "站牌與路線" });
  expect(
    within(panel).getByRole("searchbox", { name: "搜尋路線或站名" }),
  ).toBeTruthy();
});

test("on start the map reads the Stations kept on the device", async () => {
  render(App);

  await vi.waitFor(() => expect(asked("stations")).toBe(true));
  expect(asked("routes")).toBe(false);
});

test("on start a failed read of the kept Stations is asked again, then no more", async () => {
  vi.useFakeTimers();
  stationsFailure = { kind: "offline", message: "沒有網路連線" };
  render(App);
  await vi.advanceTimersByTimeAsync(0);
  stationsFailure = null;

  await vi.advanceTimersByTimeAsync(600_000);

  expect(asks("stations")).toHaveLength(2);
});

test("opens on 最愛 when a Favorite is saved", async () => {
  saved = [T105_AT_13209];
  render(App);

  expect(await screen.findByText("復興中正路口(桃園火車站)")).toBeTruthy();
  const tab = navItem("最愛");
  expect(tab.getAttribute("aria-current")).toBe("page");
  expect(asked("nearby")).toBe(false);
});

test("tapping a 最愛 ETA opens its evidence in place on 最愛, and again closes it", async () => {
  saved = [T105_AT_13209];
  render(App);
  const opener = await screen.findByRole("button", { name: /看證據/ });

  await fireEvent.click(opener);

  expect(await screen.findByText("EAL-0573")).toBeTruthy();
  expect(opener.getAttribute("aria-expanded")).toBe("true");
  const tab = navItem("最愛");
  expect(tab.getAttribute("aria-current")).toBe("page");
  expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("最愛");
  const sheet = screen.getByRole("region", { name: "最愛" });
  expect(sheet.querySelectorAll("[aria-expanded]")).toHaveLength(1);
  expect(asked("station")).toBe(false);
  expect(sent.find((s) => s.cmd === "route_line")?.args).toEqual({
    group: "LHY10501",
  });

  await fireEvent.click(opener);

  expect(opener.getAttribute("aria-expanded")).toBe("false");
  expect(screen.queryByText("EAL-0573")).toBeNull();
});

function backgroundThenForeground(): void {
  for (const state of ["hidden", "visible"]) {
    vi.spyOn(document, "visibilityState", "get").mockReturnValue(
      state === "hidden" ? "hidden" : "visible",
    );
    document.dispatchEvent(new Event("visibilitychange"));
  }
}

test("finds the rider again when 最愛 returns to the foreground", async () => {
  saved = [T105_AT_13209];
  backend({ permission: "granted" });
  render(App);
  await screen.findByText("復興中正路口(桃園火車站)");
  const fixes = () =>
    sent.filter((s) => s.cmd.endsWith("get_current_position"));
  await waitFor(() => expect(fixes()).toHaveLength(1));

  backgroundThenForeground();

  await waitFor(() => expect(fixes()).toHaveLength(2));
});

test("opens on 附近 with no Favorite; an empty 最愛 offers 看附近站牌", async () => {
  render(App);

  await screen.findByText("大林延平路口");
  const nearbyTab = navItem("附近");
  expect(nearbyTab.getAttribute("aria-current")).toBe("page");
  await fireEvent.click(navItem("最愛"));
  expect(screen.getByRole("heading", { name: "還沒有最愛" })).toBeTruthy();
  await fireEvent.click(screen.getByRole("button", { name: "看附近站牌" }));
  expect(await screen.findByText("大林延平路口")).toBeTruthy();
});

test("a Favorite saved before its Route split stays starred on its Stop's half, and unstars", async () => {
  saved = [T105_AT_13209];
  const rows = STATION_13209.rows.map((r) => ({ ...r, leg: "back" as const }));
  stationAnswer = { ...STATION_13209, rows };
  render(App);
  await fireEvent.click(navItem("附近"));
  await fireEvent.click(await screen.findByText("復興中正路口(桃園火車站)"));

  await fireEvent.click(
    await screen.findByRole("button", { name: "從最愛移除 T105" }),
  );

  expect(sent.find((s) => s.cmd === "remove_favorite")?.args).toEqual({
    station: "13209",
    group: "LHY10501",
    directions: [{ routeId: "LHY10501" }],
  });
});

test("a Station row's star saves its route there, and tapping again removes it", async () => {
  render(App);
  await fireEvent.click(await screen.findByText("復興中正路口(桃園火車站)"));

  await fireEvent.click(
    await screen.findByRole("button", { name: "把 T105 加入最愛" }),
  );
  const star = await screen.findByRole("button", { name: "從最愛移除 T105" });
  expect(sent.find((s) => s.cmd === "add_favorite")?.args).toEqual({
    stopId: "13209",
    group: "LHY10501",
    direction: { routeId: "LHY10501" },
  });
  await fireEvent.click(star);

  expect(
    await screen.findByRole("button", { name: "把 T105 加入最愛" }),
  ).toBeTruthy();
  expect(sent.find((s) => s.cmd === "remove_favorite")?.args).toEqual({
    station: "13209",
    group: "LHY10501",
    directions: [{ routeId: "LHY10501" }],
  });
});

test("the Route head star saves the whole Route with no Stop picked, and a second tap removes it", async () => {
  render(App);
  await searchFor("T1");
  await fireEvent.click(screen.getByRole("button", { name: /^T105/ }));
  await screen.findByRole("heading", { name: "往 桃園區公所" });

  await fireEvent.click(
    screen.getByRole("button", { name: "把 T105 加入最愛" }),
  );
  const star = await screen.findByRole("button", { name: "從最愛移除 T105" });
  expect(star.getAttribute("aria-pressed")).toBe("true");
  expect(sent.find((s) => s.cmd === "add_route_favorite")?.args).toEqual({
    favorite: T105_ROUTE_FAVORITE,
  });
  expect(asked("add_favorite")).toBe(false);
  await fireEvent.click(star);

  expect(
    await screen.findByRole("button", { name: "把 T105 加入最愛" }),
  ).toBeTruthy();
  expect(sent.find((s) => s.cmd === "remove_route_favorite")?.args).toEqual({
    group: "LHY10501",
  });
});

function shownMessages(): string[] {
  return [...document.querySelectorAll("p.tb-notice > span")].map(
    (p) => p.textContent?.trim() ?? "",
  );
}

async function openT105FromSearch(): Promise<void> {
  await searchFor("T1");
  await fireEvent.click(screen.getByRole("button", { name: /^T105/ }));
}

async function starT105FromSearch(): Promise<void> {
  await openT105FromSearch();
  await screen.findByRole("heading", { name: "往 桃園區公所" });
  await fireEvent.click(
    screen.getByRole("button", { name: "把 T105 加入最愛" }),
  );
}

test("a Route head star stays empty and saves nothing while the route never loads", async () => {
  render(App);
  await searchFor("T1");
  routeGate = new Promise(() => {});
  await fireEvent.click(screen.getByRole("button", { name: /^T105/ }));

  const star = await screen.findByRole("button", { name: "把 T105 加入最愛" });
  await fireEvent.click(star);
  await fireEvent.click(star);

  expect(star.getAttribute("aria-pressed")).toBe("false");
  expect(asked("add_route_favorite")).toBe(false);
});

test("a Route head star that fails shows why on the route view, then on 最愛 once the rider leaves", async () => {
  starChangeFailure = { kind: "notSaved", message: "最愛沒有存成功" };
  render(App);

  await starT105FromSearch();

  await waitFor(() => expect(shownMessages()).toEqual(["最愛沒有存成功"]));
  expect(
    await screen.findByRole("button", { name: "把 T105 加入最愛" }),
  ).toBeTruthy();
  await fireEvent.click(navItem("最愛"));
  expect(
    await screen.findByRole("heading", { name: "還沒有最愛" }),
  ).toBeTruthy();
  expect(shownMessages()).toEqual(["最愛沒有存成功"]);
});

test("a Route head star's failure stays until that Route is saved", async () => {
  starChangeFailure = { kind: "notSaved", message: "最愛沒有存成功" };
  render(App);
  await starT105FromSearch();
  await waitFor(() => expect(shownMessages()).toEqual(["最愛沒有存成功"]));

  await pressEsc();
  await fireEvent.click(await screen.findByRole("button", { name: /^T105/ }));
  await screen.findByRole("heading", { name: "往 桃園區公所" });
  expect(shownMessages()).toEqual(["最愛沒有存成功"]);
  starChangeFailure = null;
  await fireEvent.click(
    screen.getByRole("button", { name: "把 T105 加入最愛" }),
  );

  expect(
    await screen.findByRole("button", { name: "從最愛移除 T105" }),
  ).toBeTruthy();
  await waitFor(() => expect(shownMessages()).toEqual([]));
});

test.each([
  {
    cover: "設定",
    open: async () => {
      await openSettings();
      await screen.findByRole("heading", { name: "設定" });
    },
  },
  {
    cover: "時刻表",
    open: async () => {
      await fireEvent.click(
        await screen.findByRole("button", { name: /今天 首班 05:25/ }),
      );
      await screen.findByRole("heading", { name: "時刻表" });
    },
  },
  {
    cover: "搜尋",
    open: async () => {
      await searchFor("T1");
    },
  },
])(
  "a Route head star failing under $cover shows on the route view once it is uncovered, then on 最愛",
  async (c) => {
    render(App);
    await openT105();
    const failAdd = deferred();
    favoriteGate = failAdd.promise;
    starChangeFailure = { kind: "notSaved", message: "最愛沒有存成功" };
    await fireEvent.click(
      screen.getByRole("button", { name: "把 T105 加入最愛" }),
    );
    await c.open();

    failAdd.resolve();
    await new Promise((resolve) => setTimeout(resolve, 0));
    await pressEsc();
    expect(
      await screen.findByRole("button", { name: "把 T105 加入最愛" }),
    ).toBeTruthy();
    expect(shownMessages()).toEqual(["最愛沒有存成功"]);
    await pressEsc();

    expect(
      await screen.findByRole("heading", { name: "復興中正路口(桃園火車站)" }),
    ).toBeTruthy();
    expect(shownMessages()).toEqual(["最愛沒有存成功"]);
  },
);

test("a rider with only Route Favorites opens on 最愛 without asking for a location", async () => {
  savedRoutes = [T105_ROUTE_FAVORITE];
  backend({ permission: "granted" });
  render(App);

  await screen.findByText("點開看全線到站時間");
  await new Promise((resolve) => setTimeout(resolve, 0));

  expect(navItem("最愛").getAttribute("aria-current")).toBe("page");
  expect(sent.some((s) => s.cmd.endsWith("get_current_position"))).toBe(false);
});

test("removing the last Station Favorite on 最愛 drops its Station while a Route Favorite stays", async () => {
  saved = [T105_AT_13209];
  savedRoutes = [T105_ROUTE_FAVORITE];
  render(App);
  await screen.findByRole("link", { name: /^復興中正路口\(桃園火車站\)/ });
  const rowStar = screen
    .getAllByRole("button", { name: "從最愛移除 T105" })
    .find((b) => b.closest(".saved-route") === null);
  if (!rowStar) throw new Error("no Station row star");

  await fireEvent.click(rowStar);

  await waitFor(() => expect(asked("remove_favorite")).toBe(true));
  await waitFor(() =>
    expect(
      screen.queryByRole("link", { name: /^復興中正路口\(桃園火車站\)/ }),
    ).toBeNull(),
  );
  expect(screen.getByText("點開看全線到站時間")).toBeTruthy();
});

test("a Route Favorite opens on 最愛 and its row opens the Route; back returns to 最愛", async () => {
  savedRoutes = [T105_ROUTE_FAVORITE];
  render(App);

  await fireEvent.click(await screen.findByRole("link", { name: /^T105/ }));
  expect(
    await screen.findByRole("heading", { name: "往 桃園區公所" }),
  ).toBeTruthy();
  expect(screen.getByRole("button", { name: "從最愛移除 T105" })).toBeTruthy();
  await fireEvent.click(screen.getByRole("button", { name: "回到最愛" }));

  expect(await screen.findByText("點開看全線到站時間")).toBeTruthy();
  expect(navItem("最愛").getAttribute("aria-current")).toBe("page");
});

test("a star fills at once, and empties again when saving fails", async () => {
  const failSave = deferred();
  favoriteGate = failSave.promise;
  starChangeFailure = { kind: "notSaved", message: "最愛沒有存成功" };
  render(App);
  await fireEvent.click(await screen.findByText("復興中正路口(桃園火車站)"));

  await fireEvent.click(
    await screen.findByRole("button", { name: "把 T105 加入最愛" }),
  );

  expect(screen.getByRole("button", { name: "從最愛移除 T105" })).toBeTruthy();
  failSave.resolve();
  expect(
    await screen.findByRole("button", { name: "把 T105 加入最愛" }),
  ).toBeTruthy();
  expect(screen.getByText("最愛沒有存成功")).toBeTruthy();
});

test("a star empties at once, and fills again when removing fails", async () => {
  saved = [T105_AT_13209];
  const failRemove = deferred();
  render(App);
  const star = await screen.findByRole("button", { name: "從最愛移除 T105" });
  favoriteGate = failRemove.promise;
  starChangeFailure = { kind: "notSaved", message: "最愛沒有存成功" };

  await fireEvent.click(star);

  expect(screen.getByRole("button", { name: "把 T105 加入最愛" })).toBeTruthy();
  failRemove.resolve();
  expect(
    await screen.findByRole("button", { name: "從最愛移除 T105" }),
  ).toBeTruthy();
  expect(screen.getByText("最愛沒有存成功")).toBeTruthy();
});

test("the × closes a star's failure on 最愛 without saving again", async () => {
  starChangeFailure = { kind: "notSaved", message: "最愛沒有存成功" };
  render(App);
  await fireEvent.click(await screen.findByText("復興中正路口(桃園火車站)"));
  await fireEvent.click(
    await screen.findByRole("button", { name: "把 T105 加入最愛" }),
  );
  await waitFor(() => expect(shownMessages()).toEqual(["最愛沒有存成功"]));

  await fireEvent.click(screen.getByRole("button", { name: "關閉訊息" }));

  expect(shownMessages()).toEqual([]);
  expect(asks("add_favorite")).toHaveLength(1);
});

test("one × on 最愛 closes every failure 最愛 shows", async () => {
  starChangeFailure = { kind: "notSaved", message: "最愛沒有存成功" };
  render(App);
  await fireEvent.click(await screen.findByText("復興中正路口(桃園火車站)"));
  await fireEvent.click(
    await screen.findByRole("button", { name: "把 T105 加入最愛" }),
  );
  await waitFor(() => expect(shownMessages()).toEqual(["最愛沒有存成功"]));
  await starT105FromSearch();
  await waitFor(() => expect(asked("add_route_favorite")).toBe(true));
  await fireEvent.click(navItem("最愛"));
  await waitFor(() => expect(shownMessages()).toEqual(["最愛沒有存成功"]));

  await fireEvent.click(screen.getByRole("button", { name: "關閉訊息" }));

  expect(shownMessages()).toEqual([]);
});
test("the × closes a Route star's failure on its route view, and it does not move to 最愛", async () => {
  starChangeFailure = { kind: "notSaved", message: "最愛沒有存成功" };
  render(App);
  await starT105FromSearch();
  await waitFor(() => expect(shownMessages()).toEqual(["最愛沒有存成功"]));

  await fireEvent.click(screen.getByRole("button", { name: "關閉訊息" }));

  expect(shownMessages()).toEqual([]);
  await fireEvent.click(navItem("最愛"));
  expect(
    await screen.findByRole("heading", { name: "還沒有最愛" }),
  ).toBeTruthy();
  expect(shownMessages()).toEqual([]);
});
test("an unexpected failure to save a star shows the app failure message", async () => {
  starChangeFailure = "invalid args `stopId` for command `add_favorite`";
  render(App);
  await fireEvent.click(await screen.findByText("復興中正路口(桃園火車站)"));

  await fireEvent.click(
    await screen.findByRole("button", { name: "把 T105 加入最愛" }),
  );

  expect(await screen.findByText("這個 app 出錯了，無法更新")).toBeTruthy();
  expect(screen.getByRole("button", { name: "把 T105 加入最愛" })).toBeTruthy();
});

test("an unexpected failure to load Favorites shows the app failure message on 附近", async () => {
  favoritesLoadFailure = "invalid args for command `favorites`";
  render(App);

  expect(await screen.findByText("這個 app 出錯了，無法更新")).toBeTruthy();
  expect(
    await screen.findByRole("link", { name: /大林延平路口/ }),
  ).toBeTruthy();
});

test("a Favorites file that cannot be read offers 再試一次 and no ×, and 再試一次 reads it again", async () => {
  favoritesLoadFailure = { kind: "unreadable", message: "讀不到最愛的檔案" };
  render(App);
  const retry = await screen.findByRole("button", { name: "再試一次" });
  expect(shownMessages()).toEqual(["讀不到最愛的檔案"]);
  expect(screen.queryByRole("button", { name: "關閉訊息" })).toBeNull();
  saved = [T105_AT_13209];
  favoritesLoadFailure = null;
  const read = deferred();
  favoritesLoadGate = read.promise;

  await fireEvent.click(retry);

  expect(asks("favorites")).toHaveLength(2);
  expect(retry.hasAttribute("disabled")).toBe(true);
  read.resolve();
  await waitFor(() => expect(shownMessages()).toEqual([]));
  await fireEvent.click(navItem("最愛"));
  expect(
    await screen.findByRole("button", { name: "從最愛移除 T105" }),
  ).toBeTruthy();
});

test("the first Favorites load answering after a change keeps the change's list", async () => {
  const load = deferred();
  favoritesLoadGate = load.promise;
  render(App);
  await starT105FromSearch();
  await waitFor(() => expect(asked("add_route_favorite")).toBe(true));

  load.resolve();

  await waitFor(() =>
    expect(navItem("最愛").getAttribute("aria-current")).toBe("page"),
  );
  const routeStar = screen.getByRole("button", { name: "從最愛移除 T105" });
  expect(routeStar.getAttribute("aria-pressed")).toBe("true");
});

test("a first Favorites load that fails after a change answered opens on 最愛 with no error", async () => {
  const load = deferred();
  favoritesLoadGate = load.promise;
  favoritesLoadFailure = "invalid args for command `favorites`";
  render(App);
  await starT105FromSearch();
  await waitFor(() => expect(asked("add_route_favorite")).toBe(true));

  load.resolve();

  await waitFor(() =>
    expect(navItem("最愛").getAttribute("aria-current")).toBe("page"),
  );
  await fireEvent.click(navItem("最愛"));
  expect(await screen.findByText("點開看全線到站時間")).toBeTruthy();
  expect(screen.queryByText("這個 app 出錯了，無法更新")).toBeNull();
});

test("a Route head star that fails after the rider left the route shows why on 最愛", async () => {
  render(App);
  const starAnswer = deferred();
  favoriteGate = starAnswer.promise;
  starChangeFailure = { kind: "notSaved", message: "最愛沒有存成功" };
  await starT105FromSearch();
  await fireEvent.click(navItem("最愛"));
  await screen.findByRole("heading", { name: "還沒有最愛" });

  starAnswer.resolve();

  expect(await screen.findByText("最愛沒有存成功")).toBeTruthy();
});

test("a first Favorites load that fails after a Station Favorite was saved still finds the rider", async () => {
  backend({ permission: "granted" });
  const load = deferred();
  favoritesLoadGate = load.promise;
  favoritesLoadFailure = "invalid args for command `favorites`";
  render(App);
  await searchFor("東山");
  await fireEvent.click(screen.getByRole("button", { name: "東山里" }));
  await fireEvent.click(
    await screen.findByRole("button", { name: "把 T105 加入最愛" }),
  );
  await waitFor(() => expect(asked("add_favorite")).toBe(true));
  const fixes = () =>
    sent.filter((s) => s.cmd.endsWith("get_current_position"));
  expect(fixes()).toHaveLength(0);

  load.resolve();

  await waitFor(() => expect(fixes()).toHaveLength(1));
  expect(navItem("最愛").getAttribute("aria-current")).toBe("page");
});

test("a first Favorites load that fails after a change failed shows its own message once the rider closes the change's", async () => {
  const load = deferred();
  favoritesLoadGate = load.promise;
  favoritesLoadFailure = "invalid args for command `favorites`";
  render(App);
  await searchFor("東山");
  await fireEvent.click(screen.getByRole("button", { name: "東山里" }));
  starChangeFailure = { kind: "notSaved", message: "最愛沒有存成功" };
  await fireEvent.click(
    await screen.findByRole("button", { name: "把 T105 加入最愛" }),
  );
  await waitFor(() => expect(shownMessages()).toEqual(["最愛沒有存成功"]));

  load.resolve();
  await waitFor(() => expect(asks("favorites")).toHaveLength(1));
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(shownMessages()).toEqual(["最愛沒有存成功"]);

  await fireEvent.click(screen.getByRole("button", { name: "關閉訊息" }));

  expect(await screen.findByRole("button", { name: "再試一次" })).toBeTruthy();
  expect(shownMessages()).toEqual(["這個 app 出錯了，無法更新"]);
});

test("a fix that lands after the rider opened 附近 asks 附近 again for it", async () => {
  vi.useFakeTimers();
  saved = [T105_AT_13209];
  backend({ permission: "granted" });
  const fixLands = deferred();
  fixGate = fixLands.promise;
  render(App);
  await vi.advanceTimersByTimeAsync(0);
  await fireEvent.click(navItem("附近"));
  await vi.advanceTimersByTimeAsync(0);
  expect(asks("nearby")).toEqual([{ at: TAOYUAN_STATION, priority: "tap" }]);

  fixLands.resolve();
  await vi.advanceTimersByTimeAsync(0);

  expect(asks("nearby")).toEqual([
    { at: TAOYUAN_STATION, priority: "tap" },
    { at: RIDER, priority: "tap" },
  ]);
});

test("a fix that lands after the rider left 附近 does not poll 附近", async () => {
  vi.useFakeTimers();
  saved = [T105_AT_13209];
  backend({ permission: "granted" });
  const fixLands = deferred();
  fixGate = fixLands.promise;
  render(App);
  await vi.advanceTimersByTimeAsync(0);
  await fireEvent.click(navItem("附近"));
  await vi.advanceTimersByTimeAsync(0);
  await fireEvent.click(navItem("最愛"));
  const before = asks("nearby").length;

  fixLands.resolve();
  await vi.advanceTimersByTimeAsync(60_000);

  expect(asks("nearby")).toHaveLength(before);
});

test("搜尋這個區域 shows on 附近 and searches the Map centre", async () => {
  localStorage.setItem("mapCentre", JSON.stringify(FAR_CENTRE));
  backend({ permission: "granted" });
  render(App);
  const searchArea = await screen.findByRole("button", {
    name: "搜尋這個區域",
  });

  await fireEvent.click(searchArea);

  await vi.waitFor(() =>
    expect(asks("nearby").at(-1)).toEqual({ at: FAR_CENTRE, priority: "tap" }),
  );
});

test("搜尋這個區域 never shows on search results or a route view", async () => {
  localStorage.setItem("mapCentre", JSON.stringify(FAR_CENTRE));
  backend({ permission: "granted" });
  render(App);
  await screen.findByRole("button", { name: "搜尋這個區域" });

  await searchFor("T1");
  expect(screen.queryByRole("button", { name: "搜尋這個區域" })).toBeNull();
  await fireEvent.click(screen.getByRole("button", { name: /^T105/ }));
  await screen.findByRole("heading", { name: "往 桃園區公所" });

  expect(screen.queryByRole("button", { name: "搜尋這個區域" })).toBeNull();
});

test("搜尋這個區域 never shows on 最愛", async () => {
  localStorage.setItem("mapCentre", JSON.stringify(FAR_CENTRE));
  saved = [T105_AT_13209];
  onAndroid();
  backend({ permission: "granted" });
  render(App);
  await screen.findByText("復興中正路口(桃園火車站)");
  await vi.waitFor(() =>
    expect(screen.getByRole("button", { name: "回到我的位置" })).toBeTruthy(),
  );

  expect(screen.queryByRole("button", { name: "搜尋這個區域" })).toBeNull();
});

test("a foreground fix that lands after the rider opened 附近 asks again", async () => {
  vi.useFakeTimers();
  saved = [T105_AT_13209];
  backend({ permission: "granted" });
  render(App);
  await vi.advanceTimersByTimeAsync(0);
  const fixLands = deferred();
  fixGate = fixLands.promise;
  fixAt = FAR_CENTRE;
  backgroundThenForeground();
  await fireEvent.click(navItem("附近"));
  await vi.advanceTimersByTimeAsync(0);
  expect(asks("nearby")).toEqual([{ at: RIDER, priority: "tap" }]);

  fixLands.resolve();
  await vi.advanceTimersByTimeAsync(0);

  expect(asks("nearby")).toEqual([
    { at: RIDER, priority: "tap" },
    { at: FAR_CENTRE, priority: "tap" },
  ]);
});

async function pressEsc(): Promise<void> {
  await fireEvent.keyDown(window, { key: "Escape" });
}

test("Esc walks back Route, then Station, to Home", async () => {
  render(App);
  await fireEvent.click(
    await screen.findByRole("link", { name: /^復興中正路口\(桃園火車站\)/ }),
  );
  await fireEvent.click(
    await screen.findByText("T105", { selector: ".tb-pill" }),
  );
  await screen.findByRole("heading", { name: "往 桃園區公所" });

  await pressEsc();
  expect(
    await screen.findByRole("heading", { name: "復興中正路口(桃園火車站)" }),
  ).toBeTruthy();
  await pressEsc();

  expect(
    await screen.findByRole("link", { name: /大林延平路口/ }),
  ).toBeTruthy();
});

test("back restores the sheet and scroll of the screen under it", async () => {
  render(App);
  const sheet = screen.getByRole("region", { name: "附近" });
  const list = sheet.querySelector(".content");
  if (!list) throw new Error("no sheet content");
  await fireEvent.click(screen.getByRole("button", { name: "展開面板" }));
  list.scrollTop = 200;
  await fireEvent.click(
    await screen.findByRole("link", { name: /^復興中正路口\(桃園火車站\)/ }),
  );
  await screen.findByRole("heading", { name: "復興中正路口(桃園火車站)" });
  list.scrollTop = 80;
  await fireEvent.click(
    await screen.findByText("T105", { selector: ".tb-pill" }),
  );
  list.scrollTop = 0;

  await pressEsc();
  await screen.findByRole("heading", { name: "復興中正路口(桃園火車站)" });
  await waitFor(() => expect(list.scrollTop).toBe(80));
  expect(sheet.style.height).toBe("var(--sheet-station)");
  await pressEsc();

  await screen.findByRole("link", { name: /大林延平路口/ });
  await waitFor(() => expect(list.scrollTop).toBe(200));
  expect(sheet.style.height).toBe("var(--sheet-full)");
});

function sheetContent(region: string): HTMLElement {
  const list = screen
    .getByRole("region", { name: region })
    .querySelector<HTMLElement>(".content");
  if (!list) throw new Error("no sheet content");
  return list;
}

function clampScrollLike(list: HTMLElement, laidOut: () => boolean): void {
  let top = 0;
  Object.defineProperty(list, "scrollTop", {
    configurable: true,
    get: () => top,
    set: (v: number) => (top = laidOut() ? v : 0),
  });
}

test("back to a Route page from its timetable keeps the Stops' scroll", async () => {
  render(App);
  await openT105();
  const list = sheetContent("路線 T105");
  await screen.findByRole("region", { name: "我這站" });
  clampScrollLike(
    list,
    () => !!screen.queryByRole("region", { name: "我這站" }),
  );
  list.scrollTop = 200;
  await fireEvent.click(
    await screen.findByRole("button", { name: /今天 首班 05:25/ }),
  );
  await screen.findByRole("region", { name: "時刻表" });
  routeGate = new Promise(() => {});

  await pressEsc();

  await screen.findByRole("region", { name: "我這站" });
  await waitFor(() => expect(list.scrollTop).toBe(200));
});

test("候車's route list that failed to load is asked again, then no more", async () => {
  vi.useFakeTimers();
  routesFailure = { kind: "offline", message: "沒有網路連線" };
  render(App);
  await fireEvent.click(navItem("候車"));
  await vi.advanceTimersByTimeAsync(0);
  expect(screen.getByText("沒有網路連線")).toBeTruthy();
  routesFailure = null;

  await vi.advanceTimersByTimeAsync(20_000);

  expect(screen.getByRole("group", { name: "全部路線" })).toBeTruthy();
  await vi.advanceTimersByTimeAsync(600_000);
  expect(asks("routes")).toHaveLength(2);
});

test("back to 候車's route list keeps its scroll and its 路線號碼 filter", async () => {
  render(App);
  await screen.findByRole("link", { name: /大林延平路口/ });
  await fireEvent.click(navItem("候車"));
  await screen.findByRole("group", { name: "全部路線" });
  const list = sheetContent("候車");
  clampScrollLike(
    list,
    () => !!screen.queryByRole("group", { name: "全部路線" }),
  );
  const box = screen.getByRole("searchbox", { name: "路線號碼" });
  await fireEvent.input(box, { target: { value: "T" } });
  list.scrollTop = 200;
  await fireEvent.click(
    within(await screen.findByRole("group", { name: "全部路線" })).getByRole(
      "button",
      { name: "T105" },
    ),
  );
  await screen.findByRole("heading", { name: "往 桃園區公所" });
  routeGate = new Promise(() => {});

  await pressEsc();

  expect(await pillsIn("全部路線")).toEqual(["T105"]);
  expect(
    screen.getByRole<HTMLInputElement>("searchbox", { name: "路線號碼" }).value,
  ).toBe("T");
  await waitFor(() => expect(list.scrollTop).toBe(200));
});

test("back to search results shows them at once, with no new list request", async () => {
  render(App);
  await searchFor("T1");
  const list = sheetContent("搜尋");
  clampScrollLike(
    list,
    () => !!screen.queryByRole("list", { name: "搜尋結果" }),
  );
  list.scrollTop = 200;
  await fireEvent.click(screen.getByRole("button", { name: /^T105/ }));
  await screen.findByRole("heading", { name: "往 桃園區公所" });
  routeGate = new Promise(() => {});
  const listsAsked = asks("routes").length + asks("stations").length;

  await pressEsc();

  expect(screen.getByRole("button", { name: /^T105/ })).toBeTruthy();
  expect(asks("routes").length + asks("stations").length).toBe(listsAsked);
  await waitFor(() => expect(list.scrollTop).toBe(200));
});

test("on the desktop, the map's route chips still age under the timetable", async () => {
  fakeGpu.missing = false;
  window.innerWidth = 1280;
  const [shown] = ROUTE_T105.directions;
  if (!shown) throw new Error("no direction");
  const bus: Vehicle = {
    plate: "EAL-2518",
    position: { lat: 24.990577, lon: 121.313636 },
    gpsTime: "2026-12-10T08:40:07Z",
    positionAgeS: 2,
    afterStop: 0,
    speedKmh: 0,
    accessible: false,
  };
  routeAnswer = { ...ROUTE_T105, directions: [{ ...shown, vehicles: [bus] }] };
  vi.useFakeTimers();
  render(App);
  await vi.advanceTimersByTimeAsync(0);
  maps.at(-1)?.loadStyle();
  await fireEvent.click(
    screen.getByRole("link", { name: /^復興中正路口\(桃園火車站\)/ }),
  );
  await vi.advanceTimersByTimeAsync(0);
  await fireEvent.click(screen.getByText("T105", { selector: ".tb-pill" }));
  await vi.advanceTimersByTimeAsync(0);
  const chip = (): Element | null =>
    document.querySelector(".mapbox .tb-bus.chip");
  expect(chip()?.classList.contains("is-old")).toBe(false);

  await fireEvent.click(
    screen.getByRole("button", { name: /今天 首班 05:25/ }),
  );
  routeGate = new Promise(() => {});
  await vi.advanceTimersByTimeAsync(61_000);

  expect(screen.getByRole("heading", { name: "時刻表" })).toBeTruthy();
  expect(chip()?.classList.contains("is-old")).toBe(true);
});

test("back closes an open Evidence panel before its Station", async () => {
  render(App);
  await fireEvent.click(
    await screen.findByRole("link", { name: /^復興中正路口\(桃園火車站\)/ }),
  );
  await screen.findByRole("heading", { name: "復興中正路口(桃園火車站)" });
  const opener = screen
    .getByRole("region", { name: "附近" })
    .querySelector("[aria-expanded]");
  if (!opener) throw new Error("no opener");
  await fireEvent.click(opener);
  expect(await screen.findByText("EAL-0573")).toBeTruthy();

  await pressEsc();

  await waitFor(() => expect(screen.queryByText("EAL-0573")).toBeNull());
  expect(opener.getAttribute("aria-expanded")).toBe("false");
  expect(
    screen.getByRole("heading", { name: "復興中正路口(桃園火車站)" }),
  ).toBeTruthy();
  await pressEsc();
  expect(
    await screen.findByRole("link", { name: /大林延平路口/ }),
  ).toBeTruthy();
});

test("the mouse back button closes the Station like Esc", async () => {
  render(App);
  await fireEvent.click(
    await screen.findByRole("link", { name: /^復興中正路口\(桃園火車站\)/ }),
  );
  await screen.findByRole("heading", { name: "復興中正路口(桃園火車站)" });

  await fireEvent.mouseUp(window, { button: 3 });

  expect(
    await screen.findByRole("link", { name: /大林延平路口/ }),
  ).toBeTruthy();
});

async function openT105(): Promise<void> {
  await fireEvent.click(
    await screen.findByRole("link", { name: /^復興中正路口\(桃園火車站\)/ }),
  );
  await fireEvent.click(
    await screen.findByText("T105", { selector: ".tb-pill" }),
  );
  await screen.findByRole("heading", { name: "往 桃園區公所" });
}

test("Esc clears a Stop picked on the route before it closes the route", async () => {
  render(App);
  await openT105();
  await fireEvent.click(screen.getByRole("button", { name: /^桃園火車站/ }));

  await pressEsc();
  expect(screen.getByRole("heading", { name: "往 桃園區公所" })).toBeTruthy();
  await pressEsc();

  expect(
    await screen.findByRole("heading", { name: "復興中正路口(桃園火車站)" }),
  ).toBeTruthy();
});

test("the times row opens the timetable full height; back returns to the route", async () => {
  render(App);
  await openT105();

  await fireEvent.click(
    await screen.findByRole("button", { name: /今天 首班 05:25/ }),
  );

  const sheet = screen.getByRole("region", { name: "時刻表" });
  expect(sheet.style.height).toBe("var(--sheet-full)");
  expect(within(sheet).getByRole("heading", { name: "時刻表" })).toBeTruthy();
  expect(
    within(sheet).getByText("往 桃園區公所 · 起站桃園火車站"),
  ).toBeTruthy();
  await fireEvent.click(screen.getByRole("button", { name: "回到路線 T105" }));
  expect(
    await screen.findByRole("heading", { name: "往 桃園區公所" }),
  ).toBeTruthy();
  expect(screen.getByRole("region", { name: "路線 T105" }).style.height).toBe(
    "var(--sheet-half)",
  );
});

function t105Days(...days: [number, string[]][]): Timetable {
  const departures = (times: string[]) =>
    times.map((t) => ({
      hour: Number(t.slice(0, 2)),
      minute: Number(t.slice(3)),
    }));
  return {
    directions: [
      {
        routeId: "LHY10501",
        days: days.map(([weekday, times]) => ({
          weekday,
          departures: departures(times),
        })),
      },
    ],
  };
}

const SUNDAY = [7, ["06:00", "21:00"]] satisfies [number, string[]];
const MONDAY = [1, ["05:25", "05:36", "05:44"]] satisfies [number, string[]];
const TUESDAY = [2, ["05:30"]] satisfies [number, string[]];

async function openT105TimetableAt(time: string): Promise<void> {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(time));
  render(App);
  await vi.advanceTimersByTimeAsync(0);
  await fireEvent.click(
    screen.getByRole("link", { name: /^復興中正路口\(桃園火車站\)/ }),
  );
  await vi.advanceTimersByTimeAsync(0);
  await fireEvent.click(screen.getByText("T105", { selector: ".tb-pill" }));
  await vi.advanceTimersByTimeAsync(0);
  await fireEvent.click(
    screen.getByRole("button", { name: /今天 首班 06:00/ }),
  );
  await vi.advanceTimersByTimeAsync(0);
}

function nextDepartureShown(): string {
  const next = document.querySelector("[aria-current='time']");
  const hour = next?.closest(".hour")?.querySelector(".hour-label");
  return `${hour?.textContent ?? ""}:${next?.textContent?.trim() ?? ""}`;
}

test("a timetable left open past Taipei midnight turns to the new day", async () => {
  timetableOn = (date) =>
    Promise.resolve(
      date === "2026-12-13"
        ? t105Days(SUNDAY, MONDAY)
        : t105Days(MONDAY, TUESDAY),
    );
  await openT105TimetableAt("2026-12-13T15:59:30Z"); // Sun 23:59:30 in Taipei
  expect(screen.getByRole("radio", { name: "今天（週日）" })).toBeTruthy();

  await vi.advanceTimersByTimeAsync(60_000); // Mon 00:00:30 in Taipei

  const today = screen.getByRole("radio", { name: "今天（週一）" });
  expect(today.getAttribute("aria-checked")).toBe("true");
  expect(screen.getByRole("radio", { name: "明天（週二）" })).toBeTruthy();
  expect(nextDepartureShown()).toBe("05:25");
  expect(screen.getByText(/共 3 班。$/)).toBeTruthy();
});

test("past midnight with no new timetable, yesterday's 明天 becomes 今天", async () => {
  timetableOn = (date) =>
    date === "2026-12-13"
      ? Promise.resolve(t105Days(SUNDAY, MONDAY))
      : Promise.reject({ kind: "offline", message: "沒有網路連線" });
  await openT105TimetableAt("2026-12-13T15:59:30Z"); // Sun 23:59:30 in Taipei

  await vi.advanceTimersByTimeAsync(60_000); // Mon 00:00:30 in Taipei

  expect(asks("timetable")).toContainEqual(
    expect.objectContaining({ date: "2026-12-14" }),
  );
  const days = screen.getAllByRole("radio").map((r) => r.textContent?.trim());
  expect(days).toEqual(["今天（週一）"]);
  expect(nextDepartureShown()).toBe("05:25");
});

test("on a desktop the timetable's ‹ 返回（Esc） returns to the route", async () => {
  window.innerWidth = 1280;
  render(App);
  await openT105();
  await fireEvent.click(
    await screen.findByRole("button", { name: /今天 首班 05:25/ }),
  );
  await screen.findByRole("heading", { name: "時刻表" });

  const back = screen.getByRole("button", { name: "返回" });
  expect(back.title).toBe("返回（Esc）");
  await fireEvent.click(back);

  expect(
    await screen.findByRole("heading", { name: "往 桃園區公所" }),
  ).toBeTruthy();
});

test("Esc closes the timetable before the route", async () => {
  render(App);
  await openT105();
  await fireEvent.click(
    await screen.findByRole("button", { name: /今天 首班 05:25/ }),
  );
  await screen.findByRole("heading", { name: "時刻表" });

  await pressEsc();
  expect(
    await screen.findByRole("heading", { name: "往 桃園區公所" }),
  ).toBeTruthy();
  await pressEsc();
  expect(
    await screen.findByRole("heading", { name: "復興中正路口(桃園火車站)" }),
  ).toBeTruthy();
});

function onAndroid(): void {
  vi.spyOn(navigator, "userAgent", "get").mockReturnValue(
    "Mozilla/5.0 (Linux; Android) AppleWebKit/537.36 (KHTML, like Gecko)",
  );
}

function onIos(): void {
  vi.spyOn(navigator, "userAgent", "get").mockReturnValue(
    "Mozilla/5.0 (iPhone; CPU iPhone OS like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko)",
  );
}

async function androidBack(): Promise<void> {
  const handler = await waitFor(() => {
    if (!systemBack) throw new Error("no back-button listener");
    return systemBack;
  });
  handler.onmessage({ canGoBack: false });
}

test("on Android back walks the stack, and at Home the system takes it", async () => {
  onAndroid();
  render(App);
  await screen.findByRole("link", { name: /大林延平路口/ });
  expect(systemBack).toBeNull();
  await fireEvent.click(
    screen.getByRole("link", { name: /^復興中正路口\(桃園火車站\)/ }),
  );
  await fireEvent.click(
    await screen.findByText("T105", { selector: ".tb-pill" }),
  );
  await screen.findByRole("heading", { name: "往 桃園區公所" });

  await androidBack();
  await screen.findByRole("heading", { name: "復興中正路口(桃園火車站)" });
  await androidBack();
  await screen.findByRole("link", { name: /大林延平路口/ });

  await waitFor(() => expect(systemBack).toBeNull());
});

test("switching tabs clears Station, Route and timetable; back at the root leaves", async () => {
  onAndroid();
  render(App);
  await openT105();
  await fireEvent.click(
    await screen.findByRole("button", { name: /今天 首班 05:25/ }),
  );
  await screen.findByRole("heading", { name: "時刻表" });

  await fireEvent.click(navItem("候車"));

  expect(screen.getByRole("region", { name: "候車" })).toBeTruthy();
  expect(navItem("候車").getAttribute("aria-current")).toBe("page");
  await waitFor(() => expect(systemBack).toBeNull());
  await fireEvent.click(navItem("附近"));
  expect(
    await screen.findByRole("link", { name: /大林延平路口/ }),
  ).toBeTruthy();
  expect(
    screen.queryByRole("heading", { name: "復興中正路口(桃園火車站)" }),
  ).toBeNull();
});

test("switching tabs clears search and 設定", async () => {
  render(App);
  await fireEvent.click(screen.getByRole("button", { name: "設定" }));
  await screen.findByRole("region", { name: "設定" });

  await fireEvent.click(navItem("最愛"));
  expect(screen.getByRole("region", { name: "最愛" })).toBeTruthy();
  screen.getByRole("searchbox", { name: "搜尋路線或站名" }).focus();
  await screen.findByRole("region", { name: "搜尋" });
  await fireEvent.click(navItem("候車"));

  expect(screen.getByRole("region", { name: "候車" })).toBeTruthy();
  expect(screen.getByRole("button", { name: "設定" })).toBeTruthy();
});

test("re-tapping the shown tab returns to its root, scrolled to the top", async () => {
  render(App);
  const sheet = screen.getByRole("region", { name: "附近" });
  const list = sheet.querySelector(".content");
  if (!list) throw new Error("no sheet content");
  await fireEvent.click(screen.getByRole("button", { name: "展開面板" }));
  list.scrollTop = 200;

  await fireEvent.click(navItem("附近"));
  expect(list.scrollTop).toBe(0);
  await fireEvent.click(
    await screen.findByRole("link", { name: /^復興中正路口\(桃園火車站\)/ }),
  );
  await screen.findByRole("heading", { name: "復興中正路口(桃園火車站)" });
  list.scrollTop = 80;
  await fireEvent.click(navItem("附近"));

  expect(
    await screen.findByRole("link", { name: /大林延平路口/ }),
  ).toBeTruthy();
  expect(list.scrollTop).toBe(0);
  expect(sheet.style.height).toBe("var(--sheet-full)");
});

async function pillsIn(name: string): Promise<string[]> {
  const group = await screen.findByRole("group", { name });
  return within(group)
    .getAllByRole("button")
    .map((b) => b.textContent?.trim() ?? "");
}

test("the empty 候車 tab lists recent and favourite Routes, then all by number", async () => {
  saved = [T105_AT_13209];
  render(App);
  await screen.findByText("復興中正路口(桃園火車站)");
  await searchFor("9023");
  await fireEvent.click(screen.getByRole("button", { name: /^9023/ }));
  await screen.findByRole("region", { name: "路線 9023" });

  await fireEvent.click(navItem("候車"));

  expect(
    screen.getByText("還沒有在等的車：選一條路線，再選站牌。"),
  ).toBeTruthy();
  expect(screen.getByRole("searchbox", { name: "路線號碼" })).toBeTruthy();
  expect(await pillsIn("最近與最愛")).toEqual(["9023", "T105"]);
  expect(await pillsIn("全部路線")).toEqual([
    "1",
    "101",
    "5057A",
    "9023",
    "T105",
  ]);
});

test("a Route Favorite is among the 最近與最愛 pills on the empty 候車 tab", async () => {
  savedRoutes = [T105_ROUTE_FAVORITE];
  render(App);
  await screen.findByText("點開看全線到站時間");

  await fireEvent.click(navItem("候車"));

  expect(await pillsIn("最近與最愛")).toEqual(["T105"]);
});

test("the 候車 pills show the loading skeleton until the route list arrives", async () => {
  const listLands = deferred();
  render(App);
  await screen.findByRole("link", { name: /大林延平路口/ });
  routeGate = listLands.promise;

  await fireEvent.click(navItem("候車"));
  await waitFor(() => expect(asked("routes")).toBe(true));
  expect(screen.getByLabelText("載入中")).toBeTruthy();
  listLands.resolve();

  expect(await pillsIn("全部路線")).toContain("1");
  expect(screen.queryByLabelText("載入中")).toBeNull();
});

test("a failed route list on 候車 shows its message instead of skeleton rows", async () => {
  routesFailure = { kind: "offline", message: "沒有網路連線" };
  render(App);
  await screen.findByRole("link", { name: /大林延平路口/ });

  await fireEvent.click(navItem("候車"));

  expect(await screen.findByText("沒有網路連線")).toBeTruthy();
  expect(screen.queryByLabelText("載入中")).toBeNull();
});

test("search after a failed 候車 route list asks for the list again", async () => {
  routesFailure = { kind: "offline", message: "沒有網路連線" };
  render(App);
  await screen.findByRole("link", { name: /大林延平路口/ });
  await fireEvent.click(navItem("候車"));
  await screen.findByText("沒有網路連線");
  routesFailure = null;

  expect(await searchFor("1")).toEqual([
    "1 中壢 - 桃園",
    "101 桃園巨蛋 - 果菜市場",
  ]);
});

test("an unexpected route list failure on 候車 shows the app failure message", async () => {
  routesFailure = "invalid args `priority` for command `routes`";
  render(App);
  await screen.findByRole("link", { name: /大林延平路口/ });

  await fireEvent.click(navItem("候車"));

  expect(await screen.findByText("這個 app 出錯了，無法更新")).toBeTruthy();
  expect(screen.queryByLabelText("載入中")).toBeNull();
});

test("typing a number narrows the 候車 pills by prefix, 台 and 臺 alike", async () => {
  saved = [T105_AT_13209];
  routesAnswer = [
    ...ROUTES,
    { routeId: "T1", routeGroup: "T1", routeNo: "臺1", name: "桃園 - 臺北" },
  ];
  render(App);
  await screen.findByText("復興中正路口(桃園火車站)");
  await fireEvent.click(navItem("候車"));
  const box = screen.getByRole("searchbox", { name: "路線號碼" });

  await fireEvent.input(box, { target: { value: "1" } });
  expect(await pillsIn("全部路線")).toEqual(["1", "101"]);
  expect(screen.queryByRole("group", { name: "最近與最愛" })).toBeNull();
  await fireEvent.input(box, { target: { value: "台" } });
  expect(await pillsIn("全部路線")).toEqual(["臺1"]);
  await fireEvent.input(box, { target: { value: "t" } });
  expect(await pillsIn("最近與最愛")).toEqual(["T105"]);
});

test("a 候車 pill opens that Route's page, and back returns to 候車", async () => {
  render(App);
  await screen.findByRole("link", { name: /大林延平路口/ });
  await fireEvent.click(navItem("候車"));
  const all = await screen.findByRole("group", { name: "全部路線" });

  await fireEvent.click(within(all).getByRole("button", { name: "T105" }));

  expect(screen.getByRole("region", { name: "路線 T105" })).toBeTruthy();
  expect(
    await screen.findByRole("heading", { name: "往 桃園區公所" }),
  ).toBeTruthy();
  expect(asks("route")[0]).toEqual({
    group: "LHY10501",
    priority: "tap",
  });
  await fireEvent.click(screen.getByRole("button", { name: "回到候車" }));
  expect(await screen.findByRole("group", { name: "全部路線" })).toBeTruthy();
  expect(navItem("候車").getAttribute("aria-current")).toBe("page");
});

const WAIT_AT_13209 = {
  routeGroup: "LHY10501",
  routeId: "LHY10501",
  routeNo: "T105",
  stopId: "13209",
  stopName: "桃園火車站",
  destination: "桃園區公所",
  date: "2026-12-12",
};

function taipeiTime(iso: string): void {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(`${iso}+08:00`));
}

function storedWait(): unknown {
  return JSON.parse(localStorage.getItem("wait") ?? "null");
}

function mine(): HTMLElement {
  return screen.getByRole("region", { name: "我這站" });
}

function waitButton(label: string): HTMLElement {
  const button = screen.getByRole("button", {
    name: /^(在這等車|改等這站|等候中 ›)$/,
  });
  expect(button.textContent.trim()).toBe(label);
  return button;
}

test("a Station row's Route page shows 我這站 with its ETA; 在這等車 starts the Wait on 候車", async () => {
  taipeiTime("2026-12-12T00:30:00");
  render(App);
  await openT105();

  const row = await screen.findByRole("region", { name: "我這站" });
  expect(within(row).getByText("桃園火車站")).toBeTruthy();
  expect(within(row).getByText("4 分")).toBeTruthy();
  const button = waitButton("在這等車");
  expect(row.contains(button)).toBe(false);
  await fireEvent.click(button);

  expect(storedWait()).toEqual(WAIT_AT_13209);
  expect(navItem("候車").getAttribute("aria-current")).toBe("page");
  const card = screen.getByRole("region", { name: "候車" });
  expect(within(card).getByText("T105", { selector: ".tb-pill" })).toBeTruthy();
  expect(
    within(card).getByRole("heading", { name: "往 桃園區公所" }),
  ).toBeTruthy();
  expect(within(card).getByText("桃園火車站")).toBeTruthy();
  expect(await within(card).findByText("4 分")).toBeTruthy();
  expect(within(card).getByRole("button", { name: "停止等候" })).toBeTruthy();
});

test("在這等車 shows the Route page's answer and Data age while the Wait's own read is held", async () => {
  taipeiTime("2026-12-12T08:00:00");
  render(App);
  await openT105();
  await within(mine()).findByText("4 分");
  routeGate = new Promise(() => {});
  vi.setSystemTime(new Date("2026-12-12T08:00:30+08:00"));

  await fireEvent.click(waitButton("在這等車"));

  const card = screen.getByRole("region", { name: "候車" });
  expect(within(card).getByText("4 分")).toBeTruthy();
  expect(within(card).getByText("30 秒前更新")).toBeTruthy();
  expect(within(card).queryByLabelText("載入中")).toBeNull();
});

test("the Wait's own answer replaces the Route page's answer when it lands", async () => {
  taipeiTime("2026-12-12T08:00:00");
  render(App);
  await openT105();
  await within(mine()).findByText("4 分");
  const land = deferred();
  routeGate = land.promise;

  await fireEvent.click(waitButton("在這等車"));
  routeAnswer = {
    ...ROUTE_T105,
    directions: ROUTE_T105.directions.map((d) => ({
      ...d,
      stops: d.stops.map((s) => ({ ...s, eta: { kind: "minutes", value: 2 } })),
    })),
  };
  land.resolve();

  const card = screen.getByRole("region", { name: "候車" });
  expect(await within(card).findByText("2 分")).toBeTruthy();
  expect(within(card).queryByText("4 分")).toBeNull();
});

const ROUTE_T105_TWO_STOPS: Route = {
  ...ROUTE_T105,
  directions: ROUTE_T105.directions.map((d) => ({
    ...d,
    stops: [
      ...d.stops,
      {
        stopId: "13300",
        name: "桃園區公所",
        position: { lat: 24.993, lon: 121.301 },
        eta: { kind: "minutes", value: 9 },
        vehiclePlate: null,
        check: { kind: "unchecked" },
      },
    ],
  })),
};

test("a Route page from 候車 or search asks for a Stop until a Stop row is tapped", async () => {
  render(App);
  await screen.findByRole("link", { name: /大林延平路口/ });
  await fireEvent.click(navItem("候車"));
  const all = await screen.findByRole("group", { name: "全部路線" });
  await fireEvent.click(within(all).getByRole("button", { name: "T105" }));

  await screen.findByRole("region", { name: "我這站" });
  expect(within(mine()).getByText("點下方站牌，選你上車的站")).toBeTruthy();
  const button = waitButton("在這等車");
  expect(button.hasAttribute("disabled")).toBe(true);
  await fireEvent.click(screen.getByRole("button", { name: /^桃園火車站/ }));

  expect(within(mine()).getByText("桃園火車站")).toBeTruthy();
  expect(button.hasAttribute("disabled")).toBe(false);
  await fireEvent.click(navItem("附近"));
  await searchFor("t1");
  await fireEvent.click(screen.getByRole("button", { name: /^T105/ }));
  await screen.findByRole("region", { name: "我這站" });
  expect(within(mine()).getByText("點下方站牌，選你上車的站")).toBeTruthy();
});

test("a Stop picked on the Route page is still 我這站 after the timetable closes", async () => {
  render(App);
  await screen.findByRole("link", { name: /大林延平路口/ });
  await fireEvent.click(navItem("候車"));
  const all = await screen.findByRole("group", { name: "全部路線" });
  await fireEvent.click(within(all).getByRole("button", { name: "T105" }));
  await screen.findByRole("region", { name: "我這站" });
  await fireEvent.click(screen.getByRole("button", { name: /^桃園火車站/ }));
  expect(within(mine()).getByText("桃園火車站")).toBeTruthy();

  await fireEvent.click(
    await screen.findByRole("button", { name: /今天 首班 05:25/ }),
  );
  await screen.findByRole("heading", { name: "時刻表" });
  await fireEvent.click(screen.getByRole("button", { name: "回到路線 T105" }));

  await screen.findByRole("region", { name: "我這站" });
  expect(within(mine()).getByText("桃園火車站")).toBeTruthy();
  expect(waitButton("在這等車").hasAttribute("disabled")).toBe(false);
});

test.each([
  {
    over: "the timetable",
    open: async () =>
      fireEvent.click(
        await screen.findByRole("button", { name: /今天 首班 05:25/ }),
      ),
  },
  { over: "回報問題", open: () => report("站牌不對") },
  {
    over: "設定",
    open: () => fireEvent.click(screen.getByRole("button", { name: "設定" })),
  },
  { over: "search", open: () => searchFor("東山") },
])(
  "a Stop picked on a Station's Route page stays 我這站 after $over closes",
  async ({ open }) => {
    routeAnswer = ROUTE_T105_TWO_STOPS;
    render(App);
    await openT105();
    await screen.findByRole("region", { name: "我這站" });
    await fireEvent.click(screen.getByRole("button", { name: /^桃園區公所/ }));
    expect(within(mine()).getByText("桃園區公所")).toBeTruthy();

    await open();
    await pressEsc();

    await screen.findByRole("region", { name: "我這站" });
    expect(within(mine()).getByText("桃園區公所")).toBeTruthy();
    await fireEvent.click(waitButton("在這等車"));
    expect(storedWait()).toMatchObject({ stopId: "13300" });
  },
);

test("Esc on a Stop picked on a Station's Route page returns 我這站 to the Station's Stop", async () => {
  routeAnswer = ROUTE_T105_TWO_STOPS;
  render(App);
  await openT105();
  await screen.findByRole("region", { name: "我這站" });
  await fireEvent.click(screen.getByRole("button", { name: /^桃園區公所/ }));

  await pressEsc();

  expect(screen.getByRole("heading", { name: "往 桃園區公所" })).toBeTruthy();
  expect(within(mine()).getByText("桃園火車站")).toBeTruthy();
});

test("the 我這站 row shows that Stop's plate, position age and 已過 line", async () => {
  routeAnswer = route1({ cityHall: BACKED_BY_2518 });
  taipeiTime("2026-12-12T08:00:00");
  render(App);
  await fireEvent.click(navItem("候車"));
  const all = await screen.findByRole("group", { name: "全部路線" });
  await fireEvent.click(within(all).getByRole("button", { name: "1" }));
  await screen.findByRole("region", { name: "我這站" });

  await fireEvent.click(screen.getByRole("button", { name: /^桃園市政府/ }));

  expect(within(mine()).getByText("車牌 EAL-2518 · 位置 8 秒前")).toBeTruthy();
  expect(within(mine()).getByText("已過 新名人賞 · 還有 5 站")).toBeTruthy();
});

function textsBeforeSigns(element: HTMLElement): string[] {
  return within(element)
    .queryAllByRole("img", { name: "無障礙車" })
    .map((sign) => sign.previousSibling?.textContent?.trim() ?? "");
}

function withAccessible(vehicles: Vehicle[], plate: string): Vehicle[] {
  return vehicles.map((v) => ({ ...v, accessible: v.plate === plate }));
}

test.each([
  { plate: "EAL-2518", signs: ["EAL-2518", "EAL-2518"], mine: ["EAL-2518"] },
  { plate: "EAL-2513", signs: ["EAL-2513"], mine: [] },
])(
  "the Route page marks accessible $plate right after its plate",
  async ({ plate, signs, mine: mineSigns }) => {
    routeAnswer = route1({
      cityHall: BACKED_BY_2518,
      vehicles: withAccessible(ROUTE_1_VEHICLES, plate),
    });
    taipeiTime("2026-12-12T08:00:00");
    render(App);
    await fireEvent.click(navItem("候車"));
    const all = await screen.findByRole("group", { name: "全部路線" });
    await fireEvent.click(within(all).getByRole("button", { name: "1" }));
    await screen.findByRole("region", { name: "我這站" });

    await fireEvent.click(screen.getByRole("button", { name: /^桃園市政府/ }));

    expect(textsBeforeSigns(screen.getByRole("main"))).toEqual(signs);
    expect(textsBeforeSigns(mine())).toEqual(mineSigns);
  },
);

test("an aging bus position shows once in the 我這站 row, on the plate line", async () => {
  routeAnswer = route1({
    cityHall: BACKED_BY_2518,
    vehicles: ROUTE_1_VEHICLES.map((v) =>
      v.plate === "EAL-2518" ? { ...v, positionAgeS: 64 } : v,
    ),
  });
  taipeiTime("2026-12-12T08:00:00");
  render(App);
  await fireEvent.click(navItem("候車"));
  const all = await screen.findByRole("group", { name: "全部路線" });
  await fireEvent.click(within(all).getByRole("button", { name: "1" }));
  await screen.findByRole("region", { name: "我這站" });

  await fireEvent.click(screen.getByRole("button", { name: /^桃園市政府/ }));

  expect(within(mine()).getByText("車牌 EAL-2518 · 位置 64 秒前")).toBeTruthy();
  expect(within(mine()).getAllByText(/位置 64 秒前/)).toHaveLength(1);
});

test("等候中 › only switches to 候車; 改等這站 replaces the Wait with no confirm", async () => {
  routeAnswer = ROUTE_T105_TWO_STOPS;
  taipeiTime("2026-12-12T08:00:00");
  render(App);
  await openT105();
  await screen.findByRole("region", { name: "我這站" });
  await fireEvent.click(waitButton("在這等車"));
  await fireEvent.click(navItem("附近"));
  await openT105();

  await screen.findByRole("region", { name: "我這站" });
  await fireEvent.click(waitButton("等候中 ›"));
  expect(navItem("候車").getAttribute("aria-current")).toBe("page");
  expect(storedWait()).toEqual(WAIT_AT_13209);
  await fireEvent.click(navItem("附近"));
  await openT105();
  await screen.findByRole("region", { name: "我這站" });
  await fireEvent.click(screen.getByRole("button", { name: /^桃園區公所/ }));
  await fireEvent.click(waitButton("改等這站"));

  expect(storedWait()).toEqual({
    ...WAIT_AT_13209,
    stopId: "13300",
    stopName: "桃園區公所",
  });
  const card = screen.getByRole("region", { name: "候車" });
  expect(await within(card).findByText("9 分")).toBeTruthy();
});

test("停止等候 removes the Wait and shows the empty 候車 tab", async () => {
  taipeiTime("2026-12-12T08:00:00");
  localStorage.setItem("wait", JSON.stringify(WAIT_AT_13209));
  render(App);
  await screen.findByText("4 分");

  await fireEvent.click(screen.getByRole("button", { name: "停止等候" }));

  expect(storedWait()).toBeNull();
  expect(
    screen.getByText("還沒有在等的車：選一條路線，再選站牌。"),
  ).toBeTruthy();
  expect(navItem("候車").getAttribute("aria-current")).toBe("page");
});

test("a Wait from today survives a restart and the app opens on 候車", async () => {
  saved = [T105_AT_13209];
  taipeiTime("2026-12-12T00:30:00");
  localStorage.setItem("wait", JSON.stringify(WAIT_AT_13209));
  render(App);

  expect(navItem("候車").getAttribute("aria-current")).toBe("page");
  expect(await screen.findByText("4 分")).toBeTruthy();
  await waitFor(() => expect(asked("favorites")).toBe(true));
  await screen.findByText("4 分");
  expect(navItem("候車").getAttribute("aria-current")).toBe("page");
});

test("a Wait from an earlier Taipei date is dropped at launch", async () => {
  taipeiTime("2026-12-12T00:30:00");
  localStorage.setItem(
    "wait",
    JSON.stringify({ ...WAIT_AT_13209, date: "2026-12-11" }),
  );
  render(App);

  expect(
    await screen.findByRole("link", { name: /大林延平路口/ }),
  ).toBeTruthy();
  expect(storedWait()).toBeNull();
  expect(navItem("候車").getAttribute("aria-current")).toBeNull();
});

test("a stored Wait with a leg the app does not know is dropped at launch", async () => {
  taipeiTime("2026-12-12T00:30:00");
  localStorage.setItem(
    "wait",
    JSON.stringify({ ...WAIT_AT_13209, leg: "sideways" }),
  );
  render(App);

  expect(
    await screen.findByRole("link", { name: /大林延平路口/ }),
  ).toBeTruthy();
  expect(navItem("候車").getAttribute("aria-current")).toBeNull();
});

test("a Wait started before midnight stays until the app closes", async () => {
  taipeiTime("2026-12-11T23:58:00");
  localStorage.setItem(
    "wait",
    JSON.stringify({ ...WAIT_AT_13209, date: "2026-12-11" }),
  );
  render(App);
  await screen.findByText("4 分");

  vi.setSystemTime(new Date("2026-12-12T00:05:00+08:00"));
  await fireEvent.click(navItem("附近"));
  await fireEvent.click(navItem("候車，等候中"));

  expect(screen.getByRole("button", { name: "停止等候" })).toBeTruthy();
  expect(storedWait()).toEqual({ ...WAIT_AT_13209, date: "2026-12-11" });
});

test("a cold start shows a skeleton on the card, never a stored ETA", async () => {
  taipeiTime("2026-12-12T08:00:00");
  localStorage.setItem("wait", JSON.stringify(WAIT_AT_13209));
  routeGate = new Promise(() => {});
  render(App);

  const card = screen.getByRole("region", { name: "候車" });
  await waitFor(() => expect(asked("route")).toBe(true));
  expect(within(card).getByLabelText("載入中")).toBeTruthy();
  expect(within(card).queryByText("4 分")).toBeNull();
});

test("back on 候車 in the same session, the card keeps its answer and Data age", async () => {
  taipeiTime("2026-12-12T08:00:00");
  localStorage.setItem("wait", JSON.stringify(WAIT_AT_13209));
  render(App);
  await screen.findByText("4 分");
  await fireEvent.click(navItem("附近"));
  routeGate = new Promise(() => {});
  vi.setSystemTime(new Date("2026-12-12T08:00:30+08:00"));

  await fireEvent.click(navItem("候車，等候中"));

  const card = screen.getByRole("region", { name: "候車" });
  expect(within(card).getByText("4 分")).toBeTruthy();
  expect(within(card).getByText("30 秒前更新")).toBeTruthy();
  expect(within(card).queryByLabelText("載入中")).toBeNull();
});

test("the card refreshes every 20 s only while 候車 shows", async () => {
  localStorage.setItem(
    "wait",
    JSON.stringify({ ...WAIT_AT_13209, date: taipeiDate(Date.now()) }),
  );
  vi.useFakeTimers();
  render(App);
  await vi.advanceTimersByTimeAsync(0);
  expect(asks("route").length).toBe(1);
  expect(asks("route")[0]).toEqual({
    group: "LHY10501",
    priority: "tap",
  });

  await vi.advanceTimersByTimeAsync(19_000);
  expect(asks("route").length).toBe(1);
  await vi.advanceTimersByTimeAsync(1_000);
  expect(asks("route").length).toBe(2);
  await fireEvent.click(navItem("附近"));
  await vi.advanceTimersByTimeAsync(60_000);
  expect(asks("route").length).toBe(2);
  await fireEvent.click(navItem("候車，等候中"));
  await vi.advanceTimersByTimeAsync(0);
  expect(asks("route").length).toBe(3);
});

test("while a Wait runs, 候車 carries a dot named 候車，等候中 on other tabs", async () => {
  taipeiTime("2026-12-12T08:00:00");
  localStorage.setItem("wait", JSON.stringify(WAIT_AT_13209));
  render(App);
  await screen.findByText("4 分");
  expect(navItem("候車").getAttribute("aria-current")).toBe("page");

  await fireEvent.click(navItem("附近"));

  expect(navItem("候車，等候中")).toBeTruthy();
  await fireEvent.click(navItem("候車，等候中"));
  await fireEvent.click(screen.getByRole("button", { name: "停止等候" }));
  await fireEvent.click(navItem("最愛"));
  expect(navItem("候車")).toBeTruthy();
});

test("on a desktop the 候車 tab carries the same dot while a Wait runs", async () => {
  window.innerWidth = 1280;
  taipeiTime("2026-12-12T08:00:00");
  localStorage.setItem("wait", JSON.stringify(WAIT_AT_13209));
  render(App);
  await screen.findByText("4 分");
  expect(screen.getByRole("tab", { name: "候車" })).toBeTruthy();

  await fireEvent.click(screen.getByRole("tab", { name: "附近" }));

  expect(screen.getByRole("tab", { name: "候車，等候中" })).toBeTruthy();
});

const ROUTE_1_TOWARD_DOME_FROM_STOP_17: [string, string][] = [
  ["1040", "內壢火車站"],
  ["1041", "內壢"],
  ["1043", "漁管處"],
  ["1044", "桃園醫院"],
  ["1141", "中華龍壽街口"],
  ["1048", "龍祥里"],
  ["1051", "高城居易社區"],
  ["1053", "中華路"],
  ["1054", "明光社區"],
  ["1056", "茄苳溪"],
  ["38999", "輝煌世紀"],
  ["1058", "宏太社區"],
  ["1060", "武陵高中"],
  ["1203", "新名人賞"],
  ["1063", "中山國小"],
  ["1067", "中山中平路口"],
  ["1070", "中山正光路口"],
  ["1074", "土地改革館"],
  ["1077", "桃園市政府"],
  ["1081", "中山育樂街口"],
];

const CITY_HALL: Point = { lat: 24.991764, lon: 121.301789 };

const ROUTE_1_VEHICLES: Vehicle[] = [
  {
    plate: "EAL-2518",
    position: { lat: 24.989675, lon: 121.288321 },
    gpsTime: "2026-12-10T08:40:07Z",
    positionAgeS: 8,
    afterStop: 13,
    speedKmh: 0,
    accessible: false,
  },
  {
    plate: "EAL-2513",
    position: { lat: 24.973565, lon: 121.260381 },
    gpsTime: "2026-12-10T08:40:00Z",
    positionAgeS: 15,
    afterStop: 0,
    speedKmh: 17,
    accessible: false,
  },
  {
    plate: "EAL-2512",
    position: { lat: 24.977003, lon: 121.26923 },
    gpsTime: "2026-12-10T08:40:15Z",
    positionAgeS: 0,
    afterStop: 3,
    speedKmh: 0,
    accessible: false,
  },
];

const BACKED_BY_2518: Pick<RouteStop, "eta" | "vehiclePlate" | "check"> = {
  eta: { kind: "minutes", value: 5 },
  vehiclePlate: "EAL-2518",
  check: { kind: "backed", slip: null, stalledMinutes: null },
};

function route1({
  cityHall,
  vehicles = ROUTE_1_VEHICLES,
}: {
  cityHall: Pick<RouteStop, "eta" | "vehiclePlate" | "check">;
  vehicles?: Vehicle[];
}): Route {
  const stops = ROUTE_1_TOWARD_DOME_FROM_STOP_17.map(
    ([stopId, name]): RouteStop => ({
      stopId,
      name,
      position: CITY_HALL,
      eta: { kind: "noData" },
      vehiclePlate: null,
      check: { kind: "noVehicle" },
      ...(stopId === "1077" ? cityHall : {}),
    }),
  );
  return {
    number: "1",
    name: "中壢 - 桃園",
    directions: [
      { routeId: "LHY30101", destination: "桃園巨蛋", stops, vehicles },
    ],
    ageS: 0,
  };
}

const noData = { kind: "noData" } as const;

function minutesBy(
  plate: string,
  value: number,
): Pick<RouteStop, "eta" | "vehiclePlate"> {
  return { eta: { kind: "minutes", value }, vehiclePlate: plate };
}

function cityHallStop(
  name: string,
  at: number,
  tied: Pick<RouteStop, "eta" | "vehiclePlate">,
): RouteStop {
  return {
    stopId: `c${at}`,
    name,
    position: { lat: 24.99, lon: 121.3 + at / 1000 },
    check: { kind: "backed", slip: null, stalledMinutes: null },
    ...tied,
  };
}

function busAfter(plate: string, afterStop: number): Vehicle {
  return {
    plate,
    position: { lat: 24.99, lon: 121.3 + afterStop / 1000 },
    gpsTime: "2026-12-12 08:00:00",
    positionAgeS: 8,
    afterStop,
    speedKmh: 20,
    accessible: false,
  };
}

const ROUTE_1_TO_DOME: Route = {
  number: "1",
  name: "中壢 - 桃園",
  directions: [
    {
      routeId: "LHY30101",
      destination: "桃園巨蛋",
      stops: [
        cityHallStop("桃園高中", 0, { eta: noData, vehiclePlate: null }),
        cityHallStop("武陵高中", 1, minutesBy("EAL-3333", 20)),
        cityHallStop("新名人賞", 2, minutesBy("EAL-3333", 22)),
        cityHallStop("中山國小", 3, {
          eta: { kind: "arriving" },
          vehiclePlate: "EAL-2518",
        }),
        cityHallStop("土地改革館", 4, minutesBy("EAL-2518", 4)),
        cityHallStop("桃園市政府", 5, minutesBy("EAL-2518", 5)),
        cityHallStop("中山育樂街口", 6, minutesBy("EAL-2518", 7)),
        cityHallStop("景福宮", 7, minutesBy("EAL-0001", 2)),
        cityHallStop("桃園巨蛋", 8, minutesBy("EAL-0001", 4)),
      ],
      vehicles: [
        busAfter("EAL-3333", 0),
        busAfter("EAL-2518", 2),
        busAfter("EAL-0001", 6),
      ],
    },
  ],
  ageS: 0,
};

const WAIT_AT_CITY_HALL = {
  routeGroup: "LHY30101,LHY30102",
  routeId: "LHY30101",
  routeNo: "1",
  stopId: "1077",
  stopName: "桃園市政府",
  destination: "桃園巨蛋",
  date: "2026-12-12",
};

function waitAtCityHall(cityHall: Route): HTMLElement {
  routeAnswer = cityHall;
  taipeiTime("2026-12-12T08:00:00");
  localStorage.setItem("wait", JSON.stringify(WAIT_AT_CITY_HALL));
  render(App);
  return screen.getByRole("region", { name: "候車" });
}

test("a backed answer shows the plate, its position age, the Stops left and a dot track", async () => {
  const card = waitAtCityHall(route1({ cityHall: BACKED_BY_2518 }));

  expect(await within(card).findByText("5 分")).toBeTruthy();
  expect(within(card).getByText("車牌 EAL-2518 · 位置 8 秒前")).toBeTruthy();
  expect(within(card).getByText("已過 新名人賞 · 還有 5 站")).toBeTruthy();
  expect(
    within(card).getByRole("img", {
      name: "車在新名人賞之後，還有 5 站到 桃園市政府",
    }),
  ).toBeTruthy();
});

test("when the Backing vehicle changes between answers, the card follows the new plate", async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-12T08:00:00+08:00"));
  routeAnswer = route1({ cityHall: BACKED_BY_2518 });
  localStorage.setItem("wait", JSON.stringify(WAIT_AT_CITY_HALL));
  render(App);
  const card = screen.getByRole("region", { name: "候車" });
  await vi.advanceTimersByTimeAsync(0);
  expect(within(card).getByText("車牌 EAL-2518 · 位置 8 秒前")).toBeTruthy();

  routeAnswer = route1({
    cityHall: { ...BACKED_BY_2518, vehiclePlate: "EAL-2512" },
    vehicles: ROUTE_1_VEHICLES.map((v) =>
      v.plate === "EAL-2518" ? { ...v, afterStop: 19 } : v,
    ),
  });
  await vi.advanceTimersByTimeAsync(20_000);

  expect(within(card).getByText("車牌 EAL-2512 · 位置 0 秒前")).toBeTruthy();
  expect(within(card).getByText("已過 桃園醫院 · 還有 15 站")).toBeTruthy();
  expect(within(card).queryByRole("img")).toBeNull();
});

function routeWith2518After(afterStop: number): Route {
  return route1({
    cityHall: BACKED_BY_2518,
    vehicles: ROUTE_1_VEHICLES.map((v) =>
      v.plate === "EAL-2518" ? { ...v, afterStop } : v,
    ),
  });
}

function middleDots(track: HTMLElement): number {
  return track.querySelectorAll(".tb-stopdot.is-route").length;
}

test("the card's track and 已過 line move with the bus on every 20 s answer", async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-12T08:00:00+08:00"));
  routeAnswer = routeWith2518After(14);
  render(App);
  await fireEvent.click(navItem("候車"));
  await vi.advanceTimersByTimeAsync(0);
  const all = screen.getByRole("group", { name: "全部路線" });
  await fireEvent.click(within(all).getByRole("button", { name: "1" }));
  await vi.advanceTimersByTimeAsync(0);
  await fireEvent.click(screen.getByRole("button", { name: /^桃園市政府/ }));
  await fireEvent.click(waitButton("在這等車"));
  await vi.advanceTimersByTimeAsync(0);
  const card = screen.getByRole("region", { name: "候車" });
  expect(within(card).getByText("已過 中山國小 · 還有 4 站")).toBeTruthy();
  const before = within(card).getByRole("img", {
    name: "車在中山國小之後，還有 4 站到 桃園市政府",
  });
  expect(middleDots(before)).toBe(3);

  routeAnswer = routeWith2518After(16);
  await vi.advanceTimersByTimeAsync(20_000);

  expect(within(card).getByText("已過 中山正光路口 · 還有 2 站")).toBeTruthy();
  const after = within(card).getByRole("img", {
    name: "車在中山正光路口之後，還有 2 站到 桃園市政府",
  });
  expect(middleDots(after)).toBe(1);
});

test("下一班 shows the next Vehicle behind as plate and Stop count", async () => {
  const card = waitAtCityHall(route1({ cityHall: BACKED_BY_2518 }));

  expect(await within(card).findByText("下一班")).toBeTruthy();
  expect(within(card).getByText("EAL-2512・還有 15 站")).toBeTruthy();
});

test.each([
  { plate: "EAL-2518", signs: ["EAL-2518"] },
  { plate: "EAL-2512", signs: ["EAL-2512"] },
  { plate: "EAL-2513", signs: [] },
])(
  "with $plate accessible the Wait card has the sign after $signs",
  async ({ plate, signs }) => {
    const vehicles = withAccessible(ROUTE_1_VEHICLES, plate);
    const card = waitAtCityHall(route1({ cityHall: BACKED_BY_2518, vehicles }));

    expect(
      await within(card).findByText("車牌 EAL-2518 · 位置 8 秒前"),
    ).toBeTruthy();
    expect(within(card).getByText("EAL-2512・還有 15 站")).toBeTruthy();
    expect(textsBeforeSigns(card)).toEqual(signs);
  },
);

test("下一班 is hidden when the card has no followed bus", async () => {
  const card = waitAtCityHall(
    route1({
      cityHall: {
        eta: { kind: "minutes", value: 5 },
        vehiclePlate: null,
        check: { kind: "noVehicle" },
      },
    }),
  );

  expect(await within(card).findByText("5 分")).toBeTruthy();
  expect(within(card).queryByText("下一班")).toBeNull();
  expect(within(card).queryByText(/^車牌/)).toBeNull();
});

const IN_ETA = { selector: ".tb-eta *" };

function bigEta(card: HTMLElement, text: string): Element | null {
  return within(card).getByText(text, IN_ETA).closest(".tb-eta");
}

test("an Unchecked ETA shows in ink with the doubt line and no plate or progress", async () => {
  const card = waitAtCityHall(
    route1({
      cityHall: { ...BACKED_BY_2518, check: { kind: "unchecked" } },
    }),
  );

  expect(await within(card).findByText("5 分")).toBeTruthy();
  expect(within(card).getByText("網站預估，尚未核對車輛位置")).toBeTruthy();
  expect(bigEta(card, "5 分")?.className).not.toMatch(/is-/);
  expect(within(card).queryByText(/^車牌/)).toBeNull();
  expect(within(card).queryByText(/^已過/)).toBeNull();
  expect(within(card).queryByText("下一班")).toBeNull();
});

const NO_BUS: Pick<RouteStop, "vehiclePlate" | "check"> = {
  vehiclePlate: null,
  check: { kind: "noVehicle" },
};

test("a Scheduled time shows as a clock time in a dashed box labelled 依班表", async () => {
  const card = waitAtCityHall(
    route1({
      cityHall: { ...NO_BUS, eta: { kind: "scheduled", hour: 18, minute: 43 } },
    }),
  );

  expect(await within(card).findByText("18:43")).toBeTruthy();
  expect(bigEta(card, "18:43")?.classList.contains("is-sched")).toBe(true);
  expect(within(card).getByText("依班表")).toBeTruthy();
  expect(within(card).queryByText("班表．尚未發車")).toBeNull();
});

test("a first-stop departure shows its clock time labelled 首站發車, not 依班表", async () => {
  const card = waitAtCityHall(
    route1({
      cityHall: { ...NO_BUS, eta: { kind: "firstStop", hour: 22, minute: 30 } },
    }),
  );

  expect(await within(card).findByText("22:30")).toBeTruthy();
  expect(bigEta(card, "22:30")?.classList.contains("is-firststop")).toBe(true);
  expect(within(card).getByText("首站發車").classList).toContain("doubt");
  expect(within(card).queryByText("依班表")).toBeNull();
});

test("a headway shows 每 15 分 with 網站只給班距 and no doubt line", async () => {
  const card = waitAtCityHall(
    route1({ cityHall: { ...NO_BUS, eta: { kind: "headway", minutes: 15 } } }),
  );

  expect(await within(card).findByText("每 15 分")).toBeTruthy();
  expect(bigEta(card, "每 15 分")?.classList.contains("is-headway")).toBe(true);
  expect(within(card).getByText("網站只給班距")).toBeTruthy();
  expect(within(card).queryByRole("note")).toBeNull();
});

test("進站中 shows in large type with the bus on the Boarding stop's dot", async () => {
  const card = waitAtCityHall(
    route1({
      cityHall: { ...BACKED_BY_2518, eta: { kind: "atStop" } },
      vehicles: ROUTE_1_VEHICLES.map((v) =>
        v.plate === "EAL-2518" ? { ...v, afterStop: 17 } : v,
      ),
    }),
  );

  expect(await within(card).findByText("進站中", IN_ETA)).toBeTruthy();
  expect(within(card).getByText("車牌 EAL-2518 · 位置 8 秒前")).toBeTruthy();
  expect(
    within(card).getByRole("img", { name: "車正在進桃園市政府" }),
  ).toBeTruthy();
  expect(within(card).queryByText(/^已過/)).toBeNull();
});

test.each([
  { eta: { kind: "lastBusGone" }, shown: ["末班已過"] },
  {
    eta: { kind: "suspended", reason: "道路施工" },
    shown: ["今日停駛", "道路施工"],
  },
  { eta: { kind: "noData" }, shown: ["無資料"] },
] satisfies { eta: Eta; shown: string[] }[])(
  "$shown.0 shows in the idle style and keeps the Wait",
  async ({ eta, shown }) => {
    const card = waitAtCityHall(route1({ cityHall: { ...NO_BUS, eta } }));

    const [big = "", ...rest] = shown;
    expect(await within(card).findByText(big, IN_ETA)).toBeTruthy();
    expect(bigEta(card, big)?.classList.contains("is-idle")).toBe(true);
    for (const text of rest) expect(within(card).getByText(text)).toBeTruthy();
    expect(within(card).getByRole("button", { name: "停止等候" })).toBeTruthy();
    expect(storedWait()).toEqual(WAIT_AT_CITY_HALL);
  },
);

test("a cancelled Trip shows as Stop rows show it, with the next departure", async () => {
  const card = waitAtCityHall(
    route1({
      cityHall: {
        ...NO_BUS,
        eta: {
          kind: "cancelled",
          at: { hour: 18, minute: 20 },
          next: { hour: 18, minute: 40 },
          nextIsFirstStop: false,
          reason: "車輛調度",
        },
      },
    }),
  );

  expect(await within(card).findByText("18:20")).toBeTruthy();
  expect(bigEta(card, "18:20")?.classList.contains("is-cancel")).toBe(true);
  expect(within(card).getByText("取消．首站發車")).toBeTruthy();
  expect(
    within(card).getByText("原因：車輛調度．下一班 18:40（班表）"),
  ).toBeTruthy();
});

test("stale data shows idle with its Data age and no countdown, then a skeleton after 5 minutes", async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-12T08:00:00+08:00"));
  routeAnswer = route1({ cityHall: BACKED_BY_2518 });
  localStorage.setItem("wait", JSON.stringify(WAIT_AT_CITY_HALL));
  render(App);
  const card = screen.getByRole("region", { name: "候車" });
  await vi.advanceTimersByTimeAsync(0);
  routeGate = new Promise(() => {});

  await vi.advanceTimersByTimeAsync(75_000);

  expect(bigEta(card, "5 分")?.classList.contains("is-stale")).toBe(true);
  expect(within(card).getByText("75 秒前的資料")).toBeTruthy();
  const plate = within(card).getByText("車牌 EAL-2518 · 位置 83 秒前");
  expect(plate.classList.contains("old")).toBe(true);
  expect(
    within(card).getByRole("img", {
      name: "83 秒前，車在新名人賞之後，還有 5 站到 桃園市政府",
    }),
  ).toBeTruthy();

  await vi.advanceTimersByTimeAsync(4 * 60_000);
  expect(within(card).queryByText("5 分")).toBeNull();
});

test("past 5 minutes stale the card drops the plate, progress, track and 下一班 with the ETA", async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-12T08:00:00+08:00"));
  routeAnswer = route1({ cityHall: BACKED_BY_2518 });
  localStorage.setItem("wait", JSON.stringify(WAIT_AT_CITY_HALL));
  render(App);
  const card = screen.getByRole("region", { name: "候車" });
  await vi.advanceTimersByTimeAsync(0);
  expect(within(card).getByText("下一班")).toBeTruthy();
  routeGate = new Promise(() => {});

  await vi.advanceTimersByTimeAsync(5 * 60_000 + 1_000);

  expect(within(card).queryByText("5 分")).toBeNull();
  expect(within(card).queryByText(/^車牌/)).toBeNull();
  expect(within(card).queryByText(/^已過/)).toBeNull();
  expect(within(card).queryByText("下一班")).toBeNull();
  expect(within(card).queryByRole("img")).toBeNull();
});

test("an answer without the Boarding stop says so and offers 停止等候", async () => {
  const listed = route1({ cityHall: BACKED_BY_2518 });
  const card = waitAtCityHall({
    ...listed,
    directions: listed.directions.map((d) => ({
      ...d,
      stops: d.stops.filter((s) => s.stopId !== "1077"),
    })),
  });

  expect(
    await within(card).findByText("這條路線現在沒有這個站牌"),
  ).toBeTruthy();
  expect(within(card).getByRole("button", { name: "停止等候" })).toBeTruthy();
  expect(within(card).queryByText("下一班")).toBeNull();
});

test("tapping the status line refreshes the card", async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-12T08:00:00+08:00"));
  routeAnswer = route1({ cityHall: BACKED_BY_2518 });
  localStorage.setItem("wait", JSON.stringify(WAIT_AT_CITY_HALL));
  render(App);
  const card = screen.getByRole("region", { name: "候車" });
  await vi.advanceTimersByTimeAsync(0);
  routeGate = new Promise(() => {});
  await vi.advanceTimersByTimeAsync(25_000);
  routeGate = Promise.resolve();
  routeAnswer = route1({
    cityHall: { ...BACKED_BY_2518, eta: { kind: "minutes", value: 4 } },
  });

  await fireEvent.click(
    within(card).getByRole("button", { name: /^25 秒前更新/ }),
  );
  await vi.advanceTimersByTimeAsync(0);

  expect(asks("route").at(-1)).toEqual({
    group: "LHY30101,LHY30102",
    priority: "tap",
  });
  expect(within(card).getByText("4 分")).toBeTruthy();
});

test("the live region announces entering each of the four states once, and nothing for minutes", async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-12T08:00:00+08:00"));
  routeAnswer = route1({ cityHall: BACKED_BY_2518 });
  localStorage.setItem("wait", JSON.stringify(WAIT_AT_CITY_HALL));
  render(App);
  await vi.advanceTimersByTimeAsync(0);
  const region = screen.getByRole("status");
  const announced: string[] = [];
  new MutationObserver(() => {
    const text = region.textContent?.trim() ?? "";
    if (text) announced.push(text);
  }).observe(region, { characterData: true, childList: true, subtree: true });

  const etas: Eta[] = [
    { kind: "minutes", value: 4 },
    { kind: "arriving" },
    { kind: "arriving" },
    { kind: "atStop" },
    { kind: "lastBusGone" },
    { kind: "suspended", reason: null },
    { kind: "minutes", value: 3 },
  ];
  for (const eta of etas) {
    routeAnswer = route1({ cityHall: { ...BACKED_BY_2518, eta } });
    await vi.advanceTimersByTimeAsync(20_000);
  }

  expect(announced).toEqual(["即將進站", "進站中", "末班已過", "今日停駛"]);
  expect(region.textContent?.trim()).toBe("");
});

test("候車 asks for the Wait's route line to draw it on the map", async () => {
  const card = waitAtCityHall(route1({ cityHall: BACKED_BY_2518 }));
  await within(card).findByText("5 分", IN_ETA);

  expect(sent.find((s) => s.cmd === "route_line")?.args).toEqual({
    group: "LHY30101,LHY30102",
  });
});

const WAIT_AT_C5 = { ...WAIT_AT_CITY_HALL, stopId: "c5" };

const [DOME] = ROUTE_1_TO_DOME.directions;

const DOME_AND_BACK: Route = {
  ...ROUTE_1_TO_DOME,
  directions: DOME
    ? [
        {
          ...DOME,
          leg: "out",
          stops: DOME.stops.slice(0, 5),
          vehicles: DOME.vehicles.filter((v) => (v.afterStop ?? 0) < 4),
        },
        {
          ...DOME,
          leg: "back",
          destination: "桃園高中",
          stops: DOME.stops.slice(4),
          vehicles: [],
        },
      ]
    : [],
};

test.each([
  { saved: "with its leg", wait: { ...WAIT_AT_C5, leg: "back" } },
  { saved: "before Routes split", wait: WAIT_AT_C5 },
])(
  "a Wait on the way back of an out-and-back Route, saved $saved, finds its Stop",
  async ({ wait }) => {
    routeAnswer = DOME_AND_BACK;
    taipeiTime("2026-12-12T08:00:00");
    localStorage.setItem("wait", JSON.stringify(wait));
    render(App);
    const card = screen.getByRole("region", { name: "候車" });

    expect(await within(card).findByText("5 分")).toBeTruthy();
  },
);

test("a Wait on the way back shows the bus on the way out that backs its ETA", async () => {
  const [out, back] = DOME_AND_BACK.directions;
  const backedBy3333 = back && {
    ...back,
    stops: back.stops.map((s) =>
      s.stopId === "c5" ? { ...s, vehiclePlate: "EAL-3333" } : s,
    ),
  };
  routeAnswer = {
    ...DOME_AND_BACK,
    directions: out && backedBy3333 ? [out, backedBy3333] : [],
  };
  taipeiTime("2026-12-12T08:00:00");
  localStorage.setItem("wait", JSON.stringify({ ...WAIT_AT_C5, leg: "back" }));
  render(App);
  const card = screen.getByRole("region", { name: "候車" });

  expect(
    await within(card).findByText("車牌 EAL-3333 · 位置 8 秒前"),
  ).toBeTruthy();
  expect(within(card).queryByText(/^已過/)).toBeNull();
});

async function openWaitStops(answer = ROUTE_1_TO_DOME): Promise<void> {
  routeAnswer = answer;
  taipeiTime("2026-12-12T08:00:00");
  localStorage.setItem("wait", JSON.stringify(WAIT_AT_C5));
  render(App);
  await waitFor(() => expect(asked("route")).toBe(true));
  await fireEvent.click(screen.getByRole("button", { name: "查看沿途站牌 ›" }));
  await screen.findByRole("heading", { name: "沿途站牌" });
}

test("the 候車 map outlives the card: back from 沿途站牌 asks for no new line", async () => {
  await openWaitStops();
  await pressEsc();
  await screen.findByRole("button", { name: "停止等候" });

  expect(asks("route_line")).toEqual([{ group: "LHY30101,LHY30102" }]);
});

test("a route line that failed to load is asked again, then no more", async () => {
  vi.useFakeTimers({ now: new Date("2026-12-12T08:00:00+08:00") });
  routeLineFailure = { kind: "offline", message: "沒有網路連線" };
  routeAnswer = ROUTE_1_TO_DOME;
  localStorage.setItem("wait", JSON.stringify(WAIT_AT_C5));
  render(App);
  await vi.advanceTimersByTimeAsync(0);
  routeLineFailure = null;

  await vi.advanceTimersByTimeAsync(600_000);

  expect(asks("route_line")).toHaveLength(2);
});

test("查看沿途站牌 › opens 沿途站牌 over the card, and back returns to it", async () => {
  await openWaitStops();

  const sheet = screen.getByRole("region", { name: "沿途站牌" });
  expect(within(sheet).getByText("1", { selector: ".tb-pill" })).toBeTruthy();
  expect(within(sheet).getByText("上車站 桃園市政府")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "停止等候" })).toBeNull();
  await pressEsc();

  expect(await screen.findByRole("button", { name: "停止等候" })).toBeTruthy();
  expect(screen.queryByRole("heading", { name: "沿途站牌" })).toBeNull();
  expect(navItem("候車").getAttribute("aria-current")).toBe("page");
});

test("on a desktop 沿途站牌 has a visible ‹ 返回 that returns to the card", async () => {
  window.innerWidth = 1280;
  await openWaitStops();

  const back = screen.getByRole("button", { name: "返回" });
  expect(back.title).toBe("返回（Esc）");
  expect(
    screen.getByRole("tab", { name: "候車", selected: true }),
  ).toBeTruthy();
  await fireEvent.click(back);

  expect(await screen.findByRole("button", { name: "停止等候" })).toBeTruthy();
  expect(screen.queryByRole("heading", { name: "沿途站牌" })).toBeNull();
  expect(screen.queryByRole("button", { name: "返回" })).toBeNull();
});

function timeline(): string[] {
  const list = screen.getByRole("list", { name: "沿途站牌" });
  return within(list)
    .getAllByRole("listitem")
    .map((item) => item.textContent?.replace(/\s+/g, " ").trim() ?? "");
}

test("沿途站牌 lists two 已過 Stops, the bus, the Stops ahead, the 上車站 and the rest to the terminus", async () => {
  await openWaitStops();

  const rows = timeline();
  expect(rows.map((row) => row.split(" ")[0])).toEqual([
    "武陵高中",
    "新名人賞",
    "EAL-2518",
    "中山國小",
    "土地改革館",
    "桃園市政府",
    "中山育樂街口",
    "景福宮",
    "桃園巨蛋",
  ]);
  expect(rows[0]).toBe("武陵高中 已過");
  expect(rows[1]).toBe("新名人賞 已過");
  expect(rows[2]).toBe(
    "EAL-2518 · 還有 3 站到 桃園市政府 已過 新名人賞 · 位置 8 秒前",
  );
  expect(rows[5]).toMatch(/^桃園市政府 上車站/);
});

test.each([
  { plate: "EAL-2518", signs: ["EAL-2518"] },
  { plate: "EAL-3333", signs: [] },
])(
  "with $plate accessible 沿途站牌 has the sign after $signs",
  async ({ plate, signs }) => {
    await openWaitStops({
      ...ROUTE_1_TO_DOME,
      directions: ROUTE_1_TO_DOME.directions.map((d) => ({
        ...d,
        vehicles: withAccessible(d.vehicles, plate),
      })),
    });

    const list = screen.getByRole("list", { name: "沿途站牌" });
    expect(textsBeforeSigns(list)).toEqual(signs);
    expect(timeline()[2]).toBe(
      "EAL-2518 · 還有 3 站到 桃園市政府 已過 新名人賞 · 位置 8 秒前",
    );
  },
);

test("the 剛離開 line of an accessible Vehicle has no sign", async () => {
  const left = withAccessible([busAfter("EAL-2518", 6)], "EAL-2518");
  const card = await waitAtC5ThenAnswer(after2518Left(left));

  expect(within(card).getByText("EAL-2518 剛離開 桃園市政府・")).toBeTruthy();
  expect(textsBeforeSigns(card)).toEqual([]);
});

test("沿途站牌 shows an ETA only on Stops the answer ties to the followed bus", async () => {
  await openWaitStops();

  expect(timeline()).toEqual([
    "武陵高中 已過",
    "新名人賞 已過",
    "EAL-2518 · 還有 3 站到 桃園市政府 已過 新名人賞 · 位置 8 秒前",
    "中山國小 即將進站",
    "土地改革館 4 分",
    "桃園市政府 上車站 5 分",
    "中山育樂街口 7 分",
    "景福宮",
    "桃園巨蛋",
  ]);
});

function uncheckedAt(route: Route, stopId: string): Route {
  return {
    ...route,
    directions: route.directions.map((d) => ({
      ...d,
      stops: d.stops.map((s) =>
        s.stopId === stopId ? { ...s, check: { kind: "unchecked" } } : s,
      ),
    })),
  };
}

test("with no followed bus 沿途站牌 starts two Stops before the 上車站 and shows no ETA", async () => {
  await openWaitStops(uncheckedAt(ROUTE_1_TO_DOME, "c5"));

  expect(timeline()).toEqual([
    "中山國小",
    "土地改革館",
    "桃園市政府 上車站",
    "中山育樂街口",
    "景福宮",
    "桃園巨蛋",
  ]);
});

test("沿途站牌 opens on a half sheet; back restores the card's sheet and scroll", async () => {
  routeAnswer = ROUTE_1_TO_DOME;
  taipeiTime("2026-12-12T08:00:00");
  localStorage.setItem("wait", JSON.stringify(WAIT_AT_C5));
  render(App);
  await screen.findByText("5 分");
  const sheet = screen.getByRole("region", { name: "候車" });
  const list = sheet.querySelector(".content");
  if (!list) throw new Error("no sheet content");
  await fireEvent.click(screen.getByRole("button", { name: "展開面板" }));
  expect(sheet.style.height).toBe("var(--sheet-full)");
  list.scrollTop = 150;

  await fireEvent.click(screen.getByRole("button", { name: "查看沿途站牌 ›" }));

  await waitFor(() => expect(list.scrollTop).toBe(0));
  expect(sheet.style.height).toBe("var(--sheet-half)");
  expect(timeline()[0]).toBe("武陵高中 已過");
  await pressEsc();
  await screen.findByRole("button", { name: "停止等候" });
  await waitFor(() => expect(list.scrollTop).toBe(150));
  expect(sheet.style.height).toBe("var(--sheet-full)");
});

test("沿途站牌 opens scrolled to show the 上車站, then the bus, so both show when they fit", async () => {
  await openWaitStops();

  await waitFor(() =>
    expect(scrolled).toEqual([
      { text: "桃園市政府 上車站 5 分", block: "nearest" },
      {
        text: "EAL-2518 · 還有 3 站到 桃園市政府 已過 新名人賞 · 位置 8 秒前",
        block: "nearest",
      },
    ]),
  );
});

test("a 沿途站牌 row tap moves the map there as on the Route page and keeps the Wait", async () => {
  await openWaitStops();
  await fireEvent.click(screen.getByRole("button", { name: "展開面板" }));
  const sheet = screen.getByRole("region", { name: "沿途站牌" });
  expect(sheet.style.height).toBe("var(--sheet-full)");

  await fireEvent.click(screen.getByRole("button", { name: /^景福宮/ }));

  expect(sheet.style.height).toBe("var(--sheet-half)");
  expect(storedWait()).toEqual(WAIT_AT_C5);
  expect(timeline()[5]).toBe("桃園市政府 上車站 5 分");
  await pressEsc();
  expect(screen.getByRole("heading", { name: "沿途站牌" })).toBeTruthy();
  await pressEsc();
  expect(await screen.findByRole("button", { name: "停止等候" })).toBeTruthy();
  expect(storedWait()).toEqual(WAIT_AT_C5);
});

test("on Android, ‹ on 沿途站牌 after a row tap leaves the card with no back held", async () => {
  onAndroid();
  await openWaitStops();
  await fireEvent.click(screen.getByRole("button", { name: /^景福宮/ }));
  await waitFor(() => expect(systemBack).not.toBeNull());

  await fireEvent.click(screen.getByRole("button", { name: "回到候車" }));

  await screen.findByRole("button", { name: "停止等候" });
  await waitFor(() => expect(systemBack).toBeNull());
});

test("opening 沿途站牌 sends no extra route request; it shares the card's 20 s poll", async () => {
  routeAnswer = ROUTE_1_TO_DOME;
  localStorage.setItem(
    "wait",
    JSON.stringify({ ...WAIT_AT_C5, date: taipeiDate(Date.now()) }),
  );
  vi.useFakeTimers();
  render(App);
  await vi.advanceTimersByTimeAsync(0);
  expect(asks("route").length).toBe(1);

  await fireEvent.click(screen.getByRole("button", { name: "查看沿途站牌 ›" }));
  await vi.advanceTimersByTimeAsync(0);
  expect(asks("route").length).toBe(1);
  expect(timeline()[0]).toBe("武陵高中 已過");
  await vi.advanceTimersByTimeAsync(20_000);
  expect(asks("route").length).toBe(2);
  await pressEsc();
  await vi.advanceTimersByTimeAsync(0);
  expect(asks("route").length).toBe(2);
});

const OFFLINE: CommandError = { kind: "offline", message: "沒有網路" };

const LAST_BUS_GONE: Route = {
  ...ROUTE_1_TO_DOME,
  directions: ROUTE_1_TO_DOME.directions.map((d) => ({
    ...d,
    stops: d.stops.map((s) => ({ ...s, eta: { kind: "lastBusGone" } })),
  })),
};

test.each([
  [
    "before the first answer",
    "載入中",
    () => (routeGate = new Promise(() => {})),
  ],
  [
    "when the answer fails",
    "沒有網路",
    () => (routeGate = Promise.reject(OFFLINE)),
  ],
  ["when the Stop is missing", "0 秒前更新", () => (routeAnswer = ROUTE_T105)],
  ["after the last bus", "末班已過", () => (routeAnswer = LAST_BUS_GONE)],
])("the card offers 查看沿途站牌 › %s", async (_, shown, answer) => {
  routeAnswer = ROUTE_1_TO_DOME;
  answer();
  taipeiTime("2026-12-12T08:00:00");
  localStorage.setItem("wait", JSON.stringify(WAIT_AT_C5));
  render(App);

  const card = screen.getByRole("region", { name: "候車" });
  await waitFor(() =>
    expect(
      within(card).queryAllByText(shown)[0] ??
        within(card).queryByLabelText(shown),
    ).toBeTruthy(),
  );
  expect(
    within(card).getByRole("button", { name: "查看沿途站牌 ›" }),
  ).toBeTruthy();
});

test("before the first answer 沿途站牌 shows skeleton rows", async () => {
  routeGate = new Promise(() => {});
  await openWaitStops();

  const sheet = screen.getByRole("region", { name: "沿途站牌" });
  expect(within(sheet).getByLabelText("載入中")).toBeTruthy();
});

const LEFT_2518_TIES: Record<
  string,
  Pick<RouteStop, "eta" | "vehiclePlate">
> = {
  c5: minutesBy("EAL-3333", 12),
  c7: minutesBy("EAL-2518", 2),
  c8: minutesBy("EAL-2518", 4),
};

function after2518Left(vehicles: Vehicle[]): Route {
  return {
    ...ROUTE_1_TO_DOME,
    directions: ROUTE_1_TO_DOME.directions.map((d) => ({
      ...d,
      stops: d.stops.map((s) => ({ ...s, ...LEFT_2518_TIES[s.stopId] })),
      vehicles,
    })),
  };
}

async function waitAtC5ThenAnswer(...next: Route[]): Promise<HTMLElement> {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-12T08:00:00+08:00"));
  routeAnswer = ROUTE_1_TO_DOME;
  localStorage.setItem("wait", JSON.stringify(WAIT_AT_C5));
  render(App);
  const card = screen.getByRole("region", { name: "候車" });
  await vi.advanceTimersByTimeAsync(0);
  expect(within(card).getByText("車牌 EAL-2518 · 位置 8 秒前")).toBeTruthy();
  for (const answer of next) {
    routeAnswer = answer;
    await vi.advanceTimersByTimeAsync(20_000);
  }
  return card;
}

test.each([
  ["reaches", 5],
  ["passes", 6],
])(
  "after the followed bus %s the Boarding stop, the card says it just left",
  async (_, afterStop) => {
    const card = await waitAtC5ThenAnswer(
      after2518Left([
        busAfter("EAL-3333", 1),
        busAfter("EAL-2518", afterStop),
        busAfter("EAL-0001", 7),
      ]),
    );

    expect(within(card).getByText("EAL-2518 剛離開 桃園市政府・")).toBeTruthy();
    expect(
      within(card).getAllByRole("button", { name: "查看沿途站牌 ›" }),
    ).toHaveLength(1);
  },
);

test("after the followed bus leaves, the card's ETA, plate and 下一班 follow the next bus", async () => {
  const card = await waitAtC5ThenAnswer(
    after2518Left([
      busAfter("EAL-4444", 0),
      busAfter("EAL-3333", 1),
      busAfter("EAL-2518", 6),
    ]),
  );

  expect(within(card).getByText("12 分", IN_ETA)).toBeTruthy();
  expect(within(card).getByText("車牌 EAL-3333 · 位置 8 秒前")).toBeTruthy();
  expect(within(card).getByText("EAL-4444・還有 5 站")).toBeTruthy();
});

test("沿途站牌 opened from the 剛離開 line follows the departed bus to the terminus", async () => {
  const card = await waitAtC5ThenAnswer(
    after2518Left([busAfter("EAL-3333", 1), busAfter("EAL-2518", 6)]),
  );

  await fireEvent.click(
    within(card).getByRole("button", { name: "查看沿途站牌 ›" }),
  );

  expect(timeline()).toEqual([
    "桃園市政府 已過",
    "中山育樂街口 已過",
    "EAL-2518 · 還有 2 站到 桃園巨蛋 已過 中山育樂街口 · 位置 8 秒前",
    "景福宮 2 分",
    "桃園巨蛋 4 分",
  ]);
});

test("the 剛離開 line stays on later answers while that bus is on its way", async () => {
  const card = await waitAtC5ThenAnswer(
    after2518Left([busAfter("EAL-3333", 1), busAfter("EAL-2518", 6)]),
    after2518Left([busAfter("EAL-3333", 2), busAfter("EAL-2518", 7)]),
  );

  expect(within(card).getByText("EAL-2518 剛離開 桃園市政府・")).toBeTruthy();
});

test("the 剛離開 line goes when that bus leaves the answer", async () => {
  const card = await waitAtC5ThenAnswer(
    after2518Left([busAfter("EAL-3333", 1), busAfter("EAL-2518", 6)]),
    after2518Left([busAfter("EAL-3333", 2)]),
  );

  expect(within(card).queryByText(/剛離開/)).toBeNull();
  expect(
    within(card).getByRole("button", { name: "查看沿途站牌 ›" }),
  ).toBeTruthy();
});

test("the 剛離開 line goes when that bus reaches the terminus", async () => {
  const card = await waitAtC5ThenAnswer(
    after2518Left([busAfter("EAL-3333", 1), busAfter("EAL-2518", 6)]),
    after2518Left([busAfter("EAL-3333", 2), busAfter("EAL-2518", 8)]),
  );

  expect(within(card).queryByText(/剛離開/)).toBeNull();
});

test("the 剛離開 line goes when the Wait ends, even if the same Stop is chosen again", async () => {
  await waitAtC5ThenAnswer(
    after2518Left([busAfter("EAL-3333", 1), busAfter("EAL-2518", 6)]),
  );
  await fireEvent.click(screen.getByRole("button", { name: "停止等候" }));
  const all = screen.getByRole("group", { name: "全部路線" });
  await fireEvent.click(within(all).getByRole("button", { name: "1" }));
  await vi.advanceTimersByTimeAsync(0);
  await fireEvent.click(screen.getByRole("button", { name: /^桃園市政府/ }));
  await fireEvent.click(waitButton("在這等車"));
  await vi.advanceTimersByTimeAsync(0);

  const card = screen.getByRole("region", { name: "候車" });
  expect(within(card).getByText("車牌 EAL-3333 · 位置 8 秒前")).toBeTruthy();
  expect(within(card).queryByText(/剛離開/)).toBeNull();
});

test("after a restart the 剛離開 line is gone, since the plate was never stored", async () => {
  await waitAtC5ThenAnswer(
    after2518Left([busAfter("EAL-3333", 1), busAfter("EAL-2518", 6)]),
  );
  expect(screen.getByText("EAL-2518 剛離開 桃園市政府・")).toBeTruthy();
  cleanup();

  render(App);
  await vi.advanceTimersByTimeAsync(0);

  const card = screen.getByRole("region", { name: "候車" });
  expect(within(card).getByText("車牌 EAL-3333 · 位置 8 秒前")).toBeTruthy();
  expect(within(card).queryByText(/剛離開/)).toBeNull();
});
