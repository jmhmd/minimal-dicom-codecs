"""Drops two parts of Blood's runtime from wasm text that this decoder has no use for.
Trap handlers become a plain `unreachable`. Every safety check stays; what goes is the record of which check failed, kept in
memory that no host of this module reads. And the functions that clean up what an exported function allocated do nothing,
because there is no allocator in the module. Fails if any of this is not as expected, so a new Blood cannot go unnoticed."""
import re, sys
text = open(sys.argv[1]).read(); out = []; at = 0; traps = 0; tidy = 0
if re.search(r"blood_\w*alloc|memory\.grow", text): sys.exit("plain-traps: the module can allocate")
for m in re.finditer(r'^ \(func \$(__blood_trap_\w+|__blood_arena_\w+)', text, re.M):
    end = text.index("\n )\n", m.start()) + 4; head = text[m.start():end].split("\n")[0]
    keep = " ".join(re.findall(r"\(param [^)]*\)|\(result [^)]*\)", head)); trap = "trap" in m[1]
    if not trap and "(result" in keep: sys.exit(f"plain-traps: {m[1]} returns something")
    out += [text[at:m.start()], f" (func ${m[1]} {keep}\n  {'(unreachable)' if trap else '(nop)'}\n )\n"]; at = end; traps += trap; tidy += not trap
if traps < 2 or tidy != 2: sys.exit(f"plain-traps: found {traps} trap handlers and {tidy} arena functions")
open(sys.argv[1], "w").write("".join(out) + text[at:])
