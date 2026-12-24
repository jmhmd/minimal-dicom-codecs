#!/bin/sh
# Checks every codestream on hand with the module that ships: medical frames, the held-out images and
# two other projects' test files, malformed ones included.
#   verify-frames.sh [safari]    in node, or in Safari's engine
cd "$(dirname "$0")/.."
FILES=$(find .tools/refs/openjphjs build/heldout .tools/refs/OpenHTJ2K .tools/refs/htj2k-rs \( -name "*.j2c" -o -name "*.j2k" -o -name "*.jhc" \) | sort)
if [ "$1" = safari ]; then
  [ -x /System/Library/Frameworks/JavaScriptCore.framework/Versions/Current/Helpers/jsc ] || { echo "SKIPPED: only on macOS"; exit; }
  exec scripts/bench-safari.sh frame verify $FILES
fi
exec node bench/frame.mjs verify $FILES
