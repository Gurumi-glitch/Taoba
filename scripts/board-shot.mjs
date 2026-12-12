// Screenshots one canvas board at the phone size in headless Chromium.
//   node scripts/board-shot.mjs <dir>/<board>.dc.html <out>.png
// docs/design/board-vs-app.md says how to fill <dir>.
import process from "node:process";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { chromium } from "playwright-core";

const PHONE = { width: 390, height: 844 };

const [board, out] = process.argv.slice(2);
if (!board || !out) {
  process.stderr.write("usage: board-shot.mjs <board.dc.html> <out.png>\n");
  process.exit(2);
}
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: PHONE });
  await page.goto(pathToFileURL(resolve(board)).href, {
    waitUntil: "networkidle",
  });
  await page.locator(".tb-app").first().waitFor();
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: out });
} finally {
  await browser.close();
}
