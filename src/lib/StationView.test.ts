import { cleanup, fireEvent, render, screen } from "@testing-library/svelte";
import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { tick } from "svelte";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type {
  CommandError,
  Eta,
  Evidence,
  Pole,
  Row,
  Station,
} from "./bindings/ipc";
import { deferred } from "./deferred";
import type { RouteMap } from "./routeMap";
import StationView from "./StationView.svelte";

afterEach(() => {
  cleanup();
  clearMocks();
});

const scrolled: Element[] = [];

beforeEach(() => {
  scrolled.length = 0;
  Object.defineProperty(Element.prototype, "scrollIntoView", {
    configurable: true,
    value: function (this: Element) {
      scrolled.push(this);
    },
  });
});

function pole(id: string, letter: string | null): Pole {
  return {
    id,
    letter,
    position: { lat: 24.99, lon: 121.31 },
    stopIds: [`${id}-1`, `${id}-2`],
  };
}

function row(routeNo: string, poleId: string, eta: Eta): Row {
  return {
    routeId: `R${routeNo}`,
    routeGroup: `R${routeNo}`,
    routeNo,
    destination: "終點",
    stopId: `${poleId}-1`,
    pole: poleId,
    eta,
    tripChangesKnown: true,
  };
}

const THREE_POLES: Station = {
  stopId: "13209",
  name: "復興中正路口(桃園火車站)",
  position: { lat: 24.99, lon: 121.31 },
  poles: [pole("1340", "A"), pole("1341", "B"), pole("139642", "C")],
  rows: [
    row("9023", "139642", { kind: "arriving" }),
    row("T105", "1340", { kind: "arriving" }),
    row("5301", "1341", { kind: "minutes", value: 24 }),
    row("101", "1340", { kind: "minutes", value: 27 }),
  ],
  ageS: 0,
};

function serve(station: Station): void {
  mockIPC((cmd) => (cmd === "station" ? station : undefined));
}

function rowsShown(container: HTMLElement): string[] {
  return [...container.querySelectorAll(".tb-row .tb-pill")].map(
    (pill) => pill.textContent?.trim() ?? "",
  );
}

function chipsShown(container: HTMLElement): string[] {
  return [...container.querySelectorAll(".tb-chip")].map((chip) => {
    const pressed = chip.getAttribute("aria-pressed") === "true";
    return `${chip.textContent?.trim()}${pressed ? "*" : ""}`;
  });
}

test("rows keep time order, with no Pole letter on them", async () => {
  serve(THREE_POLES);
  const { container } = render(StationView, {
    onroute: () => {},
    stopId: "13209",
  });

  await screen.findByText("T105");
  expect(rowsShown(container)).toEqual(["9023", "T105", "5301", "101"]);
  expect(container.querySelector(".tb-row .tb-pole")).toBeNull();
});

test("each row has a star, pressed for the saved routes", async () => {
  serve(THREE_POLES);
  const onstar = vi.fn();
  const onroute = vi.fn();
  render(StationView, {
    onroute,
    stopId: "13209",
    isStarred: (r: Row) => r.routeNo === "5301",
    onstar,
  });

  await screen.findByText("T105");
  const stars = screen.getAllByRole("button", { name: /最愛/ });
  expect(stars.map((b) => b.getAttribute("aria-label"))).toEqual([
    "把 9023 加入最愛",
    "把 T105 加入最愛",
    "從最愛移除 5301",
    "把 101 加入最愛",
  ]);
  await fireEvent.click(
    screen.getByRole("button", { name: "把 T105 加入最愛" }),
  );
  expect(onstar).toHaveBeenCalledWith(THREE_POLES.rows[1]);
  expect(onroute).not.toHaveBeenCalled();
});

test("tapping a row opens its route from the stop that row is at", async () => {
  serve(THREE_POLES);
  const onroute = vi.fn();
  render(StationView, { onroute, stopId: "13209" });

  await fireEvent.click(await screen.findByText("5301"));

  expect(onroute).toHaveBeenCalledWith(
    expect.objectContaining({ routeId: "R5301", stopId: "1341-1" }),
    "復興中正路口(桃園火車站)",
  );
});

test("each half of an out-and-back Route is its own row, opening its own half", async () => {
  const half = (leg: "out" | "back", minutes: number): Row => ({
    ...row("130", "1341", { kind: "minutes", value: minutes }),
    leg,
    destination: leg === "out" ? "榮民之家" : "桃園",
    stopId: `130-${leg}`,
  });
  serve({ ...THREE_POLES, rows: [half("back", 56), half("out", 60)] });
  const onroute = vi.fn();
  const { container } = render(StationView, { onroute, stopId: "13209" });

  await screen.findByText("往 榮民之家");
  expect(rowsShown(container)).toEqual(["130", "130"]);
  await fireEvent.click(screen.getByText("往 桃園"));

  expect(onroute).toHaveBeenCalledWith(
    expect.objectContaining({ leg: "back", stopId: "130-back" }),
    "復興中正路口(桃園火車站)",
  );
});

test("a single-Pole Station has no Pole chips", async () => {
  serve({
    stopId: "4856",
    name: "東山里",
    position: { lat: 24.97, lon: 121.26 },
    poles: [pole("3504", null)],
    rows: [row("1", "3504", { kind: "minutes", value: 6 })],
    ageS: 0,
  });
  const { container } = render(StationView, {
    onroute: () => {},
    stopId: "4856",
  });

  await screen.findByText("1");
  expect(container.querySelector(".tb-filter")).toBeNull();
});

test("Pole chips offer 全部 and each lettered Pole, 全部 picked", async () => {
  serve(THREE_POLES);
  const { container } = render(StationView, {
    onroute: () => {},
    stopId: "13209",
  });

  await screen.findByText("T105");
  expect(chipsShown(container)).toEqual([
    "全部*",
    "站牌 A",
    "站牌 B",
    "站牌 C",
  ]);
});

test("a picked Pole shows only its rows, still in time order", async () => {
  serve(THREE_POLES);
  const { container } = render(StationView, {
    onroute: () => {},
    stopId: "13209",
    selected: "1340",
  });

  await screen.findByText("T105");
  expect(rowsShown(container)).toEqual(["T105", "101"]);
  expect(chipsShown(container)).toEqual([
    "全部",
    "站牌 A*",
    "站牌 B",
    "站牌 C",
  ]);
});

test("tapping a chip picks its Pole, and 全部 shows every row again", async () => {
  serve(THREE_POLES);
  const { container } = render(StationView, {
    onroute: () => {},
    stopId: "13209",
  });

  await fireEvent.click(await screen.findByRole("button", { name: "站牌 B" }));
  expect(rowsShown(container)).toEqual(["5301"]);

  await fireEvent.click(screen.getByRole("button", { name: "全部" }));
  expect(rowsShown(container)).toEqual(["9023", "T105", "5301", "101"]);
});

test("the list ends with one line on what is checked", async () => {
  serve(THREE_POLES);
  const { container } = render(StationView, {
    onroute: () => {},
    stopId: "13209",
  });

  await screen.findByText("T105");
  const last = container.querySelector("section > :last-child");
  expect(last?.textContent?.trim()).toBe(
    "時間來自桃園市政府公車動態系統。標出 ⚠ 的是我們從車輛位置看出有疑慮的班次，其餘照原樣顯示。",
  );
});

describe("when updates fail", () => {
  const STATION: Station = {
    stopId: "4856",
    name: "東山里",
    position: { lat: 24.97, lon: 121.26 },
    poles: [pole("3504", null)],
    rows: [
      row("1", "3504", { kind: "minutes", value: 6 }),
      row("101", "3504", { kind: "scheduled", hour: 16, minute: 3 }),
    ],
    ageS: 0,
  };

  const UNAVAILABLE: CommandError = {
    kind: "unavailable",
    message: "公車網站暫時沒有回應",
  };
  const OFFLINE: CommandError = { kind: "offline", message: "沒有網路連線" };
  const FORMAT_CHANGED: CommandError = {
    kind: "formatChanged",
    message: "公車網站改版了，這個 app 需要更新",
  };

  let fail: CommandError | null = null;
  let answer: Station = STATION;
  let hang = false;

  beforeEach(() => {
    vi.useFakeTimers();
    fail = null;
    answer = STATION;
    hang = false;
    mockIPC(() => {
      if (hang) return new Promise(() => {});
      return fail ? Promise.reject(fail) : answer;
    });
  });
  afterEach(() => vi.useRealTimers());

  async function advance(seconds: number): Promise<void> {
    await vi.advanceTimersByTimeAsync(seconds * 1000);
    await tick();
  }

  async function openThenFail(error: CommandError): Promise<HTMLElement> {
    const { container } = render(StationView, {
      onroute: () => {},
      stopId: "4856",
    });
    await advance(0);
    fail = error;
    return container;
  }

  function etaOf(container: HTMLElement, routeNo: string): Element | null {
    const rows = [...container.querySelectorAll(".tb-row")];
    const row = rows.find(
      (r) => r.querySelector(".tb-pill")?.textContent === routeNo,
    );
    return row?.querySelector(".tb-eta") ?? null;
  }

  function failedBar(container: HTMLElement): Element | null {
    return container.querySelector(".tb-status.is-failed");
  }

  function barTexts(container: HTMLElement): string[] {
    const bar = failedBar(container);
    const parts = bar?.querySelectorAll(":scope > span") ?? [];
    return [...parts].map((p) => p.textContent.trim());
  }

  function etaTexts(container: HTMLElement, routeNo: string): string[] {
    const parts =
      etaOf(container, routeNo)?.querySelectorAll(".tb-eta-big, .tb-eta-sub") ??
      [];
    return [...parts].map((p) => p.textContent.trim()).filter(Boolean);
  }

  test("counts the data age from when the site gave the answer", async () => {
    mockIPC(() => ({ ...STATION, ageS: 15 }));
    render(StationView, { onroute: () => {}, stopId: "4856" });

    await advance(0);

    expect(screen.getByText("15 秒前更新")).toBeTruthy();
  });

  test("keeps the normal header for the first 60 s of failures", async () => {
    const container = await openThenFail(UNAVAILABLE);

    await advance(60);

    expect(failedBar(container)).toBeNull();
    expect(screen.getByText("60 秒前更新")).toBeTruthy();
    expect(etaOf(container, "1")?.classList.contains("is-live")).toBe(true);
  });

  test("turns the header orange and greys countdowns with their age after 60 s", async () => {
    const container = await openThenFail(UNAVAILABLE);

    await advance(61);

    expect(barTexts(container)).toEqual([
      "更新失敗，顯示 61 秒前的資料",
      "立即更新",
    ]);
    expect(etaOf(container, "1")?.classList.contains("is-stale")).toBe(true);
    expect(etaTexts(container, "1")).toEqual(["6 分", "61 秒前的資料"]);
    expect(etaOf(container, "101")?.classList.contains("is-sched")).toBe(true);
  });

  test("shows only skeleton rows after 5 min", async () => {
    const container = await openThenFail(OFFLINE);

    await advance(300);
    expect(etaTexts(container, "1")).toEqual(["6 分", "5 分鐘前的資料"]);

    await advance(1);
    expect(barTexts(container)).toEqual([
      "更新失敗，顯示 5 分鐘前的資料",
      "立即更新",
    ]);
    expect(container.querySelector(".tb-row")).toBeNull();
    expect(screen.getByText("超過 5 分鐘沒更新的不顯示時間")).toBeTruthy();
    expect(screen.getByLabelText("載入中")).toBeTruthy();
  });

  test("an old answer stays grey with its age while the next fetch runs", async () => {
    answer = { ...STATION, ageS: 90 };
    const { container } = render(StationView, {
      onroute: () => {},
      stopId: "4856",
    });
    await advance(0);
    expect(screen.getByText("顯示 90 秒前的資料")).toBeTruthy();

    hang = true;
    await advance(20);

    const status = container.querySelector(".tb-status");
    expect(status?.classList.contains("is-stale")).toBe(true);
    expect(status?.classList.contains("is-loading")).toBe(true);
    expect(status?.textContent?.trim()).toBe("顯示 110 秒前的資料，更新中");
    expect(etaTexts(container, "1")).toEqual(["6 分", "110 秒前的資料"]);
  });

  test("shows 更新中 and skeleton rows until the first answer", async () => {
    hang = true;
    const { container } = render(StationView, {
      onroute: () => {},
      stopId: "4856",
    });
    await advance(0);

    expect(container.querySelector(".tb-status.is-loading")).not.toBeNull();
    expect(screen.getByText("更新中")).toBeTruthy();
    expect(screen.getByLabelText("載入中")).toBeTruthy();
  });

  test("names a format change instead of the data age", async () => {
    const container = await openThenFail(FORMAT_CHANGED);

    await advance(20 + 180);

    expect(barTexts(container)).toEqual([
      "公車網站改版了，這個 app 需要更新",
      "立即更新",
    ]);
  });

  test("立即更新 fetches at once and clears the failure", async () => {
    const container = await openThenFail(FORMAT_CHANGED);
    await advance(90);
    fail = null;

    await fireEvent.click(screen.getByRole("button", { name: /立即更新$/ }));
    await advance(0);

    expect(failedBar(container)).toBeNull();
    expect(screen.getByText("0 秒前更新")).toBeTruthy();
    expect(etaOf(container, "1")?.classList.contains("is-live")).toBe(true);
  });

  test("shows the cause and 立即更新 when nothing was ever fetched", async () => {
    fail = OFFLINE;
    const { container } = render(StationView, {
      onroute: () => {},
      stopId: "4856",
    });
    await advance(0);

    expect(barTexts(container)).toEqual(["沒有網路連線", "立即更新"]);
  });
});

describe("the Evidence panel", () => {
  const STATION: Station = {
    stopId: "4856",
    name: "東山里",
    position: { lat: 24.97, lon: 121.26 },
    poles: [pole("3504", null)],
    rows: [
      row("1", "3504", { kind: "minutes", value: 6 }),
      row("5068", "3504", { kind: "minutes", value: 14 }),
      {
        ...row("301", "3504", { kind: "scheduled", hour: 17, minute: 38 }),
        tripChangesKnown: false,
      },
    ],
    ageS: 0,
  };
  const BACKED: Evidence = {
    check: {
      kind: "backed",
      slip: { times: 3, minutes: 7 },
      stalledMinutes: null,
    },
    vehicle: {
      plate: "EAL-0573",
      position: { lat: 24.96, lon: 121.24 },
      positionAgeS: 9,
      speedKmh: 18.2,
      accessible: false,
      passed: { name: "桃園公車站", stopsAway: 5 },
    },
    history: [
      { hour: 15, minute: 31, eta: { kind: "minutes", value: 7 } },
      { hour: 15, minute: 34, eta: { kind: "minutes", value: 9 } },
    ],
    ageS: 0,
  };
  const UNBACKED: Evidence = {
    check: { kind: "noVehicle" },
    vehicle: null,
    history: [{ hour: 15, minute: 31, eta: { kind: "minutes", value: 14 } }],
    ageS: 0,
  };

  let evidence: Evidence = BACKED;
  let checked: unknown[] = [];
  let answer: Station = STATION;
  let seen: RouteMap | null = null;

  beforeEach(() => {
    vi.useFakeTimers();
    evidence = BACKED;
    checked = [];
    answer = STATION;
    seen = null;
    mockIPC((cmd, args) => {
      if (cmd === "station") return answer;
      if (cmd === "route_line") return [];
      checked.push(args);
      return evidence;
    });
  });
  afterEach(() => vi.useRealTimers());

  async function advance(seconds: number): Promise<void> {
    await vi.advanceTimersByTimeAsync(seconds * 1000);
    await tick();
  }

  function rowOf(container: HTMLElement, routeNo: string): Element {
    const rows = [...container.querySelectorAll(".tb-row")];
    const found = rows.find(
      (r) => r.querySelector(".tb-pill")?.textContent?.trim() === routeNo,
    );
    if (!found) throw new Error(`no row ${routeNo}`);
    return found;
  }

  async function open(routeNo: string): Promise<HTMLElement> {
    const { container } = render(StationView, {
      onroute: () => {},
      stopId: "4856",
      get bus() {
        return seen;
      },
      set bus(next: RouteMap | null) {
        seen = next;
      },
    });
    await advance(0);
    const opener = rowOf(container, routeNo).querySelector("[aria-expanded]");
    if (!(opener instanceof HTMLElement)) throw new Error("no opener");
    await fireEvent.click(opener);
    await advance(0);
    return container;
  }

  function panelTexts(container: HTMLElement): string[] {
    const items = container.querySelectorAll(
      ".tb-evidence dt, .tb-evidence dd",
    );
    return [...items].map((i) => i.textContent?.trim() ?? "");
  }

  function etaTexts(container: HTMLElement, routeNo: string): string[] {
    const parts = rowOf(container, routeNo).querySelectorAll(
      ".tb-eta-big, .tb-eta-sub",
    );
    return [...parts].map((p) => p.textContent?.trim() ?? "").filter(Boolean);
  }

  test("rows not checked carry no mark", async () => {
    const { container } = render(StationView, {
      onroute: () => {},
      stopId: "4856",
    });
    await advance(0);

    expect(etaTexts(container, "5068")).toEqual(["14 分"]);
    expect(container.querySelector(".tb-note")).toBeNull();
    expect(container.querySelector(".tb-evidence")).toBeNull();
    expect(checked).toEqual([]);
  });

  test("opening a row checks it and shows its evidence", async () => {
    const container = await open("5068");

    expect(checked).toEqual([
      {
        group: "R5068",
        direction: { routeId: "R5068" },
        stopId: "3504-1",
        priority: "tap",
        id: expect.any(String),
      },
    ]);
    expect(panelTexts(container)).toEqual([
      "車牌",
      "EAL-0573",
      "位置",
      "桃園公車站，還有 5 站",
      "更新",
      "9 秒前 · 時速 18 公里",
      "預估紀錄",
      "15:31 7 分15:34 9 分",
    ]);
    expect(etaTexts(container, "5068")).toEqual(["14 分"]);
    expect(
      rowOf(container, "5068").querySelector(".tb-note")?.textContent?.trim(),
    ).toBe("已延後 3 次，共 +7 分");
    expect(etaTexts(container, "1")).toEqual(["6 分"]);
  });

  test.each([
    { accessible: true, signs: ["EAL-0573"] },
    { accessible: false, signs: [] },
  ])(
    "a backing vehicle with accessible $accessible has the sign after $signs",
    async ({ accessible, signs }) => {
      const { vehicle } = BACKED;
      if (!vehicle) throw new Error("no backing vehicle");
      evidence = { ...BACKED, vehicle: { ...vehicle, accessible } };

      await open("5068");

      const shown = screen.queryAllByRole("img", { name: "無障礙車" });
      expect(shown.map((s) => s.previousSibling?.textContent)).toEqual(signs);
    },
  );

  test("an open panel checks its route again every 60 s", async () => {
    await open("5068");

    await advance(59);
    expect(checked.length).toBe(1);
    await advance(1);
    expect(checked.length).toBe(2);
  });

  test("tapping the ETA again closes the panel and stops checking", async () => {
    const container = await open("5068");

    const opener = rowOf(container, "5068").querySelector("[aria-expanded]");
    if (!(opener instanceof HTMLElement)) throw new Error("no opener");
    await fireEvent.click(opener);
    await advance(30);

    expect(container.querySelector(".tb-evidence")).toBeNull();
    expect(checked.length).toBe(1);
    expect(etaTexts(container, "5068")).toEqual(["14 分"]);
  });

  test("a closed row keeps its doubt tag, and the tag opens the panel", async () => {
    const container = await open("5068");
    await fireEvent.click(
      screen.getByRole("button", { name: /看證據/, expanded: true }),
    );
    await advance(0);
    expect(container.querySelector(".tb-evidence")).toBeNull();

    await fireEvent.click(
      screen.getByRole("button", { name: "已延後 3 次，共 +7 分" }),
    );
    await advance(0);

    expect(container.querySelector(".tb-evidence")).not.toBeNull();
    expect(checked.length).toBe(2);
  });

  test("a closed row's doubt tag goes once its check is over 60 s old", async () => {
    const container = await open("5068");
    await fireEvent.click(
      screen.getByRole("button", { name: /看證據/, expanded: true }),
    );
    await advance(60);
    expect(rowOf(container, "5068").querySelector(".tb-note")).not.toBeNull();

    await advance(1);

    expect(rowOf(container, "5068").querySelector(".tb-note")).toBeNull();
  });

  test("an open row closes when it leaves the answer", async () => {
    const container = await open("5068");
    answer = {
      ...STATION,
      rows: STATION.rows.filter((r) => r.routeNo !== "5068"),
    };
    await advance(20);
    await advance(120);

    expect(container.querySelector(".tb-evidence")).toBeNull();
    expect(seen).toBeNull();
    expect(checked.length).toBe(1);
  });

  test("an open row stays open while it stays in the answer", async () => {
    const container = await open("5068");
    await advance(20);

    expect(container.querySelector(".tb-evidence")).not.toBeNull();
    expect(seen?.buses.map((b) => b.chip)).toEqual(["5068 · EAL-0573"]);
  });

  test("a row with no backing vehicle says so", async () => {
    evidence = UNBACKED;
    const container = await open("5068");

    expect(panelTexts(container)).toEqual([
      "車牌",
      "—",
      "位置",
      "沒有車在路上",
      "預估紀錄",
      "15:31 14 分",
    ]);
    expect(etaTexts(container, "5068")).toEqual(["14 分", "網站預估"]);
  });

  test("a row whose trip changes the site refused says so", async () => {
    await open("301");

    expect(screen.getByText("這條路線查不到班次異動")).toBeTruthy();
  });

  test("a row whose trip changes are known says nothing of them", async () => {
    await open("5068");

    expect(screen.queryByText("這條路線查不到班次異動")).toBeNull();
  });
});

test("another stop clears the old Station until its own answer comes", async () => {
  mockIPC((_cmd, args) =>
    typeof args === "object" &&
    args !== null &&
    "stopId" in args &&
    args.stopId === "13209"
      ? THREE_POLES
      : new Promise(() => {}),
  );
  const view = render(StationView, { onroute: () => {}, stopId: "13209" });
  expect(await screen.findByText("T105")).toBeTruthy();

  await view.rerender({ stopId: "4856", shown: null, updatedAt: 0 });

  expect(screen.queryByText("T105")).toBeNull();
});

test("leaving the Station cancels its request still waiting", async () => {
  const asked: unknown[] = [];
  const cancelled: unknown[] = [];
  mockIPC((cmd, args) => {
    if (cmd === "cancel") cancelled.push(args);
    if (cmd !== "station") return undefined;
    asked.push(args);
    return deferred<Station>().promise;
  });
  const { unmount } = render(StationView, {
    onroute: () => {},
    stopId: "13209",
  });
  await tick();

  unmount();

  expect(asked).toEqual([
    { stopId: "13209", priority: "tap", id: expect.any(String) },
  ]);
  expect(cancelled).toEqual([{ id: expect.any(String) }]);
  expect(asked).toMatchObject(cancelled);
});
