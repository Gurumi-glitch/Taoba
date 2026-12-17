import { fireEvent, render, screen } from "@testing-library/svelte";
import { expect, test, vi } from "vitest";
import TimetableHead from "./TimetableHead.svelte";

const timetable = {
  routeId: "LHY30101",
  origin: "中壢總站",
  destination: "桃園",
};

test("names the Direction and the first stop the times leave from", () => {
  render(TimetableHead, { routeNo: "1", timetable });

  expect(screen.getByRole("heading", { name: "時刻表" })).toBeTruthy();
  expect(screen.getByText("往 桃園 · 起站中壢總站")).toBeTruthy();
});

test("the back button closes the timetable", async () => {
  const onback = vi.fn();
  render(TimetableHead, { routeNo: "1", timetable, onback });

  await fireEvent.click(screen.getByRole("button", { name: "回到路線 1" }));

  expect(onback).toHaveBeenCalledOnce();
});
