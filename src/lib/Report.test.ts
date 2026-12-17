import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/svelte";
import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { afterEach, expect, test, vi } from "vitest";
import { deferred } from "./deferred";
import Report, { ReportForm } from "./Report.svelte";

const TYPED = "1 路在東山里顯示 4 分，車 10 分後才到。";

let reports: unknown[] = [];

function relay(answer: () => Promise<null>): void {
  reports = [];
  mockIPC((cmd, args) => {
    if (cmd === "app_info") {
      return {
        version: "1.2.3",
        reportMaxChars: 4000,
        reportModelMaxChars: 64,
      };
    }
    if (cmd !== "send_report") return undefined;
    reports.push(args);
    return answer();
  });
}

const PROBLEM_LABEL = "發生什麼事？你原本想做什麼？";

function field(name = PROBLEM_LABEL): HTMLTextAreaElement {
  const box = screen.getByRole("textbox", { name });
  if (!(box instanceof HTMLTextAreaElement)) throw new Error("no textarea");
  return box;
}

function modelField(): HTMLInputElement {
  const box = screen.getByRole("textbox", { name: "手機型號（選填）" });
  if (!(box instanceof HTMLInputElement)) throw new Error("no input");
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
      "送出後會傳給開發者，並附上 App 版本 1.2.3 和目前畫面「候車」。App 不會讀取你的手機資訊或位置；手機型號只有你自己填了才會送出。",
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
  const delivery = deferred<null>();
  relay(() => delivery.promise);
  const ondone = vi.fn();
  render(Report, { screen: "附近", ondone });
  await fireEvent.input(field(), { target: { value: TYPED } });

  await fireEvent.click(screen.getByRole("button", { name: "送出" }));
  const sending = screen.getByRole("button", { name: "送出中" });
  expect(sending).toHaveProperty("disabled", true);
  delivery.resolve(null);

  expect(await screen.findByText("已送出，謝謝你。")).toBeTruthy();
  expect(reports).toEqual([
    { kind: "problem", text: TYPED, model: "", screen: "附近" },
  ]);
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

test("the fields take no more than the command's limits", async () => {
  relay(() => Promise.resolve(null));
  render(Report, { screen: "附近", ondone: () => {} });

  await waitFor(() => expect(field().maxLength).toBe(4000));
  expect(modelField().maxLength).toBe(64);
});

test("the form opens on 問題回報 with an empty phone model", () => {
  relay(() => Promise.resolve(null));
  render(Report, { screen: "附近", ondone: () => {} });

  const kinds = screen.getByRole("radiogroup", { name: "回報類型" });
  expect(within(kinds).getByRole("radio", { name: "問題回報" })).toHaveProperty(
    "ariaChecked",
    "true",
  );
  expect(field().placeholder).toBe(
    "例：1 路在東山里顯示 4 分，車 10 分後才到。",
  );
  expect(modelField().value).toBe("");
  expect(modelField().placeholder).toBe("例：品牌和型號（設定 › 關於手機）");
});

test("功能建議 changes the field's words and is sent with the model typed", async () => {
  relay(() => Promise.resolve(null));
  render(Report, { screen: "附近", ondone: () => {} });

  await fireEvent.click(screen.getByRole("radio", { name: "功能建議" }));
  const box = field("你想要什麼？用在什麼情況？");
  expect(box.placeholder).toBe("例：希望公車快到站時，手機可以提醒我。");
  await fireEvent.input(box, { target: { value: "字大一點" } });
  await fireEvent.input(modelField(), { target: { value: "範例手機 X1" } });
  await fireEvent.click(screen.getByRole("button", { name: "送出" }));

  await screen.findByText("已送出，謝謝你。");
  expect(reports).toEqual([
    {
      kind: "suggestion",
      text: "字大一點",
      model: "範例手機 X1",
      screen: "附近",
    },
  ]);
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

test("the draft cannot change while 送出中", async () => {
  const delivery = deferred<null>();
  relay(() => delivery.promise);
  render(Report, { screen: "附近", ondone: () => {} });
  await fireEvent.input(field(), { target: { value: TYPED } });
  await fireEvent.click(screen.getByRole("button", { name: "送出" }));
  await screen.findByRole("button", { name: "送出中" });

  expect(field().readOnly).toBe(true);
  expect(modelField().readOnly).toBe(true);
  await fireEvent.click(screen.getByRole("radio", { name: "功能建議" }));
  expect(screen.getByRole("radio", { name: "問題回報" })).toHaveProperty(
    "ariaChecked",
    "true",
  );
  delivery.resolve(null);
  await screen.findByText("已送出，謝謝你。");
});

test("the form starts from the draft it is given", () => {
  relay(() => Promise.resolve(null));
  const form = new ReportForm();
  form.edit({ kind: "suggestion", text: "字大一點", model: "X1" });
  render(Report, { screen: "附近", form, ondone: () => {} });

  expect(field("你想要什麼？用在什麼情況？").value).toBe("字大一點");
  expect(modelField().value).toBe("X1");
});
