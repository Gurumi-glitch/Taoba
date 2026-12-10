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

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", NoResizeObserver);
  /* No WebGL2 context, as on an old Android WebView. */
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
  mockIPC((cmd) => (cmd === "app_info" ? { version: "1.2.3" } : undefined));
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
