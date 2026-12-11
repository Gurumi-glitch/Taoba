import { cleanup, fireEvent, render, screen } from "@testing-library/svelte";
import { afterEach, expect, test, vi } from "vitest";
import Sheet from "./Sheet.svelte";

const STATION_PX = 704;
const SLIDING_PX = 752;
const FULL_PX = 764;

let resized: (entries: { target: Element }[]) => void = () => {};

class FakeResizeObserver {
  constructor(callback: typeof resized) {
    resized = callback;
  }
  observe() {}
  unobserve() {}
  disconnect() {}
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function renderSheet() {
  vi.stubGlobal("ResizeObserver", FakeResizeObserver);
  const reported = { height: 0 };
  render(Sheet, {
    label: "附近與最愛",
    stop: "station",
    get height() {
      return reported.height;
    },
    set height(next: number) {
      reported.height = next;
    },
  });
  const sheet = screen.getByRole("region", { name: "附近與最愛" });
  let px = STATION_PX;
  Object.defineProperty(sheet, "offsetHeight", { get: () => px });
  resized([{ target: sheet }]);
  return {
    reported,
    sheet,
    grow(next: number) {
      px = next;
      resized([{ target: sheet }]);
    },
  };
}

test("a sliding sheet reports its height only once it comes to rest", async () => {
  const { reported, sheet, grow } = renderSheet();
  expect(reported.height).toBe(STATION_PX);

  await fireEvent(
    sheet,
    new TransitionEvent("transitionrun", { propertyName: "height" }),
  );
  grow(SLIDING_PX);
  expect(reported.height).toBe(STATION_PX);

  grow(FULL_PX);
  await fireEvent(
    sheet,
    new TransitionEvent("transitionend", { propertyName: "height" }),
  );
  expect(reported.height).toBe(FULL_PX);
});
