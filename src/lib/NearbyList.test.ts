import { fireEvent, render, screen } from "@testing-library/svelte";
import { expect, test, vi } from "vitest";
import type { CommandError, Eta, Nearby } from "./bindings/ipc";
import NearbyList from "./NearbyList.svelte";

const FOUND: Nearby = {
  radiusM: 300,
  widenedFromM: null,
  stations: [
    {
      name: "東山里",
      stopId: "4856",
      at: { lat: 24.97, lon: 121.26 },
      distanceM: 120,
      next: { routeNo: "156", eta: { kind: "minutes", value: 3 } },
    },
  ],
  ageS: 0,
};

const UNAVAILABLE: CommandError = {
  kind: "unavailable",
  message: "公車網站暫時沒有回應",
};

function show(
  ageS: number,
  error: CommandError | null,
  onretry = vi.fn(),
  found = FOUND,
) {
  return render(NearbyList, {
    found,
    error,
    updatedAt: Date.now() - ageS * 1000,
    loading: false,
    rider: { kind: "none" },
    onopen: () => {},
    onlocate: () => {},
    onretry,
  });
}

function nextBus(container: HTMLElement): Element | null {
  return container.querySelector(".tb-eta");
}

test("says updates failed after 60 s and retries on 立即更新", async () => {
  const onretry = vi.fn();
  const { container } = show(61, UNAVAILABLE, onretry);

  expect(container.querySelector(".tb-status.is-failed")).not.toBeNull();
  expect(screen.getByText("更新失敗，顯示 61 秒前的資料")).toBeTruthy();
  await fireEvent.click(screen.getByRole("button", { name: /立即更新$/ }));
  expect(onretry).toHaveBeenCalledOnce();
  expect(nextBus(container)?.classList.contains("is-stale")).toBe(true);
});

test("shows only skeleton rows after 5 min without an update", () => {
  const { container } = show(301, UNAVAILABLE);

  expect(container.querySelector(".tb-row")).toBeNull();
  expect(screen.getByText("超過 5 分鐘沒更新的不顯示時間")).toBeTruthy();
  expect(screen.getByLabelText("載入中")).toBeTruthy();
});

test("a row gives the distance and no route count", () => {
  const { container } = show(0, null);

  expect(container.querySelector(".tb-dest")?.textContent).toBe("120 公尺");
});

function nextIs(eta: Eta): Nearby {
  const next = { routeNo: "1816", eta };
  return { ...FOUND, stations: FOUND.stations.map((s) => ({ ...s, next })) };
}

test.each([
  { eta: { kind: "minutes", value: 3 }, lines: ["3 分"] },
  { eta: { kind: "scheduled", hour: 22, minute: 34 }, lines: ["22:34"] },
  {
    eta: { kind: "firstStop", hour: 22, minute: 30 },
    lines: ["22:30", "首站發車"],
  },
  {
    eta: { kind: "headway", minutes: 15 },
    lines: ["每 15 分", "網站只給班距"],
  },
] satisfies { eta: Eta; lines: string[] }[])(
  "the next bus as $eta.kind reads $lines",
  ({ eta, lines }) => {
    const { container } = show(0, null, vi.fn(), nextIs(eta));

    const shown = [...(nextBus(container)?.children ?? [])];
    expect(shown.map((el) => el.textContent?.trim())).toEqual(lines);
  },
);
