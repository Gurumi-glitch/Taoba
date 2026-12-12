import { cleanup, fireEvent, render, screen } from "@testing-library/svelte";
import { afterEach, expect, test, vi } from "vitest";
import UpdateStatus from "./UpdateStatus.svelte";

const NOW = 1_800_000_000_000;

afterEach(cleanup);

function renderAged(ageMs: number) {
  const onretry = vi.fn();
  render(UpdateStatus, { updatedAt: NOW - ageMs, now: NOW, onretry });
  return { onretry, line: screen.getByRole("button", { name: /秒前更新/ }) };
}

test("a tap on the status line refreshes once the cache has run out", async () => {
  const { onretry, line } = renderAged(25_000);

  await fireEvent.click(line);

  expect(onretry).toHaveBeenCalledOnce();
});

test("a tap inside the 20 s cache answers 剛更新過 without asking again", async () => {
  const { onretry, line } = renderAged(5_000);

  await fireEvent.click(line);

  expect(onretry).not.toHaveBeenCalled();
  expect(line.textContent).toContain("剛更新過");
});

test("a tap on the line of data over 60 s old refreshes", async () => {
  const onretry = vi.fn();
  render(UpdateStatus, { updatedAt: NOW - 75_000, now: NOW, onretry });

  await fireEvent.click(
    screen.getByRole("button", { name: /顯示 75 秒前的資料/ }),
  );

  expect(onretry).toHaveBeenCalledOnce();
});
