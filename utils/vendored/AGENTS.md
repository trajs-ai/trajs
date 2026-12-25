# Vendored Effect modules

Code copied from Effect pull requests that have not been released, so their
features can be used now. Files are byte-for-byte upstream except for the
changes listed below; the root `vite.config.ts` excludes `utils/vendored/**` from
formatting and linting so the copy stays that way.

Upstream: [Effect-TS/effect](https://github.com/Effect-TS/effect), MIT, see the
`LICENSE` in each package.

## Package: `arrow/`

Copied from the `feat/arrow-parquet` branch at
`2c865c1757f03c93afceaaba8463023c78212a1e`, which has the whole Arrow stack
merged: `feat/arrow-support` at `468005af8e` and `feat/encoding-parquet` at
`c06994ca17`. It contains:

| PR | Upstream module | Files |
| --- | --- | --- |
| #10643 | `effect/encoding/FlatBuffers` | `src/encoding/FlatBuffers.ts` |
| #10649 | `effect/arrow` | `src/arrow/{ArrowSchema,ArrowData,ArrowColumn,ArrowTable,ArrowExtension,ArrowIpc}.ts`, `src/arrow/index.ts`, `src/arrow/internal/*` |
| #10652 | `effect/encoding/Thrift` | `src/encoding/Thrift.ts` |
| #10655 | `effect/encoding/Parquet` | `src/encoding/Parquet.ts`, `src/internal/parquet/*`, `src/internal/crc32.ts` |
| #10657 | `effect/encoding/Compression` | `src/encoding/Compression.ts`, `src/internal/compression/*`, `src/internal/inflate.ts` |
| #10666 | `effect/arrow` (`ArrowParquet`) | `src/arrow/ArrowParquet.ts` |

`#10657` is not on the Arrow branch, so `src/encoding/Compression.ts`,
`src/internal/compression/*`, its tests and fixtures come from
`feat/encoding-compression` at `3110798d9733b78454c4224a292f0d881056fc82`
instead. `src/internal/inflate.ts` and `src/internal/crc32.ts` are identical on
both branches, so the Arrow copy of `crc32.ts` already serves Compression.

`src/internal/utf8.ts` and `src/internal/inflate.ts` are `effect`'s own files at
those branches, vendored because the PRs import `internal/*` and the published
`effect` does not export them.

Not vendored, as outside the Arrow stack: #10641 `effect/dataframe`.

`src/` keeps upstream's directory layout (`arrow/`, `encoding/`, `internal/`) and
`tests/` mirrors `packages/effect/test/` of the branch. All of `tests/` is
verbatim, fixtures included.

## Deviations from upstream

Sources, and only these:

- Imports of `effect` core modules (`Array`, `BigDecimal`, `Bytes`, `Cause`,
  `Channel`, `Data`, `DateTime`, `Duration`, `Effect`, `Function`, `Option`,
  `Predicate`, `Pull`, `Result`, `Stream`) point at `effect/*` instead of the
  sibling `.ts` path, which does not exist in this package.
- `src/internal/dateTime.ts` is local, not upstream: `src/arrow/internal/values.ts`
  imports `internal/dateTime.ts`, but `effect`'s `./internal/*` export map blocks
  it, so the file is a shim over the public `DateTime.makeUnsafe` and
  `DateTime.setZone`.
- `src/encoding/index.ts` is local, not upstream: `tests/arrow/ArrowIpc.test.ts`
  imports `effect/encoding`, which the alias below resolves here. It re-exports
  only the vendored modules; upstream's barrel also has `Base64`, `Hex`, `Zip`
  and the rest, which come from `effect` itself.
- Shims are marked with a `SHIM:` comment, both at their definition and at each
  place that uses or aliases them, so a later copy from upstream has every
  shim point to check.
- `package.json` exports only the upstream module paths (`.`,
  `./encoding/{Compression,FlatBuffers,Parquet,Thrift}`). No
  `build`/`prepublishOnly` scripts: the package is `private` and never published,
  so it is not in `.changeset/config.json`.
- `vite.config.ts` aliases `effect/arrow`, `effect/encoding`,
  `effect/encoding/{Compression,FlatBuffers,Parquet,Thrift}` and
  `effect/internal/dateTime` at the vendored files, so the tests run unmodified,
  and inlines `effect` in the test server dependencies because `vi.spyOn` needs a
  configurable module namespace.

## Replacing with the official implementation

Once `effect` ships these modules, delete this directory, drop the
`utils/vendored/*` workspace pattern and the two catalog entries added for its
tests (`@effect/vitest`, `vitest`), and import `effect/arrow` and
`effect/encoding/{Compression,FlatBuffers,Parquet,Thrift}` directly. The public
API is upstream's.

## Updating

Re-copy the files from a newer commit of the branch, re-apply the deviations
above (`git diff` against the old copy shows them all), and run `vp test --run`
in the package.
