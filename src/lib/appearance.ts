import type { Theme } from "./MapView.svelte";

export type Appearance = "system" | Theme;

const APPEARANCE_KEY = "appearance";
const APPEARANCES: Appearance[] = ["system", "light", "dark"];

function isAppearance(value: unknown): value is Appearance {
  return APPEARANCES.some((a) => a === value);
}

export function savedAppearance(): Appearance {
  const saved = localStorage.getItem(APPEARANCE_KEY);
  return isAppearance(saved) ? saved : "system";
}

export function rememberAppearance(choice: Appearance): void {
  localStorage.setItem(APPEARANCE_KEY, choice);
}
