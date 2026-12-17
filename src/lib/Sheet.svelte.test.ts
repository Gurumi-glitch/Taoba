import { cleanup, fireEvent, render, screen } from "@testing-library/svelte";
import { createRawSnippet, flushSync, tick, type ComponentProps } from "svelte";
import { afterEach, expect, test, vi } from "vitest";
import Sheet, { type Stop } from "./Sheet.svelte";

const STOP_PX: Record<string, number> = {
  "var(--sheet-peek)": 168,
  "var(--sheet-half)": 422,
  "var(--sheet-station)": 704,
  "var(--sheet-full)": 764,
};

let resized: () => void = () => {};

class FakeResizeObserver {
  #seen: Element[] = [];
  constructor(callback: (entries: { target: Element }[]) => void) {
    resized = () => callback(this.#seen.map((target) => ({ target })));
  }
  observe(el: Element) {
    this.#seen.push(el);
  }
  unobserve() {}
  disconnect() {}
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  document.head.replaceChildren();
});

function parentOf(el: HTMLElement): HTMLElement {
  if (!el.parentElement) throw new Error("element has no parent");
  return el.parentElement;
}

function layOut(longList?: HTMLElement): void {
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(
    function (this: HTMLElement) {
      if (longList && this === longList) return 300;
      if (longList && this.parentElement === longList) return 900;
      return STOP_PX[this.style.height] ?? 0;
    },
  );
  resized();
  flushSync();
}

function renderSheet(stop: Stop, { listScrolls = false } = {}) {
  vi.stubGlobal("ResizeObserver", FakeResizeObserver);
  const shown = $state<ComponentProps<typeof Sheet>>({
    label: "附近與最愛",
    stop,
    height: 0,
    scroller: undefined,
    head: createRawSnippet(() => ({ render: () => "<span>附近</span>" })),
    children: createRawSnippet(() => ({
      render: () => "<button type='button'>東山里</button>",
    })),
  });
  const tapped = vi.fn();
  render(Sheet, shown);
  const list = shown.scroller;
  if (!list) throw new Error("sheet has no list");
  layOut(listScrolls ? list : undefined);
  const row = screen.getByRole("button", { name: "東山里" });
  row.addEventListener("click", tapped);
  return {
    shown,
    tapped,
    row,
    list,
    zone: screen.getByText("附近"),
    sheet: screen.getByRole("region", { name: "附近與最愛" }),
  };
}

async function hold(from: Element, dy: number): Promise<void> {
  const at = { pointerId: 1, clientY: 500 };
  await fireEvent.pointerDown(from, at);
  await fireEvent.pointerMove(from, { ...at, clientY: 500 + dy });
}

async function drag(from: Element, dy: number): Promise<void> {
  await hold(from, dy);
  await fireEvent.pointerUp(from, { pointerId: 1, clientY: 500 + dy });
}

async function swipe(from: Element, dy: number): Promise<void> {
  await drag(from, dy);
  await fireEvent.click(from, { detail: 1 });
}

test("a short swipe up on the top zone raises the sheet one stop", async () => {
  const { shown, zone } = renderSheet("half");

  await swipe(zone, -30);

  expect(shown.stop).toBe("station");
});

test("a long drag lands on the stop nearest the finger", async () => {
  const { shown, zone } = renderSheet("peek");

  await swipe(zone, -590);

  expect(shown.stop).toBe("full");
});

test("a short swipe down lowers the sheet one stop", async () => {
  const { shown, zone } = renderSheet("full");

  await swipe(zone, 30);

  expect(shown.stop).toBe("station");
});

test("a wobble under the swipe tolerance leaves the sheet in place", async () => {
  const { shown, zone } = renderSheet("half");

  await swipe(zone, -8);

  expect(shown.stop).toBe("half");
});

test("the list drags the sheet when scrolled to the top", async () => {
  const { shown, list } = renderSheet("half");

  await swipe(list, 40);

  expect(shown.stop).toBe("peek");
});

test("the list scrolled down does not drag the sheet", async () => {
  const { shown, list } = renderSheet("half");
  Object.defineProperty(list, "scrollTop", { value: 120 });
  await fireEvent.scroll(list);

  await swipe(list, 40);

  expect(shown.stop).toBe("half");
});

test("a drag that starts on a row does not also tap the row", async () => {
  const { shown, row, tapped } = renderSheet("half");

  await swipe(row, 40);

  expect(shown.stop).toBe("peek");
  expect(tapped).not.toHaveBeenCalled();
});

test("a tap on a row still reaches the row", async () => {
  const { row, tapped } = renderSheet("half");

  await swipe(row, 3);

  expect(tapped).toHaveBeenCalledOnce();
});

test("a tap after a touch drag, which ends with no click, still lands", async () => {
  const { row, tapped, zone, list } = renderSheet("half");
  await drag(zone, -30);
  Object.defineProperty(list, "scrollTop", { value: 120 });
  await fireEvent.scroll(list);

  await swipe(row, 0);

  expect(tapped).toHaveBeenCalledOnce();
});

test("the sheet reports the height of the stop it snaps to as the snap starts", async () => {
  const motion = document.createElement("style");
  motion.textContent = ".tb-sheet { transition: transform 320ms; }";
  document.head.append(motion);
  const { shown, zone } = renderSheet("half");
  await tick();
  expect(shown.height).toBe(422);

  await swipe(zone, -30);

  expect(shown.height).toBe(704);
});

test("a held drag up stretches the body down to the screen bottom", async () => {
  const { zone, sheet } = renderSheet("peek");

  await hold(zone, -200);

  expect(parentOf(sheet).style.getPropertyValue("--drag-dy")).toBe("-200px");
  expect(sheet.style.height).toBe("calc(var(--sheet-peek) - var(--drag-dy))");
});

test("a held drag leaves the reported height until the snap", async () => {
  const { shown, zone } = renderSheet("peek");
  await tick();

  await hold(zone, -200);

  expect(shown.height).toBe(168);
});

test("a released drag hands the body the height of the new stop", async () => {
  const { zone, sheet } = renderSheet("half");

  await swipe(zone, -30);

  expect(sheet.style.height).toBe("var(--sheet-station)");
});

test.each([
  ["peek", "pan-x"],
  ["half", "pan-x"],
  ["station", "pan-x pan-down"],
  ["full", "pan-x pan-down"],
] as const)(
  "at %s with a long list at the top, the list pans %s",
  (stop, panned) => {
    const { list } = renderSheet(stop, { listScrolls: true });

    expect(list.style.touchAction).toBe(panned);
  },
);

test("at station, a list that fits pans only sideways", () => {
  const { list } = renderSheet("station");

  expect(list.style.touchAction).toBe("pan-x");
});

test.each([
  ["peek", "half"],
  ["half", "station"],
  ["station", "station"],
  ["full", "full"],
] as const)(
  "at %s, a swipe up on a long list at the top leaves the sheet at %s",
  async (stop, landed) => {
    const { shown, list } = renderSheet(stop, { listScrolls: true });

    await swipe(list, -40);

    expect(shown.stop).toBe(landed);
  },
);

test("at station, a swipe up on a list that fits lifts the sheet to full", async () => {
  const { shown, list } = renderSheet("station");

  await swipe(list, -40);

  expect(shown.stop).toBe("full");
});

test("at station, a held drag up on a long list does not move the sheet", async () => {
  const { list, sheet } = renderSheet("station", { listScrolls: true });

  await hold(list, -40);

  expect(parentOf(sheet).style.getPropertyValue("--drag-dy")).toBe("0px");
});

test("at station, a mouse drag up on a long list still taps the row", async () => {
  const { row, tapped } = renderSheet("station", { listScrolls: true });

  await swipe(row, -40);

  expect(tapped).toHaveBeenCalledOnce();
});

test.each([
  ["station", false, "half"],
  ["station", true, "half"],
  ["full", false, "station"],
] as const)(
  "at %s (long list: %s), a swipe down on the list at the top lowers the sheet to %s",
  async (stop, listScrolls, landed) => {
    const { shown, list } = renderSheet(stop, { listScrolls });

    await swipe(list, 40);

    expect(shown.stop).toBe(landed);
  },
);

test("at station, a swipe up on the top zone lifts the sheet to full", async () => {
  const { shown, zone } = renderSheet("station");

  await swipe(zone, -40);

  expect(shown.stop).toBe("full");
});

test.each([
  ["peek", "拉高面板", 40],
  ["full", "收起面板", -40],
] as const)(
  "at %s, a drag on the grip the sheet cannot follow does not also tap %s",
  async (stop, action, dy) => {
    const { shown } = renderSheet(stop);

    await swipe(screen.getByRole("button", { name: action }), dy);

    expect(shown.stop).toBe(stop);
  },
);

test("a mouse released off the sheet ends the drag; hovering does not move it", async () => {
  const { shown, zone, sheet, list, row } = renderSheet("half");
  await fireEvent.pointerDown(zone, { pointerId: 1, clientY: 500, buttons: 1 });
  await fireEvent.pointerUp(document.body, { pointerId: 1, clientY: 470 });

  await fireEvent.pointerMove(list, { pointerId: 1, clientY: 700, buttons: 0 });

  expect(parentOf(sheet).classList.contains("is-dragging")).toBe(false);
  expect(parentOf(sheet).style.getPropertyValue("--drag-dy")).toBe("0px");
  Object.defineProperty(list, "scrollTop", { value: 120 });
  await fireEvent.scroll(list);
  await fireEvent.pointerDown(row, { pointerId: 1, clientY: 700, buttons: 1 });
  await fireEvent.pointerUp(row, { pointerId: 1, clientY: 700 });
  expect(shown.stop).toBe("half");
});

test("a second finger's cancel leaves the first finger's drag", async () => {
  const { zone, sheet } = renderSheet("peek");
  await hold(zone, -200);

  await fireEvent.pointerCancel(zone, { pointerId: 2 });

  expect(parentOf(sheet).style.getPropertyValue("--drag-dy")).toBe("-200px");
});

test("a keyboard click after a touch drag still lands", async () => {
  const { row, tapped, zone } = renderSheet("half");
  await drag(zone, -30);

  await fireEvent.click(row);

  expect(tapped).toHaveBeenCalledOnce();
});
