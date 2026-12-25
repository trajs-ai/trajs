# @trajs/vendored-arrow

Vendored copy of Effect's unreleased Arrow modules, so they can be used before
Effect ships them. The files keep the upstream directory layout; see
`../AGENTS.md` for the upstream commits and the short list of deviations.

| Import                                       | Upstream module               |
| -------------------------------------------- | ----------------------------- |
| `@trajs/vendored-arrow`                      | `effect/arrow`                |
| `@trajs/vendored-arrow/encoding/Compression` | `effect/encoding/Compression` |
| `@trajs/vendored-arrow/encoding/FlatBuffers` | `effect/encoding/FlatBuffers` |
| `@trajs/vendored-arrow/encoding/Parquet`     | `effect/encoding/Parquet`     |
| `@trajs/vendored-arrow/encoding/Thrift`      | `effect/encoding/Thrift`      |

Once Effect releases these modules, point imports at `effect/arrow` and
`effect/encoding/*` and delete this package.
