import { render, screen } from "@testing-library/svelte";
import { expect, test } from "vitest";
import type { ListedRoute } from "./bindings/ipc";
import { Listed } from "./listed.svelte";
import RoutePills from "./RoutePills.svelte";

const T105: ListedRoute = {
  routeId: "1",
  routeGroup: "T105",
  routeNo: "T105",
  name: "T105",
};

test("a failed reload keeps a loaded route list without an error line", async () => {
  const routes = new Listed<ListedRoute>();
  routes.load(() => Promise.resolve([T105]));
  await Promise.resolve();
  const failed = Promise.reject({ kind: "offline", message: "沒有網路連線" });
  routes.load(() => failed);
  await failed.catch(() => {});

  render(RoutePills, { routes, saved: [], onroute: () => {} });

  expect(await screen.findByRole("button", { name: "T105" })).toBeTruthy();
  expect(screen.queryByText("沒有網路連線")).toBeNull();
});

test("a failed first load shows the error", async () => {
  const routes = new Listed<ListedRoute>();
  const failed = Promise.reject({ kind: "offline", message: "沒有網路連線" });
  routes.load(() => failed);
  await failed.catch(() => {});

  render(RoutePills, { routes, saved: [], onroute: () => {} });

  expect(await screen.findByText("沒有網路連線")).toBeTruthy();
});
