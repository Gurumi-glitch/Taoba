import { render, screen } from "@testing-library/svelte";
import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { afterEach, expect, test } from "vitest";
import About from "./About.svelte";

afterEach(() => clearMocks());

test("shows the version, the data source, the use and both NLSC attributions", async () => {
  mockIPC((cmd) => (cmd === "app_info" ? { version: "1.2.3" } : undefined));
  render(About);

  expect(await screen.findByText("1.2.3")).toBeTruthy();
  expect(screen.getByText("桃園市政府公車動態系統")).toBeTruthy();
  expect(screen.getByText("僅供個人、非商業使用")).toBeTruthy();
  expect(
    screen.getByText(
      "內政部國土測繪中心 2025 臺灣通用電子地圖(不含等高線，比例尺小於一萬八千分之一)",
    ),
  ).toBeTruthy();
  expect(
    screen.getByText(
      "此開放資料依政府資料開放授權條款 (Open Government Data License) 進行公眾釋出，使用者於遵守本條款各項規定之前提下，得利用之。",
    ),
  ).toBeTruthy();
  expect(
    screen.getByText("政府資料開放授權條款：https://data.gov.tw/license"),
  ).toBeTruthy();
  expect(
    screen.getByText(
      "放大超過 15 級的地圖取自內政部國土測繪中心 臺灣通用電子地圖 EMAP16",
    ),
  ).toBeTruthy();
});
