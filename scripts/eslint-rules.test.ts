import { RuleTester } from "eslint";
import svelteParser from "svelte-eslint-parser";
import ts from "typescript-eslint";
import { describe, it } from "vitest";
import local from "./eslint-rules.js";

RuleTester.describe = describe;
RuleTester.it = it;

const tester = new RuleTester({
  languageOptions: {
    parser: svelteParser,
    parserOptions: { parser: ts.parser },
  },
});

function component(body: string): string {
  return `<script lang="ts">
  let { draft = $bindable(0) }: { draft?: number } = $props();
  ${body}
</script>`;
}

const late = [{ messageId: "late" }];

tester.run(
  "no-bindable-write-after-await",
  local.rules["no-bindable-write-after-await"],
  {
    valid: [
      "async function f(): Promise<void> { draft = 1; await g(); }",
      "let mine = 0; async function f(): Promise<void> { await g(); mine = 1; }",
      "async function f(): Promise<void> { await g(); const draft = 1; void draft; }",
    ].map((body) => ({
      name: body,
      code: component(body),
      filename: "Probe.svelte",
    })),
    invalid: [
      "async function f(): Promise<void> { await g(); draft = 1; }",
      "async function f(): Promise<void> { draft = await load(); }",
      "async function f(): Promise<void> { draft.x = await load(); }",
      "async function f(): Promise<void> { draft = (await a) + 1; }",
      "async function f(): Promise<void> { await g(); draft++; }",
      "g().then((n) => (draft = n));",
      "g().catch(() => (draft = 0));",
    ].map((body) => ({
      name: body,
      code: component(body),
      filename: "Probe.svelte",
      errors: late,
    })),
  },
);
