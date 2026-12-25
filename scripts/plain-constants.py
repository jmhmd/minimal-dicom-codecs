"""Writes the vector constants of a module in text form (wasm-dis) in the way that is best to load, in place.

A vector constant takes 18 bytes. If all its lanes are the same, a number and a splat do the same in 4 to 8. V8 on arm64 loads a constant
with one instruction if it is simple, like 0 or 1 in every lane, but with three if it is not, like most floats, and it does so again each
time the constant is used. A splat is one instruction there, since the number stays in a register. So everything becomes a splat, except
for simple constants in loops. This has to come after wasm-opt, which turns splats back into constants.
"""
import re
import sys

CONSTANT = re.compile(r"\(v128\.const i32x4 (0x[0-9a-f]{8})(?: \1){3}\)")


def simple(v):
    """Whether arm64 has one instruction for four lanes with `v`: a byte in one place, with zeros or ones around it, or 0 and 255 only."""
    b = [v >> i & 255 for i in (0, 8, 16, 24)]
    if all(x in (0, 255) for x in b):
        return True
    if v >> 16 == v & 0xFFFF:
        return b[0] == b[1] or b[0] in (0, 255) or b[1] in (0, 255)
    if sum(x != 0 for x in b) == 1 or sum(x != 255 for x in b) == 1:
        return True
    return v & 0xFF00FFFF in (0xFFFF, 0xFF000000) or v & 0xFFFF00FF in (0xFF, 0xFFFF0000)


def splat(v):
    signed = lambda x, bits: x - (1 << bits) if x >> (bits - 1) else x
    if v >> 16 != v & 0xFFFF:
        return f"(i32x4.splat (i32.const {signed(v, 32)}))"
    if v >> 8 & 255 != v & 255:
        return f"(i16x8.splat (i32.const {signed(v & 0xFFFF, 16)}))"
    return f"(i8x16.splat (i32.const {signed(v & 255, 8)}))"


loops, changed, lines = [], 0, []
for line in open(sys.argv[1]).read().split("\n"):
    indent = len(line) - len(line.lstrip())
    while loops and indent <= loops[-1]:
        loops.pop()
    if line.lstrip().startswith("(loop"):
        loops.append(indent)
    for m in reversed(list(CONSTANT.finditer(line))):
        v = int(m[1], 16)
        if not loops or not simple(v):
            line = line[: m.start()] + splat(v) + line[m.end() :]
            changed += 1
    lines.append(line)
open(sys.argv[1], "w").write("\n".join(lines))
print(f"plain-constants: changed {changed}")
