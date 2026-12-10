import { fireEvent, render, screen } from "@testing-library/svelte";
import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import App from "./App.svelte";

/* jsdom has no ResizeObserver, which bind:offsetHeight needs. */
class NoResizeObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
}

const ROW = {
  routeId: "LHY30101",
  routeGroup: "LHY30101,LHY30102",
  routeNo: "1",
  destination: "桃園巨蛋",
  eta: { kind: "minutes", value: 6 },
};

const IPC: Record<string, unknown> = {
  app_info: { version: "1.2.3" },
  station: { name: "東山里", poles: [], rows: [ROW] },
  route: {
    number: "1",
    name: "中壢 - 桃園",
    directions: [
      {
        routeId: "LHY30101",
        destination: "桃園巨蛋",
        stops: [],
        vehicles: [],
      },
    ],
  },
  route_line: [],
};

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", NoResizeObserver);
  /* No WebGL2 context, as on an old Android WebView. */
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
  mockIPC((cmd) => IPC[cmd]);
});
afterEach(() => {
  clearMocks();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

test("says the map cannot be drawn when WebGL is missing", async () => {
  render(App);

  expect(
    await screen.findByText("地圖無法顯示：這台裝置不支援 WebGL2"),
  ).toBeTruthy();
});

test("credits the basemap on the map", () => {
  render(App);

  expect(screen.getByText("© 內政部國土測繪中心")).toBeTruthy();
});

test("on a phone the handle cycles the sheet half, full, peek", async () => {
  window.innerWidth = 390;
  render(App);
  const sheet = screen.getByRole("region", { name: "附近與最愛" });

  expect(sheet.style.height).toBe("var(--sheet-half)");
  await fireEvent.click(screen.getByRole("button", { name: "展開面板" }));
  expect(sheet.style.height).toBe("var(--sheet-full)");
  await fireEvent.click(screen.getByRole("button", { name: "收起面板" }));
  expect(sheet.style.height).toBe("var(--sheet-peek)");
  await fireEvent.click(screen.getByRole("button", { name: "拉高面板" }));
  expect(sheet.style.height).toBe("var(--sheet-half)");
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

test("tapping a route number opens its route in the sheet, and back returns", async () => {
  window.innerWidth = 390;
  render(App);

  await fireEvent.click(await screen.findByRole("button", { name: "1" }));

  expect(screen.getByRole("region", { name: "路線 1" })).toBeTruthy();
  expect(
    await screen.findByRole("heading", { name: "往 桃園巨蛋" }),
  ).toBeTruthy();
  await fireEvent.click(screen.getByRole("button", { name: "回到東山里" }));
  expect(await screen.findByRole("heading", { name: "東山里" })).toBeTruthy();
  expect(screen.getByRole("region", { name: "附近與最愛" })).toBeTruthy();
});
