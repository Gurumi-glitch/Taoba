import { fireEvent, render, screen, waitFor } from "@testing-library/svelte";
import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { afterEach, expect, test, vi } from "vitest";
import Report from "./Report.svelte";

const TYPED = "1 路在東山里顯示 4 分，車 10 分後才到。";

let reports: unknown[] = [];

function relay(answer: () => Promise<null>): void {
  reports = [];
  mockIPC((cmd, args) => {
    if (cmd === "app_info") return { version: "1.2.3", reportMaxChars: 4000 };
    if (cmd !== "send_report") return undefined;
    reports.push(args);
    return answer();
  });
}

function field(): HTMLTextAreaElement {
  const box = screen.getByRole("textbox", {
    name: "哪裡不對，或你希望怎麼改",
  });
  if (!(box instanceof HTMLTextAreaElement)) throw new Error("no textarea");
  return box;
}

afterEach(() => {
  clearMocks();
  vi.restoreAllMocks();
});

test("the hint names the app version and the screen the report comes from", async () => {
  relay(() => Promise.resolve(null));
  render(Report, { screen: "候車", ondone: () => {} });

  expect(
    await screen.findByText(
      "送出後會傳給開發者，會一起附上 App 版本 1.2.3 和目前畫面「候車」。不附手機型號、系統版本或你的位置。",
    ),
  ).toBeTruthy();
});

test("送出 stays off until the rider writes something", async () => {
  relay(() => Promise.resolve(null));
  render(Report, { screen: "附近", ondone: () => {} });
  const send = screen.getByRole("button", { name: "送出" });
  expect(send).toHaveProperty("disabled", true);

  await fireEvent.input(field(), { target: { value: "  \n " } });
  expect(send).toHaveProperty("disabled", true);

  await fireEvent.input(field(), { target: { value: TYPED } });
  expect(send).toHaveProperty("disabled", false);
});

test("a sent report thanks the rider, and 完成 closes the view", async () => {
  let deliver = () => {};
  relay(() => new Promise((resolve) => (deliver = () => resolve(null))));
  const ondone = vi.fn();
  render(Report, { screen: "附近", ondone });
  await fireEvent.input(field(), { target: { value: TYPED } });

  await fireEvent.click(screen.getByRole("button", { name: "送出" }));
  const sending = screen.getByRole("button", { name: "送出中" });
  expect(sending).toHaveProperty("disabled", true);
  deliver();

  expect(await screen.findByText("已送出，謝謝你的回報。")).toBeTruthy();
  expect(reports).toEqual([{ text: TYPED, screen: "附近" }]);
  expect(screen.queryByRole("textbox")).toBeNull();
  await fireEvent.click(screen.getByRole("button", { name: "完成" }));
  expect(ondone).toHaveBeenCalledOnce();
});

test("a failed send keeps the text and offers 再試一次", async () => {
  relay(() => Promise.reject({ kind: "unavailable", message: "回報沒有送出" }));
  render(Report, { screen: "附近", ondone: () => {} });
  await fireEvent.input(field(), { target: { value: TYPED } });

  await fireEvent.click(screen.getByRole("button", { name: "送出" }));

  expect(
    await screen.findByText("送不出去，內容還在，稍後再試一次"),
  ).toBeTruthy();
  expect(field().value).toBe(TYPED);
  const retry = screen.getByRole("button", { name: "再試一次" });
  expect(retry).toHaveProperty("disabled", false);
  await fireEvent.click(retry);
  expect(reports).toHaveLength(2);
});

test("the field takes no more than the command's limit", async () => {
  relay(() => Promise.resolve(null));
  render(Report, { screen: "附近", ondone: () => {} });

  await waitFor(() => expect(field().maxLength).toBe(4000));
});

test("a report the command refuses shows why, with no retry", async () => {
  relay(() =>
    Promise.reject({ kind: "invalid", message: "回報內容超過 4000 字" }),
  );
  render(Report, { screen: "附近", ondone: () => {} });
  await fireEvent.input(field(), { target: { value: TYPED } });

  await fireEvent.click(screen.getByRole("button", { name: "送出" }));

  expect(await screen.findByText("回報內容超過 4000 字")).toBeTruthy();
  expect(screen.queryByText("送不出去，內容還在，稍後再試一次")).toBeNull();
  expect(screen.queryByRole("button", { name: "再試一次" })).toBeNull();
  expect(field().value).toBe(TYPED);
});

test("the field starts from the draft it is given", () => {
  relay(() => Promise.resolve(null));
  render(Report, { screen: "附近", text: TYPED, ondone: () => {} });

  expect(field().value).toBe(TYPED);
});
