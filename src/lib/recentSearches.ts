const RECENT_KEY = "recentSearches";
const RECENT_KEPT = 10;

function isTextList(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((v) => typeof v === "string");
}

export function recentSearches(): string[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(RECENT_KEY) ?? "");
    return isTextList(saved) ? saved : [];
  } catch {
    return [];
  }
}

function keep(list: string[]): string[] {
  localStorage.setItem(RECENT_KEY, JSON.stringify(list));
  return list;
}

export function rememberSearch(text: string): string[] {
  const rest = recentSearches().filter((t) => t !== text);
  return keep([text, ...rest].slice(0, RECENT_KEPT));
}

export function forgetSearch(text: string): string[] {
  return keep(recentSearches().filter((t) => t !== text));
}

export function forgetAllSearches(): string[] {
  return keep([]);
}
