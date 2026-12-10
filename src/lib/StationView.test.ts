import { fireEvent, render, screen } from "@testing-library/svelte";
import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { afterEach, expect, test } from "vitest";
import type { Eta, Pole, Row, Station } from "./bindings/ipc";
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
  const { container } = render(StationView, { stopId: "13209" });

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
  const { container } = render(StationView, { stopId: "4856" });

  await screen.findByText("東山里");
  expect(container.querySelector(".tb-pole")).toBeNull();
  expect(screen.getByText("1 條路線")).toBeTruthy();
});

test("a selected Pole's rows move to the top, still in time order", async () => {
  serve(THREE_POLES);
  const { container } = render(StationView, {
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
  const { container } = render(StationView, { stopId: "13209" });

  await screen.findByText("復興中正路口(桃園火車站)");
  await fireEvent.click(screen.getByText("5301"));

  expect(screen.queryByText("其他站牌柱")).toBeNull();
  expect(rowsShown(container)[0]).toBe("9023 C");
});
