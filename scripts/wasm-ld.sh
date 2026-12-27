#!/bin/sh
# The linker for wasm builds. Blood asks for a stack of 1 MB; the last size given counts. The HTJ2K decoder uses less than 5 KB, which
# `bench/frame.mjs verify` measures, and the JPEG XL decoder 15 KB, because its codes can come with codes of their own. The stack lies
# below everything else, so running out of it is a trap, never an overwrite.
exec "$(dirname "$0")/../.tools/emsdk/upstream/bin/wasm-ld" "$@" -z stack-size=32768
