# WASI Preview 1 commands

[build.sh](./build.sh) pins and checks the SHA-256 of each upstream archive.
It runs separately from package installation and the TypeScript build.

| Module           | Source                                                                                                                                                         |
| ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `coreutils.wasm` | Unmodified [uutils coreutils 0.13.0 wasm32-wasip1 release](https://github.com/uutils/coreutils/releases/download/0.13.0/coreutils-0.13.0-wasm32-wasip1.tar.gz) |
| `sed.wasm`       | [uutils sed 0.3.0](https://github.com/uutils/sed/tree/0.3.0)                                                                                                   |
| `diffutils.wasm` | [uutils diffutils v0.6.0](https://github.com/uutils/diffutils/tree/v0.6.0)                                                                                     |
| `grep.wasm`      | [uutils grep 0.2.0](https://github.com/uutils/grep/tree/0.2.0) with Oniguruma                                                                                  |
| `rg.wasm`        | [ripgrep 16.0.0](https://github.com/BurntSushi/ripgrep/tree/16.0.0) with PCRE2 enabled and JIT disabled                                                        |

The four source builds use the upstream Cargo lockfiles. Each changes to the
runner's `PWD` on startup. The two search tools treat stdout as a pipe on both
Node and Bun so that automatic terminal formatting stays off.

To refresh the binaries from this directory, use Rust 1.99.0 with the
`wasm32-wasip1` target and [WASI SDK 35](https://github.com/WebAssembly/wasi-sdk/releases/tag/wasi-sdk-35).

```sh
WASI_SDK_PATH=/path/to/wasi-sdk bash build.sh
```

Keep the accompanying licenses with the binaries. The Oniguruma notice comes
from `onig_sys` 69.9.3's `oniguruma/COPYING`. The [PCRE2 notice](https://github.com/PCRE2Project/pcre2/blob/pcre2-10.46/LICENCE.md)
covers the library bundled in `pcre2-sys` 0.2.10.
