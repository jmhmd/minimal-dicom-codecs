#!/bin/sh
# The linker for wasm builds. Blood asks for a stack of 1 MB; the last size given counts. The decoder uses less than 5 KB, which
# `bench/frame.mjs verify` measures. The stack lies below everything else, so running out of it is a trap, never an overwrite.
exec "$(dirname "$0")/../.tools/emsdk/upstream/bin/wasm-ld" "$@" -z stack-size=32768
