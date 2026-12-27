"""Picks a few blocks from every corpus file into htj2k/testdata/blocks.cb, for `blood test`.
Prefers variety: one block per (pass count, size, small or large exponents) and file."""
import glob, struct, sys
# The only corpus blocks that notice when the MEL reader ignores the byte it shares with the VLC data, when a reader's place wraps around at
# the end of the buffer for sample data, and when a limit for 16 bits is one too high.
ALWAYS = {("corpus/raw/x_flatref.cb", 116), ("corpus/heldout/full16.cb", 1), ("corpus/heldout/small_powers.cb", 1), ("corpus/heldout/small_powers.cb", 3)}
# Held-out images that were made for tests of whole frames.
FRAMES = ("colour", "small_", "lossy0", "lossy8", "lossyc", "lossyr", "lossyt", "full16")
out, seen = bytearray(), set()
for path in sorted(glob.glob("corpus/raw/*.cb") + glob.glob("corpus/heldout/*.cb")):
    data, at, taken, index = open(path, "rb").read(), 0, 0, -1
    while at < len(data) and (taken < 6 or any(p == path for p, _ in ALWAYS)):
        w, h, mm, np, l1, l2, causal, ok = struct.unpack_from("<8I", data, at)
        size = 32 + ((l1 + l2 + 3) & ~3) + 4 * w * h
        index += 1
        if (path, index) in ALWAYS: out += data[at:at + size]; at += size; continue
        if taken >= 6 or path.split("/")[-1].startswith(FRAMES): at += size; continue
        key = (path, np, w % 4, h % 4, mm > 13)
        if key not in seen and w * h <= 1200 or taken == 0 and at + size == len(data) or key not in seen and taken == 0:
            seen.add(key); out += data[at:at + size]; taken += 1
        at += size
open("htj2k/testdata/blocks.cb", "wb").write(out); print(len(out), "bytes")
