import { readFileSync } from "node:fs";
import { expect, test } from "vitest";

const read = (path: string) => readFileSync(path, "utf8");
const tokens = read("docs/design/tokens.css");
const day = read("src-tauri/icons/android/values/themes.xml");
const night = read("src-tauri/icons/android/values-night/themes.xml");

function tokenIn(theme: string): string | undefined {
  const block = tokens.split("}").find((b) => b.includes(theme));
  return block?.match(/--surface:\s*([^;]+);/)?.[1]?.toLowerCase();
}

function surfaceIn(xml: string): string | undefined {
  return xml.match(/<color name="surface">([^<]+)</)?.[1]?.toLowerCase();
}

test.each([
  { xml: day, theme: '[data-theme="light"]' },
  { xml: night, theme: '[data-theme="dark"]' },
])(
  "the Android start screen uses token surface of $theme",
  ({ xml, theme }) => {
    const token = tokenIn(theme);

    expect(token).toMatch(/^#[0-9a-f]{6}$/);
    expect(surfaceIn(xml)).toBe(token);
  },
);
