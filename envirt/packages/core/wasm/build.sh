#!/usr/bin/env bash
set -euo pipefail

out=$(cd "$(dirname "$0")" && pwd)
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
cd "$work"

fetch() {
  curl -fsSL --retry 2 "$1" -o archive.tar.gz
  echo "$2  archive.tar.gz" | shasum -a 256 -c -
  tar -xzf archive.tar.gz
}

fetch https://github.com/uutils/coreutils/releases/download/0.13.0/coreutils-0.13.0-wasm32-wasip1.tar.gz \
  675877faf730decf3c09b4c99c6e2a29c9bc3829806c9c0ce4ac5015bc4f8026
fetch https://codeload.github.com/uutils/sed/tar.gz/refs/tags/0.3.0 \
  d879d292ff93f4f769f299fb183be69d3ea6bcedeb2a698d944595ebc3a8dd6c
fetch https://codeload.github.com/uutils/diffutils/tar.gz/refs/tags/v0.6.0 \
  74f9c60ae86a63433bc82190e473b943057153d63f6ad39e646cc84350a3d9fa
fetch https://codeload.github.com/uutils/grep/tar.gz/refs/tags/0.2.0 \
  aabb48c5f14aa46befa4b0b2848889d3ca2ff819d5855acfab590f7f47d223b9
fetch https://codeload.github.com/BurntSushi/ripgrep/tar.gz/refs/tags/16.0.0 \
  17e7a1a0db80ed9618a0963c7ae4aecb8fce25c70cf7ebed514daf2b38a0d153

# Preview 1 preopens / and the runner supplies PWD.
perl -pi -e 'if (/^(fn main|pub fn uumain)\(.*\{\s*$/) {
  $_ .= qq{    std::env::set_current_dir(std::env::var_os("PWD").unwrap()).unwrap();\n}
}' sed-0.3.0/src/bin/sed.rs diffutils-0.6.0/src/main.rs grep-0.2.0/src/lib.rs ripgrep-16.0.0/crates/core/main.rs

# Envirt pipes stdout even when a WASI host reports a terminal.
perl -pi -e 's/std::io::stdout\(\).is_terminal\(\)/false/g' \
  grep-0.2.0/src/lib.rs ripgrep-16.0.0/crates/core/flags/hiargs.rs

export CC_wasm32_wasip1="${WASI_SDK_PATH:?Set WASI_SDK_PATH to the WASI SDK directory}/bin/clang"
export AR_wasm32_wasip1="$WASI_SDK_PATH/bin/llvm-ar"
export CARGO_PROFILE_RELEASE_STRIP=true
export RUSTFLAGS="--remap-path-prefix=$HOME=/home --remap-path-prefix=$(pwd -P)=/src"
export CFLAGS_wasm32_wasip1="-ffile-prefix-map=$HOME=/home -ffile-prefix-map=$(pwd -P)=/src"

build() (
  cd "$1"
  shift
  cargo build --locked --target wasm32-wasip1 --release "$@"
)

build sed-0.3.0
build diffutils-0.6.0
build grep-0.2.0
CFLAGS_wasm32_wasip1="$CFLAGS_wasm32_wasip1 -USUPPORT_JIT" build ripgrep-16.0.0 --features pcre2

cp coreutils-0.13.0-wasm32-wasip1/coreutils.wasm */target/wasm32-wasip1/release/*.wasm "$out/"
chmod 644 "$out"/*.wasm
cp coreutils-0.13.0-wasm32-wasip1/LICENSE "$out/LICENSE-coreutils"
cp sed-0.3.0/LICENSE "$out/LICENSE-sed"
cp diffutils-0.6.0/LICENSE-MIT "$out/LICENSE-diffutils"
cp grep-0.2.0/LICENSE "$out/LICENSE-grep"
cp ripgrep-16.0.0/LICENSE-MIT "$out/LICENSE-ripgrep"
