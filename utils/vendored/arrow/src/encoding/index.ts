// SHIM: local barrel of the vendored encoding modules, for `effect/encoding`.
// Upstream's barrel also exports Base64, Hex, Zip and the rest, which come from
// `effect` itself.
export * as Compression from "./Compression.ts"
export * as FlatBuffers from "./FlatBuffers.ts"
export * as Parquet from "./Parquet.ts"
export * as Thrift from "./Thrift.ts"
