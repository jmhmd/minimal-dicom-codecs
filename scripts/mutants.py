"""Checks the tests: plants one bug at a time in a copy of the codec and expects `blood test` to fail.
  mutants.py DIR [PART PARTS]    works in DIR; PART of PARTS takes every PARTSth bug"""
import concurrent.futures as cf, os, shutil, subprocess, sys, tempfile
MUTANTS = [  # file, original text, planted bug
    # Block decoder: contexts, exponents, neighbours, blocks side by side.
    ("decode", "(near | l.west) == 0 && l.run >= 2", "(near | l.west) == 0 && l.run >= 1"),
    ("decode", "if mode == 0x300 && row == 0 {", "if mode == 0x300 {"),
    ("decode", "(q & v4(0x800)) == v4(0), v4(1)", "(q & v4(0xf000)) == v4(0), v4(1)"),
    ("decode", "(l.below32[c] | l.below32[c + 1]", "(l.below32[c + 1]"),
    ("decode", "most > (l.missing_msbs + 2).to_u32() || ", ""),
    ("decode", "    if most > 15 {\n        l.wide", "    if most > 16 {\n        l.wide"),
    ("decode", "std.bytes.store_u32_le_slice(mut north, (qw * 4) & 4095, NO_QUAD)", "std.bytes.store_u32_le_slice(mut north, (qw * 4) & 4095, 0)"),
    ("decode", "        l.wide = 0\n        magsgn", "        magsgn"),
    ("decode", "ws.lanes[j].west = 0", "ws.lanes[0].west = 0"),
    ("decode", "    l.below32[(2 * l.qw + 1) & 2047] = 0\n", ""),
    ("decode", "let down = if l.passes > 1 { 0 } else { l.down }", "let down = l.down"),
    # Block decoder, 16-bit samples: when they are enough, and the size it promises not to exceed.
    ("decode", "most.to_u64() + by > 14 + less", "most.to_u64() + by > 15 + less"),
    ("decode", "less > 1 || ", ""),
    ("decode", "(((1u32 << most) + 1) << by.to_u32()) >> less.to_u32()", "(((1u32 << most) - 1) << by.to_u32()) >> less.to_u32()"),
    ("decode", "if l.passes > 1 { fail .Wide }", ""),
    ("decode", "if narrow { stride } else { stride >> 1 }", "stride >> 1"),
    ("decode", "+ v8(half)) & keep", "+ v8(0)) & keep"),
    # Bit readers and tables.
    ("bits", "if m.at == m.end { d |= 15 }", ""),
    ("bits", "if high && (d & 0x7f) == 0x7f", "if (d & 0x7f) == 0x7f"),
    ("bits", "        short = if d == 0xff { 1 } else { 0 }\n        if held", "        short = 0\n        if held"),
    ("bits", "high = (w >> 56) > 0x8f\n", "\n"),
    ("bits", "if row == 0 { l.qw + l.qw } else { l.qw }", "l.qw >> 1"),
    ("tables", "(((v & 1) + 1) << 5)", "((v & 1) << 5)"),
    ("tables", "if mode == 5 { 2 }", "if mode == 5 { 1 }"),
    ("tables", "(entry & 63) > 8", "(entry & 63) > 9"),
    # Refinement passes.
    ("refine", "if l.stripe_causal == 0 {", "if true {"),
    ("refine", "inside(x, y, w, h) & ~cs", "0xffff & ~cs"),
    ("refine", "let grow = (bits & 1) == (out[at] >> 31 ^ 1)", "let grow = (bits & 1) == 1"),
    # Lossless wavelet.
    ("wavelet", "let from = if (w & 1) != 0 { nh - 1 } else { std.num.max(nh, 2) - 2 }", "let from = nh - 1"),
    ("wavelet", "bytes_of(i16_of(a & b) + (i16_of(a ^ b) >> v8(1)))", "bytes_of((i16_of(a) + i16_of(b)) >> v8(1))"),
    ("wavelet", "splat(2, n)", "splat(1, n)"),
    ("wavelet", "if y + 1 < h { row_at(o, y + 1) } else { above }", "row_at(o, y + 1)"),
    ("wavelet", "if k == 0 { row53(mut m, high + bank, high + 2 * bank, row_at(o, 3), w, n) }", ""),
    ("wavelet", "bottom53(mut m, row_at(o, y - 1), row_at(o, y - 2), size, n)", ""),
    # Lossy wavelet.
    ("lossy", "{ 0 } else if b == 3 { 2 } else { 1 })", "{ 0 } else { 1 })"),
    ("lossy", "let high = if i == r { b } else { 0u64 }", "let high = b"),
    ("lossy", "let last = 2 * (w - 1)", "let last = 2 * w - 1"),
    ("lossy", "let below = if r + 1 == h { r - 1 } else { r + 1 }", "let below = if r + 1 == h { r } else { r + 1 }"),
    ("lossy", "if y >= 4 && y + 1 < h {", "if y >= 4 {"),
    ("lossy", "0.0000152587890625", "0.0000152"),
    ("lossy", "even1: std.simd.f32x4.splat(e.lane(1))", "even1: std.simd.f32x4.splat(e.lane(0))"),
    # Headers and packets.
    ("frame", "at = rd.at + (if rd.last == 0xff { 1 } else { 0 })", "at = rd.at"),
    ("frame", "passes -= 3 * skipped", ""),
    ("frame", "else if f.hd.order == 2 {", "else if f.hd.order != 1 {"),
    ("frame", "while p.at >= p.end { next_part", "if p.at > p.end { next_part"),
    ("frame", "    if at > end { fail .Damaged }\n    p.at = at\n", "    p.at = at\n"),
    ("frame", "        if r.at >= r.end { fail .Damaged }\n", ""),
    ("frame", "if r.at >= d.len() { fail .Short }", "if r.at >= d.len() { fail .Damaged }"),
    ("frame", "if p.at > d.len() { fail .Short }", ""),
    ("frame", "    if be16(d, at) != 0xff90 { fail .Damaged }\n    if at + 12 > d.len() { fail .Short }\n", "    if at + 12 > d.len() { fail .Short }\n    if be16(d, at) != 0xff90 { fail .Damaged }\n"),
    ("frame", "try { read_packets(mut f, d, mut m)? } catch { FrameError.Short => { f.state = 1; fail .Short }, _ => ? }", "read_packets(mut f, d, mut m)?"),
    ("frame", "if ((tree[node] >> shift) & 0xff) == 0xff {", "if true {"),
    ("frame", "value = (tree[node] >> shift) & 0xff\n", "\n"),
    ("frame", "hd.spill = if hd.xcb == 2 { 4 } else { 0 }", "hd.spill = 0"),
    # Smaller sizes: which packets they need, how lossy ones are scaled, and where they end.
    ("frame", "std.num.min(reduce, f.hd.levels)", "reduce"),
    ("frame", "if r > f.top && outer + 1 == comps { return }", "if r > f.top { return }"),
    ("frame", "if r > f.top && outer + 1 == comps { return }", ""),
    ("frame", "(if by_component { comps } else { f.top + 1 })", "(if by_component { comps } else { count })"),
    ("frame", "step_size(f.hd, f.top, c, r, b)", "step_size(f.hd, levels, c, r, b)"),
    ("frame", "    for r in 0u64..f.top + 1 {\n        if !is_dry(f, r) { continue }", "    for r in 0u64..f.hd.levels + 1 {\n        if !is_dry(f, r) { continue }"),
    ("frame", "(if r == f.top && f.hd.colour == 1 {", "(if r == f.hd.levels && f.hd.colour == 1 {"),
    ("frame", "if i + 1 == each && (!by_component || c + 1 == comps) {", "if i + 1 == each {"),
    ("frame", "if i + 1 == each && (!by_component || c + 1 == comps) {", "if c + 1 == comps {"),
    ("frame", "if b.len() < 2 || hd.order > 2 { return }", "if b.len() < 2 { return }"),
    ("frame", "((b[1] >> 4) & 3).to_u64() + wide", "2 + wide"),
    ("frame", "if each * (hd.levels + 1) * size != b.len() - 2 { return }", ""),
    ("frame", "if i % each == 0 { hd.ends[i / each - 1]", "if true { hd.ends[i / each]"),
    # Rows of blocks: which are loaded when, and which are cleared.
    ("frame", "if v.loaded >= bh { continue }", ""),
    ("frame", "if v.loaded > 0 && m[e + 2 - v.across * ENTRY] == 0 { continue }", "if v.loaded > 0 { continue }"),
    ("frame", "if v.loaded > 0 && m[e + 2 - v.across * ENTRY] == 0 { continue }", "continue"),
    ("frame", "f.levels[r].done == f.levels[r].loaded && f.levels[r].loaded < f.levels[r].rows", "f.levels[r].loaded < f.levels[r].rows"),
    # Rows of samples: the ring that they wait in and the order of steps.
    ("frame", "let behind: u64 = if f.hd.reversible == 1 { 1 } else { 3 }", "let behind: u64 = 1"),
    ("frame", "turn: if r == 0 { 1 } else if f.hd.reversible == 1 { 4 } else { 6 },", "turn: if r == 0 { 1 } else { 4 },"),
    ("frame", "let pitch = (w + 21) & ~15u64", "let pitch = (w + 15) & ~15u64"),
    # From 16 bits to 32: when, and what moves.
    ("frame", "if y == 0 && f.narrow != 0 && f.hd.colour == 0 {", "if y == 0 && f.narrow != 0 {"),
    ("frame", "if f.narrow != 0 && f.levels[0].peak > 32767 { widen_all(mut f, mut m) }", ""),
    ("frame", "if t[1] > 16000 || t[2]", "if t[2]"),
    ("frame", "t[2] + t[3] > 16000 || ", ""),
    ("frame", "f.levels[r - 1].peak + t[1] + t[2] + t[3] + 8", "f.levels[r - 1].peak + t[1]"),
    ("frame", "{ 10000 } else { 32767 }", "{ 32767 } else { 32767 }"),
    ("frame", "f.levels[r - 1].peak = std.num.max(f.levels[r - 1].peak, peak_of(m, row_at(ring_of(f, c, r - 1), k), f.levels[r - 1].w))", "f.levels[r - 1].peak = 0"),
    ("frame", "        widen_all(mut f, mut m)\n        load_blocks(mut f, d, mut m)?\n", "        widen_all(mut f, mut m)\n"),
    ("frame", "(f.rings, rings + bands)", "(f.rings, rings)"),
    ("frame", "let x = (count + 7) & ~7u64", "let x = count >> 1 & ~7u64"),
    ("frame", "f.levels[r].top[b] = std.num.max(f.levels[r].top[b], status >> 8)", "f.levels[r].top[b] = status >> 8"),
    # Pixels and calls.
    ("frame", "hi: half - 1 - f.middle", "hi: half - 1"),
    ("frame", "let g = minus(l, quarter(plus(u, v, n), n), n)", "let g = minus(l, quarter(plus(plus(u, v, n), v, n), n), n)"),
    ("frame", "std.simd.f32x4.splat(1.772)", "std.simd.f32x4.splat(1.402)"),
    ("frame", "16, 16, 16, 16, 8, 9, 16, 16]), mut out, 16)", "16, 16, 16, 16, 6, 7, 16, 16]), mut out, 16)"),
    ("frame", "let edge = (std.num.max(w, 8) - 8) & ~7u64", "let edge = w & ~7u64"),
    ("frame", "if at + (w + 7) * size + 8 <= rows * row {", "if i + 1 < rows {"),
    ("frame", "    let state = f.state\n    f.state = 0\n", "    let state = f.state\n"),
]
FIRST = {"wavelet": "wavelet matches", "lossy": "small frames", "frame": "small frames"} | dict.fromkeys(["decode", "bits", "tables", "refine"], "blocks from real")
def run(m):
    name, old, new = m
    with tempfile.TemporaryDirectory(dir=sys.argv[1]) as d:
        shutil.copytree("src", f"{d}/src"); shutil.copytree("testdata", f"{d}/testdata"); shutil.copy("package.blood", d)
        p = f"{d}/src/{name}.blood"; s = open(p).read()
        if s.count(old) != 1: return "STALE", m
        open(p, "w").write(s.replace(old, new))
        # The likeliest test alone takes half as long as all of them. Those run if it does not notice.
        for only in (["-k", FIRST[name]], []):
            r = subprocess.run(["blood", "test", "--release", "-x", *only], cwd=d, capture_output=True, text=True, timeout=120)
            if "refused=0" not in r.stdout + r.stderr: return "DID NOT BUILD", m
            if r.returncode: return "caught", m
        return "MISSED", m
part, parts = (int(a) for a in sys.argv[2:4]) if len(sys.argv) > 2 else (0, 1)
with cf.ThreadPoolExecutor(int(os.environ.get("THREADS", 6))) as pool: results = list(pool.map(run, MUTANTS[part::parts]))
for verdict, (name, old, new) in results:
    if verdict != "caught": print(f"{verdict:14} {name}: {old.strip()[:90]!r} -> {new.strip()[:60]!r}")
bad = sum(v != "caught" for v, _ in results)
print(f"FAILED: {bad} of {len(results)} planted bugs not caught" if bad else f"ok: all {len(results)} planted bugs caught")
sys.exit(bad > 0)
