import { cloudflareTest } from "@cloudflare/vitest-plugin";
import { recommended } from "@effect/tsgo/oxlint-presets";
import { configDefaults, defineConfig } from "vite-plus";

const ignoredByFmtAndLint = [
  ".agents/**",
  "**/CHANGELOG.md",
  "tools/oxlint/anti-slop/**",
  "utils/vendored/**",
];

const antiSlopRules = {
  "oxc/no-accumulating-spread": "error",
  "anti-slop/no-array-filter-map": "error",
  "anti-slop/no-reduce-accumulator-copy": "error",
  "anti-slop/no-chained-type-assertions": "error",
  "anti-slop/no-conditional-empty-object-spread": "error",
  "anti-slop/no-known-value-widening": "error",
  "anti-slop/no-module-mocking": "error",
  "anti-slop/no-object-parameters": "error",
  "anti-slop/no-reflect-apply": "error",
  "anti-slop/no-reflect-get": "error",
  "anti-slop/no-runtime-typeof": "error",
  "anti-slop/no-shape-in-symbol-names": "error",
  "anti-slop/no-unknown-parameters": "error",
  "anti-slop/no-unknown-returns": "error",
  "anti-slop/no-unknown-type-aliases": "error",
  "anti-slop/no-unsafe-dictionary-type": "error",
  "anti-slop/no-widen-then-assert": "error",
  "anti-slop/require-readable-spacing": "error",
  "anti-slop/require-safety-comment-for-type-assertion": "error",
  "anti-slop-effect/no-manual-effect-error-tag": "error",
  "anti-slop-effect/no-manual-tag-comparison": "error",
  "anti-slop-effect/no-manual-tagged-construction": "error",
  "anti-slop-effect/no-service-constructor-imports": "error",
  "anti-slop-effect/prefer-effect-match": "error",
  "anti-slop-effect/prefer-pipe-for-data-last-apis": "warn",
  "anti-slop-effect/prefer-pipe-over-nesting": "warn",
} as const;

const antiSlopRulesCheckedInTests = [
  "anti-slop/no-module-mocking",
  "anti-slop/require-readable-spacing",
];

const antiSlopRulesOffInTests = Object.fromEntries(
  Object.keys(antiSlopRules)
    .filter((rule) => !antiSlopRulesCheckedInTests.includes(rule))
    .map((rule) => [rule, "off"] as const),
);

const testFilePatterns = ["**/*.test.*", "**/*.spec.*"];

const cloudflareTestPaths = [
  "env/packages/platforms/cloudflare/**/*.test.*",
  "envirt/packages/platform-do/**/*.test.*",
];

export default defineConfig({
  staged: {
    "*": "effect-tsgo vp check --fix",
  },
  test: {
    projects: [
      {
        test: {
          name: "node",
          exclude: [...configDefaults.exclude, "references/**", ...cloudflareTestPaths],
        },
      },
      {
        plugins: [cloudflareTest({})],
        test: {
          name: "workers",
          include: cloudflareTestPaths,
        },
      },
    ],
  },
  fmt: {
    ignorePatterns: [...ignoredByFmtAndLint],
    sortImports: true,
  },
  lint: {
    extends: [recommended],
    ignorePatterns: [...ignoredByFmtAndLint],
    jsPlugins: [
      { name: "vite-plus", specifier: "vite-plus/oxlint-plugin" },
      { name: "anti-slop", specifier: "./tools/oxlint/anti-slop/index.ts" },
      {
        name: "anti-slop-effect",
        specifier: "./tools/oxlint/anti-slop/effect/index.ts",
      },
    ],
    rules: {
      "vite-plus/prefer-vite-plus-imports": "error",
      "no-unused-vars": [
        "warn",
        {
          argsIgnorePattern: "^_",
          fix: { imports: "safe-fix" },
          varsIgnorePattern: "^_",
        },
      ],
      ...antiSlopRules,
    },
    overrides: [
      { files: testFilePatterns, rules: antiSlopRulesOffInTests },
      {
        files: ["envirt/packages/core/**"],
        rules: { "effecttsgo/unstable-api-usage": "off" },
      },
    ],
    options: { typeAware: true, typeCheck: true },
  },
  run: {
    cache: { tasks: true, scripts: false },
  },
});
