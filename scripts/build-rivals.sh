#!/bin/sh
# Builds the whole-frame decoders that bench/compare.mjs measures this one against, natively and as WebAssembly, into build/rivals/. Also jxl-rs and jxl-oxide,
# for bench/jxl/compare.mjs.
# Needs scripts/build-refs.sh and scripts/build.sh first. Fetches what is missing in .tools/refs, at the commits and versions below.
# Where a project publishes a WebAssembly build, or has a script for one, that is used as it is. The rest gets the wrappers in bench/ref/.
set -e
cd "$(dirname "$0")/.."
export PATH="/opt/homebrew/opt/rustup/bin:$PATH" EM_CONFIG="$PWD/.tools/emsdk/.emscripten"
T="$PWD/.tools"; R="$T/refs"; B="$PWD/build/rivals"; EMS="$T/emsdk/upstream/emscripten"; W="$T/emsdk/upstream/bin/wasm-opt"
mkdir -p "$B/native" "$B/wasm" "$R/npm"

commit() { # directory, repository, commit
  [ -d "$R/$1" ] || { git init -q "$R/$1" && git -C "$R/$1" fetch -q --depth 1 "https://github.com/$2" "$3" && git -C "$R/$1" checkout -q FETCH_HEAD; }
  case "$(git -C "$R/$1" rev-parse HEAD)" in "$3") ;; *) echo "$1 is not at $3"; exit 1;; esac
}
package() { # directory, address, SHA-256
  [ -f "$R/npm/$1.tgz" ] || curl -sfo "$R/npm/$1.tgz" "$2"
  echo "$3  $R/npm/$1.tgz" | shasum -a 256 -c - >/dev/null || { echo "$1.tgz is not the file it should be"; exit 1; }
  mkdir -p "$R/npm/$1"; tar xzf "$R/npm/$1.tgz" -C "$R/npm/$1"
}
commit PrimeJPEG alam00000/PrimeJPEG 8b285594048d7a7028d41fe4fee17a4328f4047b
commit j2k frames-sg/j2k 8babdff5f779293e955e7654c3388d6e4269b5e4
commit nd-image-codecs fideus-labs/nd-image-codecs 04c183c2eb1350c25ad18777a3b9aa6353138935
package primejpeg-wasm https://registry.npmjs.org/primejpeg-wasm/-/primejpeg-wasm-0.1.5.tgz e83c0cba80b5f258d79416b1b015c352b80c352ce36c0ebb9be3bafcba077b19
package codec-openjph https://registry.npmjs.org/@cornerstonejs/codec-openjph/-/codec-openjph-2.4.12.tgz defe6bb42178caf4b0b04f95c87a68202745afbed5784dd5e6d02cb13119fd7f

JOBS=""; bg() { "$@" & JOBS="$JOBS $!"; }; join() { for j in $JOBS; do wait "$j"; done; JOBS=""; }
rust_native() { # feature
  (cd bench/ref/rivals && cargo build -q --release --locked --features "$1" --target-dir "$B/rust-$1")
  cp "$B/rust-$1/release/librivals.dylib" "$B/native/$1.dylib"
}
rust_wasm() {
  (cd bench/ref/rivals && RUSTFLAGS="-C target-feature=+simd128" cargo build -q --release --locked --features "$1" --target-dir "$B/rust-$1-wasm" --target wasm32-unknown-unknown)
  "$W" -O3 --all-features "$B/rust-$1-wasm/wasm32-unknown-unknown/release/rivals.wasm" -o "$B/wasm/$1.wasm"
}
openhtj2k_web() { # its own build, one thread
  "$EMS/emcmake" "$T/py/bin/cmake" -S "$R/OpenHTJ2K/web" -B "$B/ohtj2k-web" -G Ninja -DCMAKE_MAKE_PROGRAM="$T/py/bin/ninja" -DCMAKE_BUILD_TYPE=Release >"$B/ohtj2k-web.log" 2>&1
  "$T/py/bin/cmake" --build "$B/ohtj2k-web" --target libopen_htj2k_simd >>"$B/ohtj2k-web.log" 2>&1
}
# scripts/build.sh has made the libraries of this decoder and of OpenJPH.
H="$R/OpenHTJ2K/source/core"; HI="-I$H/coding -I$H/common -I$H/codestream -I$H/transform -I$H/interface"
clang++ -O3 -std=c++17 -shared -Wl,-dead_strip $HI bench/ref/ohtj2k_frame.cpp build/libopenhtj2k.a -o "$B/native/openhtj2k.dylib"
# At most four at a time. Each takes minutes the first time, and seconds after that.
bg openhtj2k_web; bg rust_native ndic; bg rust_wasm ndic; bg rust_native prime
join
bg rust_wasm prime; bg rust_native j2k; bg rust_wasm j2k
join
for f in jxlrs oxide; do bg rust_native $f; bg rust_wasm $f; done
join
ls -l "$B/native" "$B/wasm" "$B/ohtj2k-web/html" | awk 'NF > 5 { print $5, $9 }'
