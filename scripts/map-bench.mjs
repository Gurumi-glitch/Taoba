// Measures how fast the built UI draws the Map in headless Chromium.
//   node scripts/map-bench.mjs base|new
// It writes src-tauri/target/bench/map-<label>.json. Tauri IPC is answered
// from src-tauri/golden/. The app's basemap protocol is stood in for by a
// route that, like the Rust handler, answers from a tile folder that starts
// empty each run and fetches a missing tile from the live NLSC site.
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import process from "node:process";
import { chromium } from "playwright-core";
import { preview } from "vite";

const RUNS = 5;
const SETTLE_MS = 500;
const POLL_MS = 50;
const SETTLE_TIMEOUT_MS = 30_000;
const MEDIAN = 0.5;
const P95 = 0.95;
const PHONE = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3 };
const SWIFTSHADER = ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"];
const BASEMAP_HOST = "basemap.localhost";
const NLSC_WMTS = "https://wmts.nlsc.gov.tw/wmts/";
const ANY_ORIGIN = { "access-control-allow-origin": "*" };
const STATION_13209_ROW = 'a[href="#13209"]';
const DRAG_FROM = { x: 300, y: 250 };
const DRAG_STEPS = 120;
const DRAG_STEP_PX = 2;

const label = process.argv[2];
const out = `src-tauri/target/bench/map-${label}.json`;

async function golden(name) {
  return JSON.parse(await readFile(`src-tauri/golden/${name}.json`, "utf8"));
}

function instrument(answers) {
  window.__TAURI_INTERNALS__ = {
    invoke: async (cmd) => {
      if (cmd in answers) return answers[cmd];
      throw { kind: "unavailable", message: cmd };
    },
    convertFileSrc: (path, protocol) =>
      `http://${protocol}.localhost/${encodeURIComponent(path)}`,
  };
  const bench = { lastDrawAt: 0, frames: [], framing: false };
  const gl = WebGL2RenderingContext.prototype;
  for (const name of [
    "drawArrays",
    "drawElements",
    "drawArraysInstanced",
    "drawElementsInstanced",
    "drawRangeElements",
  ]) {
    const draw = gl[name];
    gl[name] = function (...args) {
      bench.lastDrawAt = Date.now();
      return draw.apply(this, args);
    };
  }
  window.mapBench = bench;
}

function watchTiles(page) {
  const tiles = { pending: new Set(), done: [] };
  page.on("request", (r) => {
    if (new URL(r.url()).host === BASEMAP_HOST) tiles.pending.add(r);
  });
  page.on("requestfinished", (r) => {
    if (!tiles.pending.delete(r)) return;
    tiles.done.push({ at: Date.now(), ms: r.timing().responseEnd });
  });
  page.on("requestfailed", (r) => tiles.pending.delete(r));
  return tiles;
}

async function answerTile(route, dir) {
  const { pathname } = new URL(route.request().url());
  const [layer, z, x, y] = pathname.slice(1).split("/");
  const file = join(dir, layer, z, x, y);
  const kept = await readFile(file).catch(() => null);
  if (kept) return route.fulfill({ body: kept, headers: ANY_ORIGIN });
  const url = `${NLSC_WMTS}${layer}/default/GoogleMapsCompatible/${z}/${y}/${x}`;
  const nlsc = await route.fetch({ url }).catch(() => null);
  if (!nlsc?.ok()) return route.fulfill({ status: 502, headers: ANY_ORIGIN });
  const body = await nlsc.body();
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, body);
  return route.fulfill({ body, headers: ANY_ORIGIN });
}

async function settle({ page, tiles }, since) {
  const deadline = Date.now() + SETTLE_TIMEOUT_MS;
  while (Date.now() < deadline) {
    await page.waitForTimeout(POLL_MS);
    const last = await page.evaluate(() => window.mapBench.lastDrawAt);
    const arrived = tiles.done.filter((t) => t.at >= since);
    const lastTile = Math.max(since, ...arrived.map((t) => t.at));
    const quiet = Date.now() - last >= SETTLE_MS;
    if (tiles.pending.size === 0 && last > lastTile && quiet) {
      return { ms: last - since, tiles: arrived.map((t) => t.ms) };
    }
  }
  const pending = [...tiles.pending].map((r) => r.url()).join(" ");
  throw new Error(
    `the Map did not settle within ${SETTLE_TIMEOUT_MS} ms; tiles pending: ${pending}`,
  );
}

async function open(context, url) {
  const page = await context.newPage();
  const shown = { page, tiles: watchTiles(page) };
  const since = Date.now();
  await page.goto(url);
  return { ...shown, drawn: await settle(shown, since) };
}

async function zoomIn(shown) {
  await shown.page.locator(".maplibregl-canvas").focus();
  const since = Date.now();
  await shown.page.keyboard.press("Equal");
  return settle(shown, since);
}

async function openRoute1(shown) {
  const since = Date.now();
  await shown.page.locator(STATION_13209_ROW).click();
  const pill = shown.page.getByRole("button", { name: "1", exact: true });
  await pill.first().click();
  await shown.page.locator(".tb-bus.chip").first().waitFor();
  await settle(shown, since);
}

function startFrames() {
  const bench = window.mapBench;
  bench.frames = [];
  bench.framing = true;
  const tick = (t) => {
    bench.frames.push(t);
    if (bench.framing) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

function stopFrames() {
  window.mapBench.framing = false;
  return window.mapBench.frames;
}

async function pan({ page }) {
  await page.mouse.move(DRAG_FROM.x, DRAG_FROM.y);
  await page.mouse.down();
  await page.evaluate(startFrames);
  for (let i = 1; i <= DRAG_STEPS; i++) {
    await page.mouse.move(DRAG_FROM.x - i * DRAG_STEP_PX, DRAG_FROM.y);
  }
  const times = await page.evaluate(stopFrames);
  await page.mouse.up();
  return times.slice(1).map((t, i) => t - times[i]);
}

async function run(browser, answers, url) {
  const context = await browser.newContext(PHONE);
  await context.addInitScript(instrument, answers);
  const dir = await mkdtemp(join(tmpdir(), "map-bench-tiles-"));
  await context.route(`http://${BASEMAP_HOST}/**`, (r) => answerTile(r, dir));
  const first = await open(context, url);
  const zoom = await zoomIn(first);
  await first.page.close();
  const again = await open(context, url);
  await openRoute1(again);
  const frames = await pan(again);
  await context.close();
  await rm(dir, { recursive: true });
  return { cold: first.drawn, warm: again.drawn, zoom, frames };
}

function quantile(values, q) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))];
}

function summary(runs) {
  const median = (pick) => quantile(runs.map(pick), MEDIAN);
  const frames = runs.flatMap((r) => r.frames);
  return {
    "open, empty cache": median((r) => r.cold.ms),
    "open, empty cache: tiles": median((r) => r.cold.tiles.length),
    "open, empty cache: slowest tile": median((r) => Math.max(...r.cold.tiles)),
    "open, cached": median((r) => r.warm.ms),
    "zoom z16 to z17": median((r) => r.zoom.ms),
    "zoom z16 to z17: tiles": median((r) => r.zoom.tiles.length),
    "zoom z16 to z17: slowest tile": median((r) => Math.max(...r.zoom.tiles)),
    "pan frame, median": quantile(frames, MEDIAN),
    "pan frame, p95": quantile(frames, P95),
  };
}

const answers = {
  favorites: [],
  stations: [],
  nearby: await golden("nearby"),
  station: await golden("station_13209"),
  route: await golden("route_1"),
  route_line: [],
};
const server = await preview({ logLevel: "silent" });
const browser = await chromium.launch({ args: SWIFTSHADER });
try {
  const runs = [];
  for (let i = 0; i < RUNS; i++) {
    runs.push(await run(browser, answers, server.resolvedUrls.local[0]));
  }
  const result = summary(runs);
  await writeFile(out, `${JSON.stringify(result, null, 2)}\n`);
  process.stdout.write(`${out}\n${JSON.stringify(result, null, 2)}\n`);
} finally {
  await browser.close();
  await server.close();
}
