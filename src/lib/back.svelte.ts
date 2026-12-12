// One stack of what back closes: each open screen or transient surface holds
// one entry while it is open, and back closes the top one.

import { onBackButtonPress } from "@tauri-apps/api/app";
import type { PluginListener } from "@tauri-apps/api/core";
import { logWarning } from "./api";

const MOUSE_BACK_BUTTON = 3;

type Entry = { close: () => void };

const entries: Entry[] = [];
let depth = $state(0);

export function hold(close: () => void): () => void {
  const entry = { close };
  entries.push(entry);
  depth = entries.length;
  return () => release(entry);
}

function release(entry: Entry): void {
  const i = entries.indexOf(entry);
  if (i >= 0) entries.splice(i, 1);
  depth = entries.length;
}

export function back(): void {
  const top = entries.pop();
  depth = entries.length;
  top?.close();
}

function onkeydown(e: KeyboardEvent): void {
  if (e.key === "Escape") back();
}

function onmouseup(e: MouseEvent): void {
  if (e.button === MOUSE_BACK_BUTTON) back();
}

function isAndroid(): boolean {
  return navigator.userAgent.includes("Android");
}

// Tauri's AppPlugin takes the system back only while a listener is
// registered; without one the system handles it and plays its predictive
// back-to-home animation. So listen only while something can close.
function listenToSystemBack(): () => void {
  let listener: PluginListener | undefined;
  let stopped = false;
  onBackButtonPress(back).then(
    (l) => {
      if (stopped) void l.unregister();
      else listener = l;
    },
    (err: unknown) => void logWarning(String(err)),
  );
  return () => {
    stopped = true;
    void listener?.unregister();
  };
}

export function listenForBack(): void {
  const atHome = $derived(depth === 0);

  $effect(() => {
    window.addEventListener("keydown", onkeydown);
    window.addEventListener("mouseup", onmouseup);
    return () => {
      window.removeEventListener("keydown", onkeydown);
      window.removeEventListener("mouseup", onmouseup);
    };
  });

  $effect(() => {
    if (!atHome && isAndroid()) return listenToSystemBack();
  });
}
