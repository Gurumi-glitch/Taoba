import js from "@eslint/js";
import svelte from "eslint-plugin-svelte";
import globals from "globals";
import ts from "typescript-eslint";
import local from "./scripts/eslint-rules.js";

const MAX_NESTING_DEPTH = 3;

const INVOKE_IN_API_ONLY = {
  name: "@tauri-apps/api/core",
  importNames: ["invoke"],
  message: "Call the command through src/lib/api.ts.",
};

const ONE_LOCATION_REQUEST = {
  name: "@tauri-apps/plugin-geolocation",
  importNames: ["requestPermissions"],
  message:
    "Ask through askForLocation in src/lib/location.ts: Android keeps one permission callback, so a second request in flight never answers (#201).",
};

export default ts.config(
  { ignores: ["dist", "src-tauri", "tools", "src/lib/bindings"] },
  js.configs.recommended,
  ...ts.configs.strict,
  ...svelte.configs.recommended,
  {
    languageOptions: { globals: globals.browser },
    linterOptions: { noInlineConfig: true },
  },
  { files: ["*.config.*"], languageOptions: { globals: globals.node } },
  {
    files: ["src/**/*.ts", "src/**/*.svelte"],
    languageOptions: {
      parserOptions: {
        projectService: true,
        extraFileExtensions: [".svelte"],
      },
    },
    rules: {
      "@typescript-eslint/switch-exhaustiveness-check": [
        "error",
        { considerDefaultExhaustiveForUnions: false },
      ],
    },
  },
  {
    files: ["**/*.svelte", "**/*.svelte.ts"],
    languageOptions: { parserOptions: { parser: ts.parser } },
  },
  {
    files: ["src/**/*.svelte"],
    plugins: { local },
    rules: { "local/no-bindable-write-after-await": "error" },
  },
  {
    rules: {
      "no-console": "error",
      "max-depth": ["error", MAX_NESTING_DEPTH],
      "@typescript-eslint/consistent-type-assertions": [
        "error",
        { assertionStyle: "never" },
      ],
      "@typescript-eslint/no-explicit-any": "error",
      "@typescript-eslint/no-non-null-assertion": "error",
      "@typescript-eslint/ban-ts-comment": [
        "error",
        { "ts-expect-error": true, "ts-ignore": true, "ts-nocheck": true },
      ],
      "@typescript-eslint/no-magic-numbers": [
        "error",
        {
          ignore: [-1, 0, 1, 2],
          ignoreArrayIndexes: true,
          ignoreDefaultValues: true,
          ignoreTypeIndexes: true,
        },
      ],
    },
  },
  {
    files: ["src/**/*.ts", "src/**/*.svelte"],
    ignores: ["src/lib/api.ts", "src/lib/location.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        { paths: [INVOKE_IN_API_ONLY, ONE_LOCATION_REQUEST] },
      ],
    },
  },
  {
    files: ["src/lib/location.ts"],
    rules: {
      "no-restricted-imports": ["error", { paths: [INVOKE_IN_API_ONLY] }],
    },
  },
  {
    files: ["src/**/*.ts", "src/**/*.svelte"],
    ignores: ["**/*.test.ts"],
    rules: {
      "no-restricted-syntax": [
        "error",
        {
          selector:
            ":matches(FunctionDeclaration, FunctionExpression, ArrowFunctionExpression)[async=true] CatchClause ThrowStatement",
          message:
            "Turn an unknown rejection into a message with commandErrorOf instead of rethrowing, so no loading state stays forever.",
        },
      ],
    },
  },
  {
    files: ["**/*.test.ts"],
    rules: { "@typescript-eslint/no-magic-numbers": "off" },
  },
);
