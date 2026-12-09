import { recommended } from "@effect/tsgo/oxlint-presets";
import { configDefaults, defineConfig } from "vite-plus";

// What fmt and lint stay out of: agent tooling assets and the vendored anti-slop
// plugin, which are copied sources rather than project code. The rest is written
// by a build, or by `changeset version`.
const ignoredByFmtAndLint = [
  ".agents/**",
  // Changesets indents a changelog entry by the two spaces of the list marker it
  // sits under, including the blank lines inside a multi-paragraph entry, so
  // every release writes trailing whitespace the formatter would strip again.
  "**/CHANGELOG.md",
  "tools/oxlint/anti-slop/**",
];

// Anti-slop polices the evidence production code carries. `unknown` is parsed at
// the I/O boundary, a cast carries a justification, and `typeof` does not narrow.
// A test does the opposite on purpose, because it fabricates fixtures, casts into
// internals, and asserts on runtime values. Every rule stops at test files except
// the two named below. A rule added later is off in tests until it is named there.
const antiSlopRules = {
  // Enabled with the plugin. It catches the spread half of the quadratic
  // accumulation `no-reduce-accumulator-copy` catches.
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
  // These APIs take the value itself, so a call reads inside out where a
  // `.pipe(...)` stage reads left to right; the rewrite is mechanical.
  "anti-slop-effect/prefer-pipe-for-data-last-apis": "warn",
  // Deep call nesting is a readability prompt, not a defect, and a nested
  // value does not always have the `.pipe(...)` a staged chain would call.
  "anti-slop-effect/prefer-pipe-over-nesting": "warn",
} as const;

const antiSlopRulesCheckedInTests = [
  // No other file mocks a module, so this rule has no subject outside tests.
  "anti-slop/no-module-mocking",
  // Blank-line formatting rather than evidence, and it autofixes, so tests keep
  // the spacing the rest of the repository has.
  "anti-slop/require-readable-spacing",
];

const antiSlopRulesOffInTests = Object.fromEntries(
  Object.keys(antiSlopRules)
    .filter((rule) => !antiSlopRulesCheckedInTests.includes(rule))
    .map((rule) => [rule, "off"] as const),
);

// Vitest decides what a test is by name, so these names also decide where
// anti-slop stops.
const testFilePatterns = ["**/*.test.*", "**/*.spec.*"];

export default defineConfig({
  staged: {
    "*": "effect-tsgo vp check --fix",
  },
  test: {
    // `references/` holds symlinks to sibling checkouts that `.agents/prepare`
    // creates. Those are other repositories, which run their own tests, so this
    // workspace's run stops at its own packages.
    exclude: [...configDefaults.exclude, "references/**"],
  },
  fmt: {
    ignorePatterns: [...ignoredByFmtAndLint],
    // Organize imports into Oxfmt's default groups (builtin, external,
    // internal, relative, style) and sort within each, so import order is a
    // formatter concern rather than something reviewers have to check.
    sortImports: true,
  },
  lint: {
    // The Effect rules ship only in the Oxlint build that `@effect/tsgo`
    // carries, so they arrive through its preset, and every entry point runs
    // `effect-tsgo vp …` instead of `vp …`: plain `vp lint` rejects the
    // `effecttsgo` plugin.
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
      // Only safe fixes reach `vp check --fix` and the editor's fix-all, so
      // marking the unused-import fix safe is what lets both drop it. The
      // dangerous level would drag every other rule's suggestions along.
      // An options object resets the rule's `^_` ignore defaults to none, so they
      // are restated here to keep a stub's unused parameters under `_`.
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
    overrides: [{ files: testFilePatterns, rules: antiSlopRulesOffInTests }],
    options: { typeAware: true, typeCheck: true },
  },
  run: {
    // Cache tasks, not `package.json` scripts (the Vite+ default). Script
    // caching would also cover long-running commands like a dev server, whose
    // cached output would be replayed instead of served.
    cache: { tasks: true, scripts: false },
  },
});
