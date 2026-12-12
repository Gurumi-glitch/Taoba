import type { ListedRoute } from "./bindings/ipc";

export function folded(text: string): string {
  return text.toUpperCase().replaceAll("臺", "台");
}

export function byNumber(a: ListedRoute, b: ListedRoute): number {
  return a.routeNo.localeCompare(b.routeNo, "zh-Hant", { numeric: true });
}
