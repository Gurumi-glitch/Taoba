import type { RouteGroup } from "./bindings/ipc";

const SEARCHES_KEY = "recentSearches";
const ROUTES_KEY = "recentRoutes";
const RECENT_KEPT = 10;

function isTextList(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((v) => typeof v === "string");
}

function readList(key: string): string[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(key) ?? "");
    return isTextList(saved) ? saved : [];
  } catch {
    return [];
  }
}

function keep(key: string, list: string[]): string[] {
  localStorage.setItem(key, JSON.stringify(list));
  return list;
}

function putFirst(key: string, text: string): string[] {
  const rest = readList(key).filter((t) => t !== text);
  return keep(key, [text, ...rest].slice(0, RECENT_KEPT));
}

export function recentSearches(): string[] {
  return readList(SEARCHES_KEY);
}

export function rememberSearch(text: string): string[] {
  return putFirst(SEARCHES_KEY, text);
}

export function forgetSearch(text: string): string[] {
  return keep(
    SEARCHES_KEY,
    recentSearches().filter((t) => t !== text),
  );
}

export function forgetAllSearches(): string[] {
  return keep(SEARCHES_KEY, []);
}

export function recentRoutes(): RouteGroup[] {
  return readList(ROUTES_KEY);
}

export function rememberRoute(group: RouteGroup): void {
  putFirst(ROUTES_KEY, group);
}
