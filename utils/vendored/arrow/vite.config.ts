import { defineConfig } from "vite-plus";

// Upstream tests import `effect/arrow` and `effect/encoding/*`, which only exist
// once the PRs land. Point those specifiers at the vendored sources so the test
// files can stay verbatim. Exact matches, so `effect/encoding/Hex` still comes
// from `effect`.
const upstream = [
  { find: /^effect\/arrow$/, replacement: "./src/arrow/index.ts" },
  // SHIM: local barrel of the vendored encoding modules, for the `effect/encoding` import.
  { find: /^effect\/encoding$/, replacement: "./src/encoding/index.ts" },
  { find: /^effect\/encoding\/Compression$/, replacement: "./src/encoding/Compression.ts" },
  { find: /^effect\/encoding\/FlatBuffers$/, replacement: "./src/encoding/FlatBuffers.ts" },
  { find: /^effect\/encoding\/Parquet$/, replacement: "./src/encoding/Parquet.ts" },
  { find: /^effect\/encoding\/Thrift$/, replacement: "./src/encoding/Thrift.ts" },
  // SHIM: local stand-in for `effect/internal/dateTime`, which `effect` does not export.
  { find: /^effect\/internal\/dateTime$/, replacement: "./src/internal/dateTime.ts" },
];

export default defineConfig({
  resolve: { alias: upstream },
  test: {
    alias: upstream,
    server: {
      deps: {
        // `vi.spyOn` needs the module namespace to be configurable, which only
        // an inlined module has.
        inline: ["effect"],
      },
    },
  },
  fmt: {},
  lint: {},
});
