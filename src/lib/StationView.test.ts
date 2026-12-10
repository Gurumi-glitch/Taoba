import { fireEvent, render, screen } from "@testing-library/svelte";
import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { tick } from "svelte";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { CommandError, Eta, Pole, Row, Station } from "./bindings/ipc";
import StationView from "./StationView.svelte";

afterEach(clearMocks);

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
    pole: poleId,
    eta,
  };
}

const THREE_POLES: Station = {
  name: "復興中正路口(桃園火車站)",
  poles: [pole("1340", "A"), pole("1341", "B"), pole("139642", "C")],
  rows: [
    row("9023", "139642", { kind: "arriving" }),
    row("T105", "1340", { kind: "arriving" }),
    row("5301", "1341", { kind: "minutes", value: 24 }),
    row("101", "1340", { kind: "minutes", value: 27 }),
  ],
};

function serve(station: Station): void {
  mockIPC((cmd) => (cmd === "station" ? station : undefined));
}

/** Each row's route number and Pole letter, top to bottom. */
function rowsShown(container: HTMLElement): string[] {
  return [...container.querySelectorAll(".tb-row")].map((r) =>
    [r.querySelector(".tb-pill"), r.querySelector(".tb-pole")]
      .map((e) => e?.textContent ?? "")
      .join(" ")
      .trim(),
  );
}

test("rows keep time order, each with its Pole letter", async () => {
  serve(THREE_POLES);
  const { container } = render(StationView, {
    onroute: () => {},
    stopId: "13209",
  });

  await screen.findByText("復興中正路口(桃園火車站)");
  expect(rowsShown(container)).toEqual(["9023 C", "T105 A", "5301 B", "101 A"]);
  expect(screen.getByLabelText("站牌柱 C").textContent).toBe("C");
  expect(
    screen.getByText(
      "3 支站牌柱 · 6 個站牌 · 點地圖上的字母，那支的車移到最上面",
    ),
  ).toBeTruthy();
});

test("a single-Pole Station shows no letters", async () => {
  serve({
    name: "東山里",
    poles: [pole("3504", null)],
    rows: [row("1", "3504", { kind: "minutes", value: 6 })],
  });
  const { container } = render(StationView, {
    onroute: () => {},
    stopId: "4856",
  });

  await screen.findByText("東山里");
  expect(container.querySelector(".tb-pole")).toBeNull();
  expect(screen.getByText("1 條路線")).toBeTruthy();
});

test("a selected Pole's rows move to the top, still in time order", async () => {
  serve(THREE_POLES);
  const { container } = render(StationView, {
    onroute: () => {},
    stopId: "13209",
    selected: "1340",
  });

  await screen.findByText("站牌 A 的車");
  expect(rowsShown(container)).toEqual(["T105 A", "101 A", "9023 C", "5301 B"]);
  expect(screen.getByText("其他站牌柱")).toBeTruthy();
  expect(
    screen.getByText("站牌 A 的車排在前面 · 再點一次地圖字母取消"),
  ).toBeTruthy();
  const chips = screen.getAllByLabelText(/站牌柱/);
  expect(chips.map((c) => c.classList.contains("is-selected"))).toEqual([
    true,
    true,
    false,
    false,
  ]);
});

test("顯示全部 restores time order", async () => {
  serve(THREE_POLES);
  const { container } = render(StationView, {
    onroute: () => {},
    stopId: "13209",
    selected: "1340",
  });

  await fireEvent.click(
    await screen.findByRole("button", { name: "顯示全部" }),
  );

  expect(screen.queryByText("其他站牌柱")).toBeNull();
  expect(rowsShown(container)).toEqual(["9023 C", "T105 A", "5301 B", "101 A"]);
});

test("tapping a row does not select its Pole", async () => {
  serve(THREE_POLES);
  const { container } = render(StationView, {
    onroute: () => {},
    stopId: "13209",
  });

  await screen.findByText("復興中正路口(桃園火車站)");
  await fireEvent.click(screen.getByText("5301"));

  expect(screen.queryByText("其他站牌柱")).toBeNull();
  expect(rowsShown(container)[0]).toBe("9023 C");
});

describe("when updates fail", () => {
  const STATION: Station = {
    name: "東山里",
    poles: [pole("3504", null)],
    rows: [
      row("1", "3504", { kind: "minutes", value: 6 }),
      row("101", "3504", { kind: "scheduled", hour: 16, minute: 3 }),
    ],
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

  /** Answers `station` with the station until `fail` is set, then with it. */
  let fail: CommandError | null = null;

  beforeEach(() => {
    vi.useFakeTimers();
    fail = null;
    mockIPC(() => (fail ? Promise.reject(fail) : STATION));
  });
  afterEach(() => vi.useRealTimers());

  async function advance(seconds: number): Promise<void> {
    await vi.advanceTimersByTimeAsync(seconds * 1000);
    await tick();
  }

  /** Opens the view on data fetched at t = 0 and fails every fetch after. */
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

  /** The failed bar's cause, data age and button texts, in order. */
  function barTexts(container: HTMLElement): string[] {
    const bar = failedBar(container);
    const parts = bar?.querySelectorAll(":scope > span > span, button") ?? [];
    return [...parts].map((p) => p.textContent.trim());
  }

  /** The big text and small word of a row's ETA. */
  function etaTexts(container: HTMLElement, routeNo: string): string[] {
    const parts =
      etaOf(container, routeNo)?.querySelectorAll(".tb-eta-big, .tb-eta-sub") ??
      [];
    return [...parts].map((p) => p.textContent);
  }

  test("keeps the normal header for the first 60 s of failures", async () => {
    const container = await openThenFail(UNAVAILABLE);

    await advance(60);

    expect(failedBar(container)).toBeNull();
    expect(screen.getByText("60 秒前更新")).toBeTruthy();
    expect(etaOf(container, "1")?.classList.contains("is-live")).toBe(true);
  });

  test("turns the header orange and fades countdowns after 60 s", async () => {
    const container = await openThenFail(UNAVAILABLE);

    await advance(61);

    expect(barTexts(container)).toEqual([
      "公車網站暫時沒有回應",
      "顯示 1 分鐘前的資料",
      "立即更新",
    ]);
    expect(etaOf(container, "1")?.classList.contains("is-aging")).toBe(true);
    expect(etaTexts(container, "1")).toEqual(["6 分"]);
    expect(etaOf(container, "101")?.classList.contains("is-sched")).toBe(true);
  });

  test("replaces countdowns with 資料過舊 after 5 min", async () => {
    const container = await openThenFail(OFFLINE);

    await advance(300);
    expect(etaTexts(container, "1")).toEqual(["6 分"]);

    await advance(1);
    expect(barTexts(container)).toEqual([
      "沒有網路連線",
      "顯示 5 分鐘前的資料",
      "立即更新",
    ]);
    expect(etaTexts(container, "1")).toEqual(["—", "資料過舊"]);
    expect(etaTexts(container, "101")).toEqual(["16:03", "班表．尚未發車"]);
  });

  test("says a format change is not retried", async () => {
    const container = await openThenFail(FORMAT_CHANGED);

    await advance(20 + 180);

    expect(barTexts(container)).toEqual([
      "公車網站改版了，這個 app 需要更新",
      "顯示 3 分鐘前的資料 · 不會自動重試",
      "立即更新",
    ]);
  });

  test("立即更新 fetches at once and clears the failure", async () => {
    const container = await openThenFail(FORMAT_CHANGED);
    await advance(90);
    fail = null;

    await fireEvent.click(screen.getByRole("button", { name: "立即更新" }));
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
