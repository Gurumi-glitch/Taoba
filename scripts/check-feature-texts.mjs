// Fails when a verify-taoba feature recipe names zh-TW text the app does not
// draw: every run of Han text in the recipes must start or end a run in the
// app's source. A run may also go on past source text that a value ({…} or
// ${…}) directly follows, or start before source text a value directly
// precedes, as composed text does. NOT_SOURCE lists runs no source holds.
//   node scripts/check-feature-texts.mjs
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import process from "node:process";

const RECIPES = ".agents/skills/verify-taoba/features/*.md";
const SOURCE = [
  "src/*.svelte",
  "src/*.ts",
  "src-tauri/src/*.rs",
  "src-tauri/tauri.conf.json",
  ":!*.test.ts",
  ":!*.bench.ts",
  ":!src/lib/favoriteFixtures.ts",
  ":!src-tauri/src/**/tests.rs",
  ":!src-tauri/src/**/tests/*",
];
const NOT_SOURCE = new Map([
  ["中原", "a Stop name from the golden route"],
  ["台北", "a typed search query"],
  ["火星", "a typed search query"],
  ["目前畫面", "an XPath that matches part of the report note"],
  ["首頁", "a canvas board group"],
  ["桌面", "a canvas board group"],
  ["首頁．最愛", "a canvas board"],
  ["首頁．最愛／附近", "a canvas board"],
  ["桌面．站牌與地圖", "a canvas board"],
  ["站牌．東山里", "a canvas board"],
  ["站牌．更新失敗的四種狀態", "a canvas board"],
  ["路線．", "a canvas board"],
  ["往桃園巨蛋", "a canvas board"],
]);

const RUN = /\p{Script=Han}[\p{Script=Han}\u3000-\u303f\uff01-\uff5e]*/gu;

function files(...spec) {
  return execFileSync("git", ["ls-files", "--", ...spec], { encoding: "utf8" })
    .split("\n")
    .filter(Boolean);
}

function sourceRuns() {
  const runs = [];
  for (const file of files(...SOURCE)) {
    const text = readFileSync(file, "utf8");
    for (const m of text.matchAll(RUN)) {
      runs.push({
        text: m[0],
        valueBefore: text[m.index - 1] === "}",
        valueAfter: "${".includes(text[m.index + m[0].length] ?? "-"),
      });
    }
  }
  return runs;
}

function isDrawn(run, source) {
  return source.some(
    (s) =>
      s.text.startsWith(run) ||
      s.text.endsWith(run) ||
      (s.valueAfter && run.startsWith(s.text)) ||
      (s.valueBefore && run.endsWith(s.text)),
  );
}

function complaints() {
  const source = sourceRuns();
  const named = new Map();
  for (const file of files(RECIPES)) {
    for (const m of readFileSync(file, "utf8").matchAll(RUN)) {
      if (!named.has(m[0])) named.set(m[0], file);
    }
  }
  const self = "scripts/check-feature-texts.mjs";
  const found = [];
  for (const [run, file] of named) {
    const drawn = isDrawn(run, source);
    if (drawn && NOT_SOURCE.has(run))
      found.push(`${self}: the app draws ${run}; remove it from NOT_SOURCE`);
    if (!drawn && !NOT_SOURCE.has(run))
      found.push(
        `${file}: the app draws no ${run}; quote the text the code draws, or add it to NOT_SOURCE in ${self} with the reason no source holds it`,
      );
  }
  for (const run of NOT_SOURCE.keys()) {
    if (!named.has(run))
      found.push(`${self}: no recipe names ${run}; remove it from NOT_SOURCE`);
  }
  return found;
}

const found = complaints();
for (const line of found) process.stderr.write(`${line}\n`);
process.exit(found.length > 0 ? 1 : 0);
