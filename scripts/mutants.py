"""Checks the tests: plants one bug at a time in a copy of the codec and expects `blood test` to fail.
  mutants.py DIR [PARTS PART...]    works in DIR; with PARTS, on every PARTSth bug from each PART on
  mutants.py DIR jxl                the bugs for jxl/ instead of those for htj2k/
A fourth word "wasm" means that the code only runs in WebAssembly, so the copy is built to work that way. Any other is the test to try first."""
import concurrent.futures as cf, os, shutil, subprocess, sys, tempfile
WASM = ("priv const NATIVE: bool = std.os.target() != .Wasm", "priv const NATIVE: bool = false")
MUTANTS = [  # file, or file.function, original text, planted bug
    # Block decoder: contexts, exponents, neighbours, blocks side by side.
    ("decode", "if !empty || h.run < 2 {", "if !empty || h.run < 1 {"),
    ("decode", "if !empty || h.run < 2 {", "if !empty || h.run < 1 {", "wasm"),
    ("decode", "if none != 0 && a + b == 0xc00 {", "if a + b == 0xc00 {"),
    ("decode", "special = special || (v & 12) == 0\n", "\n"),
    ("decode", "(cur_q << v4(24))", "(cur_q << v4(16))"),
    ("decode", "let pairs = std.simd.u8x16.max(std.simd.u8x16.load(c.below16, col + 15), std.simd.u8x16.load(c.below16, col + 17))", "let pairs = std.simd.u8x16.load(c.below16, col + 17)"),
    ("decode", "    std.simd.u8x16.store(v16(0), mut c.below16, 16 + (((qw + 3) & ~3u64) * 4))\n", ""),
    ("decode", "0xa000, 0xa00, 2,", "0xa000, 0xa00, 1,"),
    ("decode", "let most = c.missing_msbs + 2\n", "let most: u64 = 31\n"),
    ("decode", "        if most > 15 {\n", "        if most > 16 {\n"),
    ("decode", "std.bytes.store_u32_le_slice(mut north, (qw * 4) & 2047, NO_QUAD)", "std.bytes.store_u32_le_slice(mut north, (qw * 4) & 2047, 0)"),
    ("decode", "mut out[at..at + 2 * pitch]) }\n            c.wide = 0\n", "mut out[at..at + 2 * pitch]) }\n"),
    ("decode", "ws.hot[j].west = 0", "ws.hot[0].west = 0", "wasm"),
    ("decode", "skip(mut h, at, north1 == none)", "skip(mut h, at, true)"),
    ("decode", "if from == 0 { ws.hot[j].west = 0 }", "ws.hot[j].west = 0", "wasm"),
    ("decode", "while at + 16 <= all {", "while at + 8 <= all {"),
    ("decode.magsgn_row32", "    c.below16[(16 + 2 * qw) & 2047] = 0\n", ""),
    ("decode", "(29 - c.missing_msbs, if c.passes > 1 { 0 } else { c.down })", "(29 - c.missing_msbs, c.down)"),
    # Block decoder, 16-bit samples: when they are enough, and the size it promises not to exceed.
    ("decode", "14 + less - by", "15 + less - by"),
    ("decode", "less > 1 || ", ""),
    ("decode", "(((1u32 << ws.cold[j].top) + 1)", "(((1u32 << ws.cold[j].top) - 1)"),
    ("decode", "if c.passes > 1 { fail .Wide }", ""),
    ("decode", "(qw & 1023) << (1 - (c.narrow & 1))", "(qw & 1023)"),
    ("decode", "+ v8(half)) & keep", "+ v8(0)) & keep"),
    ("decode", "most <= 8)", "most <= 9)"),
    ("decode", "most <= 8)", "most <= 9)", "wasm"),
    ("decode.magsgn_narrow_loop", "(second & 7) * ONES", "(pos & 7) * ONES"),
    # Bit readers and tables.
    ("bits", "if at == end { d |= 15 }", ""),
    ("bits.unstuff_backward", "if high > 0x8f && (x & 0x7f) == 0x7f { 7 }", "if (x & 0x7f) == 0x7f { 7 }"),
    ("bits", " & (std.simd.u8x16.alignr(before, v, 15) > v16(0x8f))", ""),
    ("bits", "        if top < end && top < src.len() { high = src[top] }\n", ""),
    ("bits.unstuff_forward", "if before == 0xff { 7 } else { 8 }", "8"),
    ("bits", "v16(if at == 0 { 0u8 } else { src[at - 1] })", "v16(0)"),
    ("bits", "        high = std.simd.u8x16.lane(before, 15)\n", ""),
    ("bits", "(short >> (16 - n).to_u32()).popcount()", "short.popcount()"),
    ("bits", "let most: u64 = FLAT - 24", "let most: u64 = FLAT"),
    ("bits.unstuff_forward", "if flags == 0 || std.simd.boolx16.bitmask(short & (before > v16(0x7f))) != 0 { break }", "if flags == 0 { break }"),
    ("bits.unstuff_backward", "if flags == 0 || std.simd.boolx16.bitmask(short & (before > v16(0x7f))) != 0 { break }", "if flags == 0 { break }"),
    ("decode", "((qw * most.to_u64() + 1) >> 1) + 48", "((qw * most.to_u64() + 1) >> 2)"),
    ("decode", "{ mel_ahead(mut h, mut c, coded, qw) }", "{ mel_ahead(mut h, mut c, coded, qw >> 1) }"),
    ("decode", "mel_ahead(mut h, mut c, coded, h.qw)", "mel_ahead(mut h, mut c, coded, h.qw >> 1)"),
    ("tables", "(((v & 1) + 1) << 5)", "((v & 1) << 5)"),
    ("tables", "if kind == RAISED { 2 }", "if kind == RAISED { 1 }"),
    ("tables", "(u & 63) > 8", "(u & 63) > 9"),
    ("tables", "if at >= 1024 && (rho & (rho - 1)) != 0 { 1 }", "if (rho & (rho - 1)) != 0 { 1 }"),
    # Refinement passes.
    ("refine", "if c.stripe_causal == 0 {", "if true {"),
    ("refine", "inside(x, y, w, h) & ~cs", "0xffff & ~cs"),
    ("refine", "let grow = (bits & 1) == (out[at] >> 31 ^ 1)", "let grow = (bits & 1) == 1"),
    # Lossless wavelet.
    ("wavelet", "let from = if (w & 1) != 0 { nh - 1 } else { std.num.max(nh, 2) - 2 }", "let from = nh - 1"),
    ("wavelet", "i16_of(e0 & e1) + (i16_of(e0 ^ e1) >> v8(1))", "((i16_of(e0) + i16_of(e1)) >> v8(1))"),
    ("wavelet", "minus(splat(1, n), h0, n)", "minus(splat(0, n), h0, n)"),
    ("wavelet", "if y + 1 < h { row_in(o, y + 1) } else { above }", "row_in(o, y + 1)"),
    ("wavelet", "for i in 0u64..(if k == 0 { 2 } else { 1 }) {", "for i in 0u64..1 {"),
    ("wavelet", "if (full & 6) == 0 { zero_words", "if (full & 4) == 0 { zero_words"),
    ("wavelet", "if (full & 6) == 0 { zero_words", "if (full & 2) == 0 { zero_words"),
    ("wavelet", "bottom53(mut m, row_in(o, y - 1), row_in(o, y - 2), size, n)", ""),
    # Lossy wavelet.
    ("lossy", "{ 0 } else if b == 3 { 2 } else { 1 })", "{ 0 } else { 1 })"),
    ("lossy", "for i in r + 1..top + 1 {", "for i in r + 2..top + 1 {"),
    ("lossy.step_size", "    if r > 0 {\n", "    if true {\n"),
    ("lossy", "let (w, h) = size_of(hd, c, r)", "let (w, h) = size_of(hd, 0, r)"),
    ("lossy", "let (w, h) = size_of(hd, c, i)", "let (w, h) = size_of(hd, 0, i)"),
    ("lossy", "size = if (b & 2) != 0 { size / K97 }", "size = if (b & 1) != 0 { size / K97 }"),
    ("frame", "{ (0u64, 0u64) } else { (1u64, 3u64) }", "{ (0u64, 0u64) } else { (1u64, 2u64) }"),
    ("lossy", "    let last = 2 * (w - 1)\n    for to in w..w + 4 {\n        // In a row", "    let last = 2 * w - 1\n    for to in w..w + 4 {\n        // In a row"),
    ("lossy", "rows[if r + 1 == h { i + 2 } else { i }]", "rows[i]"),
    ("lossy", "rows[if r == 0 { i } else { i + 2 }]", "rows[i + 2]"),
    ("lossy", "if y >= 4 && y + 1 < h {", "if y >= 4 {"),
    ("lossy", "std.simd.i32x4.to_f32(std.simd.i32x4.load(t, 16)) * by", "std.simd.i32x4.to_f32(std.simd.i32x4.load(t, 0)) * by"),
    ("lossy", "    let rounds = if w == 1 { 1 } else { ((w & 0xfffff) + 18) >> 4 }\n    let to = out - 3\n    assert low <= m.len() && 4 * rounds <= m.len() - low && 8 * rounds <= m.len() - low && high", "    let rounds = if w == 1 { 1 } else { ((w & 0xfffff) + 15) >> 4 }\n    let to = out - 3\n    assert low <= m.len() && 4 * rounds <= m.len() - low && 8 * rounds <= m.len() - low && high"),
    ("lossy", "reals[i], w + SHIFT)", "reals[i], w)"),
    ("lossy", "rows, w + SHIFT, reals", "rows, w, reals"),
    ("lossy", "even1: std.simd.f32x4.splat(e.lane(1))", "even1: std.simd.f32x4.splat(e.lane(0))"),
    # Headers and packets.
    ("frame", "at = base + rd.at + (if rd.last == 0xff { 1 } else { 0 })", "at = base + rd.at"),
    ("frame", "passes -= 3 * skipped", ""),
    ("frame", "else if f.hd.order == 2 {", "else if f.hd.order != 1 {"),
    ("frame", "while p.at >= p.end || f.in_part_hdr != 0 { next_part", "if p.at > p.end { next_part"),
    ("frame", "    if at > end { fail .Damaged }\n    p.at = at\n", "    p.at = at\n"),
    ("frame", "{ (end, .Damaged) }", "{ (end, .Short) }"),
    ("frame", "{ (total, .Short) }", "{ (total, .Damaged) }"),
    ("frame.packet", "    f.req_off = at\n", ""),
    ("frame", "if p.at > f.total { fail .Short }", ""),
    ("frame", "        if be16(d, at - base) != 0xff90 { fail .Damaged }\n        if at + 12 > total { fail .Short }\n", "        if at + 12 > total { fail .Short }\n        if be16(d, at - base) != 0xff90 { fail .Damaged }\n"),
    ("frame", "                f.state = 1\n                fail .Short\n            }\n            FrameError.NeedData => {", "                fail .Short\n            }\n            FrameError.NeedData => {"),
    ("frame", "if ((tree[node] >> shift) & 0xff) == 0xff {", "if true {"),
    ("frame", "value = (tree[node] >> shift) & 0xff\n", "\n"),
    ("frame.tag", "if value == 0xff {", "if false {"),
    ("frame.tag", "- (y >> 1))", "- (y >> 2))"),
    ("frame.tag", "+ (x >> 1)]", "+ (x >> 2)]"),
    ("frame.tree_size", "1u64..tree_depth(w, h) + 1", "2u64..tree_depth(w, h) + 1"),
    ("frame.bit", "    r.left -= 1\n", ""),
    ("decode.begin", "coded[c.from..coded.len()]", "coded[0..coded.len()]"),
    ("frame", "hd.spill = if hd.xcb == 2 { 4 } else { 0 }", "hd.spill = 0"),
    ("frame", "if (p & 15) < halves + 2 { hd.spill = 7 }", "if (p & 15) < halves + 2 { hd.spill = 4 }"),
    ("frame", "{ hd.spill |= 4 }", "{ }"),
    ("frame", "if (p & 15) < halves || (p >> 4) < halves { fail .Damaged }", ""),
    ("frame", " || hd.colour > 1 || hd.reversible > 1 { fail .Unsupported }", " { fail .Unsupported }"),
    # Smaller sizes: which packets they need, how lossy ones are scaled, and where they end.
    ("frame", "std.num.min(reduce, f.hd.levels)", "reduce"),
    ("frame", "if r > f.top && outer + 1 == comps { break }", "if r > f.top { break }"),
    ("frame", "if r > f.top && outer + 1 == comps { break }", ""),
    ("frame", "(if by_component { comps } else { f.top + 1 })", "(if by_component { comps } else { count })"),
    ("frame", "step_size(f.hd, f.top, from + j, r, b)", "step_size(f.hd, levels, from + j, r, b)"),
    ("frame", "rows: if r > f.top { 0 } else { lh }", "rows: lh"),
    ("frame", "if l == f.top && f.hd.colour == 1 { 10000 }", "if l == f.hd.levels && f.hd.colour == 1 { 10000 }"),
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
    ("frame", "f.levels[l].done == f.levels[l].loaded && f.levels[l].loaded < f.levels[l].rows", "f.levels[l].loaded < f.levels[l].rows"),
    # Rows of samples: the ring that they wait in and the order of steps.
    ("frame", "(if f.hd.reversible == 1 { 1u64 } else { 3 })", "1u64"),
    ("frame", "let turn: u64 = if exact { 4 } else { 6 }", "let turn: u64 = 4"),
    ("frame", "pitch: (w + 21) & ~15u64", "pitch: (w + 15) & ~15u64"),
    # From 16 bits to 32: when, and what moves.
    ("frame", "if y == 0 && f.narrow != 0 && f.hd.colour == 0 && f.mixed == 0 {", "if y == 0 && f.narrow != 0 && f.mixed == 0 {"),
    ("frame", "if f.narrow != 0 && f.levels[l].peak > 32767 { widen_all(mut f, mut m)? }", ""),
    ("frame", "if t[1] > 16000 || t[2]", "if t[2]"),
    ("frame", "t[2] + t[3] > 16000 || ", ""),
    ("frame", "let bands = t[1] + t[2] + t[3] + 8", "let bands = t[1]"),
    ("frame", "{ 10000 } else { 32767 }", "{ 32767 } else { 32767 }"),
    ("frame", "all = measure(f, m, l - 1, k) + bands", "all = bands"),
    ("frame", "all = measure(f, m, l - 1, k) + bands", "f.levels[l - 1].peak = measure(f, m, l - 1, k); all = f.levels[l - 1].peak + bands"),
    ("frame", "row_at(v.ring, k) + j * ring_size(v.ring), v.w)", "row_at(v.ring, k + 3) + j * ring_size(v.ring), v.w)"),
    ("frame.refill", "        widen_all(mut f, mut m)?\n        load_blocks(mut f, d, mut m)?\n", "        widen_all(mut f, mut m)?\n"),
    ("frame", "(f.rings, f.rings_all + f.bands_all)", "(f.rings, f.rings_all)"),
    ("frame", "let x = (2 * count + 7) & ~7u64", "let x = count & ~7u64"),
    ("frame", "    f.bands_all = 2 * f.bands_all\n", ""),
    ("frame", "f.levels[l].top[b] = std.num.max(f.levels[l].top[b], peak)", "f.levels[l].top[b] = peak"),
    # Subsampled colour: its header, its precincts, its own levels, and rows as wide as the image.
    ("frame", "if ((colour - 0x0101) & ~0x0101) != 0 { fail .Unsupported }", ""),
    ("frame", "(if c == 0 { 0x0101 } else { colour })", "colour"),
    ("frame", "(hd.comps < 3 || halved)", "hd.comps < 3"),
    ("frame", "if halved && hd.levels > 15 {", "if halved && hd.levels > 16 {"),
    ("frame", "shrink(hd.w, n + hd.half_w), shrink(hd.h, n + hd.half_h)", "shrink(hd.w, n + hd.half_w), shrink(hd.h, n)"),
    ("frame", "step_size(f.hd, f.top, from + j, r, b)", "step_size(f.hd, f.top, j, r, b)"),
    ("frame", "planes_of(f.hd, v.from + j, r, b)", "planes_of(f.hd, j, r, b)"),
    ("frame", "band_of(v, c - v.from, b)", "band_of(v, c, b)"),
    ("frame", "    if at >= total { fail .Short }\n", ""),
    ("frame", "    if at >= total { fail .Short }\n", "    if at > total { fail .Short }\n"),
    ("frame", "there = ((x & f.hd.half_w) | (y & f.hd.half_h)) == 0", "there = (y & f.hd.half_h) == 0"),
    ("frame", "there = ((x & f.hd.half_w) | (y & f.hd.half_h)) == 0", "there = (x & f.hd.half_w) == 0"),
    ("frame", "                    x = x >> f.hd.half_w\n", ""),
    ("frame", "                    y = y >> f.hd.half_h\n", ""),
    ("frame", "                    l += f.count - count\n", ""),
    ("frame", "if f.levels[l].r == 1 || is_behind(f, l - 1, k) {", "if is_behind(f, l - 1, k) {"),
    ("frame", "        high += 3 * v.bank\n", "        high += v.bank\n"),
    ("frame", "+ 2 * f.mixed * full_pitch(f)", "+ f.mixed * full_pitch(f)"),
    ("frame", "f.hd.colour == 0 && f.mixed == 0 {", "f.hd.colour == 0 {"),
    ("frame", "finish(mut f, d, mut m, own, y >> f.hd.half_h)?", "finish(mut f, d, mut m, own, y)?"),
    ("frame", "row_at(ring, y >> half_h)", "row_at(ring, y)"),
    ("frame", "(c - f.levels[l].from) * ring_size(ring)", "c * ring_size(ring)"),
    ("frame", "grow(mut m, from, half, pitch >> (3 + n), n)", "grow(mut m, from, half, pitch >> 4, n)"),
    ("frame", "else if how == 1 { (weave_low(b, b, true), weave_high(b, b, true)) }", "else if how == 1 { (weave_low(b, b, false), weave_high(b, b, false)) }"),
    ("frame", "f.hd.half_w + 2 * f.hd.half_h,", "f.hd.half_w,"),
    # To RGB: for which frames, from what samples, and where they grow.
    ("frame", "if rgb && f.hd.comps == 3 && f.hd.colour == 0 { 1 }", "if rgb && f.hd.comps == 3 { 1 }"),
    ("frame", "if rgb && f.hd.comps == 3 && f.hd.colour == 0 { 1 }", "if rgb && f.hd.colour == 0 { 1 }"),
    ("frame", "let half = to + ((n * pitch) >> 1)", "let half = to"),
    ("frame", "if f.rgb != 0 && f.hd.reversible == 1 {", "if f.rgb != 0 {"),
    ("frame", "fetch97(mut m, from, to, w, 1.0)", "fetch97(mut m, from, to, w, 0.5)"),
    ("frame", "if f.hd.reversible == 0 || f.rgb != 0 { REAL }", "if f.hd.reversible == 0 { REAL }"),
    ("frame", "colour: (f.hd.colour | f.rgb) != 0,", "colour: f.hd.colour != 0,"),
    # Pixels and calls.
    ("frame", "p.hi = half - 1 - f.middle", "p.hi = half - 1"),
    ("frame", "quarter(plus(p.b, p.c, n), n)", "quarter(plus(plus(p.b, p.c, n), p.c, n), n)"),
    ("lossy", "-0.344136286, 1.772,", "-0.344136286, 1.402,"),
    ("frame", "[255, 255, 0, 255, 255, 2, 255,", "[255, 255, 0, 255, 255, 0, 255,", "wasm"),
    ("frame.rgb16", "v.c.swizzle(turn_c))", "v.c.swizzle(turn_b))", "wasm"),
    ("frame.rgb32", "v.c.swizzle(turn_c))", "v.c.swizzle(turn_b))", "wasm"),
    ("frame", "if float { unmix(v, reals, REAL) } else { unmix(v, reals, LARGE) }", "unmix(v, reals, LARGE)"),
    ("frame", "std.bytes.store_u16_le_slice(mut out, 6 * x + 2, b[x].to_u16())", "std.bytes.store_u16_le_slice(mut out, 6 * x + 2, c[x].to_u16())"),
    ("frame", "let some = std.num.min(rounds - i, 8)", "let some = std.num.min(rounds, 8)"),
    ("frame", "let edge = w & ~7u64", "let edge = (w + 7) & ~7u64"),
    ("frame", "if at + (w + 7) * size <= rows * row {", "if i + 1 < rows {"),
    ("frame", "    let state = f.state\n    f.state = 0\n", "    let state = f.state\n"),
    # More than 16 bits: codes of up to 33, what is too large for 32-bit numbers, and the limits of what comes out.
    ("decode", " || c.deep != 0 { fail .BadParams }", " { fail .BadParams }", "random lists"),
    ("decode", " && w <= 512 { 33u32 }", " && w <= 256 { 33u32 }", "small frames"),
    ("decode", " && w <= 512 { 33u32 }", " { 33u32 }", "too large"),
    ("decode", "((raw & 1) == 0 || (raw >> 30) > 4)", "(raw >> 30) > 4", "too large"),
    ("decode", "((raw & 1) == 0 || (raw >> 30) > 4)", "(raw & 1) == 0", "too large"),
    ("decode", "(raw >> 30) > 4)", "(raw >> 30) > 3)", "small frames"),
    ("decode.magsgn_deep", "    c.below16[(16 + 2 * qw) & 2047] = 0\n", ""),
    ("decode", "(c.deep != 0 || most <= (c.missing_msbs + 2).to_u32())", "most <= (c.missing_msbs + 2).to_u32()", "too large"),
    ("decode", "else if ws.cold[j].deep != 0 { ws.cold[j].top }", "else if false { ws.cold[j].top }", "too large"),
    ("frame", "if hd.depth > 32 { fail .Unsupported }", "if hd.depth > 38 { fail .Unsupported }", "only grey"),
    ("frame", "if hd.depth > 16 && (hd.comps > 1 || hd.reversible == 0) {", "if hd.depth > 16 && hd.comps > 1 {", "only grey"),
    ("frame", "if hd.depth > 16 && (hd.comps > 1 || hd.reversible == 0) {", "if hd.depth > 16 && hd.reversible == 0 {", "only grey"),
    ("frame", "                    if gone < beyond { fail .Unsupported }\n", "", "too large"),
    ("frame", "            if b > 0 && peak > 30 { fail .Unsupported }\n", "", "too large"),
    ("frame", "peak = (1u32 << (peak & 31)) >> 1", "peak = (1u32 << (peak & 31)) >> 2", "too large"),
    ("frame", "        if f.hd.depth > 16 { fail .Unsupported }\n", "", "too large"),
    ("frame", "    if f.hd.depth > 16 && lo < 0 - MOST_DEEP { fail .Unsupported }\n", "", "too large"),
    ("frame", "            if f.levels[l].peak > MOST_DEEP.to_u32() { fail .Unsupported }\n", "", "too large"),
    ("frame", "f.levels[l - 1].peak + t[1] + t[2] + t[3] + 8", "t[1] + t[2] + t[3] + 8", "too large"),
    ("frame", "f.levels[l - 1].peak + t[1] + t[2] + t[3] + 8", "f.levels[l - 1].peak + t[2] + t[3] + 8", "too large"),
    ("frame", "f.levels[l - 1].peak + t[1] + t[2] + t[3] + 8", "f.levels[l - 1].peak + t[1] + t[3] + 8", "too large"),
    ("frame", "f.levels[l - 1].peak + t[1] + t[2] + t[3] + 8", "f.levels[l - 1].peak + t[1] + t[2] + 8", "too large"),
    ("frame", "std.simd.i32x4.max(std.simd.i32x4.min(v, hi), lo)", "std.simd.i32x4.min(v, hi)"),
    ("frame", "std.simd.i32x4.max(std.simd.i32x4.min(v, hi), lo)", "std.simd.i32x4.max(v, lo)"),
    ("frame", "                p.hi = 0x7fffffff\n", ""),
    ("frame", "                if f.top == f.hd.levels { p.lo = half }\n", ""),
    ("frame", "if f.top == f.hd.levels { p.lo = half }", "p.lo = half"),
    # Rows of zeros: which are known, and what is left out for them.
    ("decode", "c.nz_rows |= if row < 32", "c.nz_rows = if row < 32"),
    ("decode", "c.nz_rows = if c.passes > 1 { 0xffffffffu32 } else { 0u32 }", "c.nz_rows = 0"),
    ("decode", "most == 0 && h.run >= qw", "most == 0 && h.run + 1 >= qw"),
    ("decode", "mut out[at..at + 2 * pitch], h.todo != 0)", "mut out[at..at + 2 * pitch], false)"),
    ("frame", "nz[l * 12 + j * 3 + (b - 1)] |= f", "nz[l * 12 + j * 3 + (b - 1)] = f"),
    ("frame", "let i = l * 12 + j * 3\n", "let i = l * 12\n"),
    ("frame", "if l > l0 { for k in", "if l > 0 { for k in"),
    ("lossy", "&& y + 3 < h", "&& y + 1 < h"),
    ("lossy", "if skip != skipped {", "if skip && !skipped {"),
    ("lossy", "if skip != skipped {", "if skipped {"),
    ("frame", "full, f.levels[l].skipped[j] != 0)", "full, f.levels[l].skipped[0] != 0)"),
    # Four blocks at a time, in which order.
    ("decode", "let w = list[next * BLOCK_WORDS + 3]\n                if w <= upper && (w > lower || lower == 0) {\n                    picked[j] = next\n", "let w = list[(count - 1 - next) * BLOCK_WORDS + 3]\n                if w <= upper && (w > lower || lower == 0) {\n                    picked[j] = count - 1 - next\n"),
    # Parts of a frame.
    ("frame", "f.cur_b = b; f.cur_x = x + 1\n", "f.cur_b = b; f.cur_x = x + 2\n"),
    ("frame", "                x0 = 0\n", ""),
    ("frame", "            b0 = 0\n", ""),
    ("frame", "        j0 = 0\n", ""),
    ("frame", "    f.cur_l = f.count\n", ""),
    ("frame", "    f.pkt_i = 0\n    f.in_part_hdr = 0\n", "    f.in_part_hdr = 0\n"),
]
JXL = [  # Only what small pictures can show. bench/jxl/check.cpp notices more, on larger ones.
    # Numbers: codes, their tables, repetitions.
    ("entropy", "        if to_front {\n", "        if false {\n"),
    ("entropy", "before = if i > 0 { t.counts[i - 1].to_u64() } else { 0 }", "before = 0"),
    ("entropy", "std.num.min(log, shift - less)", "log"),
    ("entropy", "    let l: u64 = 9\n", "    let l: u64 = 10\n"),
    ("entropy", "{ back - 119 }", "{ back - 120 }"),
    ("entropy", "else { nearby(back, r.width) }", "else { back + 1 }"),
    ("entropy", "    t.window[r.done & (WINDOW - 1)] = v\n    r.done += 1\n    v\n", "    r.done += 1\n    v\n"),
    ("entropy", "(((top << n) | between) << lsb)", "((top << n) | between)"),
    # Planes: predictors, trees.
    ("modular", "if size_of(one) > size_of(m) { one }", "if size_of(one) >= size_of(m) { one }"),
    ("modular", "if size_of(m) > size_of(ow) { m }", "if size_of(m) >= size_of(ow) { m }"),
    ("modular.guess", "if ((on ^ ow) | (on ^ onw)) > 0 { all }", "if true { all }"),
    ("modular.weighted", "if ((on ^ ow) | (on ^ onw)) > 0 { all }", "if true { all }"),
    ("modular.weighted", "                    n = v\n", ""),
    ("modular.weighted", "                    p.off[(before + 4 * x + 7) & 0x7fff] = v.to_u32().to_u64()\n", ""),
    ("modular.weighted", "all: on, value: n }", "all: on, value: 0 }"),
    ("modular.weighted", "if (ab | ce) & 0xfffffc00fffffc00 == 0 {", "if true {"),
    ("modular.any_tree", "let ne = if x + 1 < l.w && y > 0 {", "let ne = if y > 0 {"),
    ("modular.any_tree", "let near_ne = if x + 1 == l.w { near_n } else", "let near_ne = if false { near_n } else"),
    ("modular.any_tree", "8 => west - last", "8 => west"),
    ("modular.gradient", "context(p.near, north + west - corner)", "context(p.near, north)"),
    ("modular.tabled", "std.num.clamp((node.split + 513).to_u64(), lo, hi)", "std.num.clamp((node.split + 512).to_u64(), lo, hi)"),
    ("modular.read_plane", "signed(((e >> 43) & 255).to_u32())", "0"),
    ("modular.plain", "if sure && (", "if ("),
    ("modular", "@inline(always) @overflow(wrap)\npriv fn between", "@inline(always)\npriv fn between"),
    ("modular.any_tree", "4 => size_of(n)", "4 => n.abs()"),
    ("modular.any_tree", "5 => size_of(west)", "5 => west.abs()"),
    ("modular.other_plane", "0 => size_of(v)", "0 => v.abs()"),
    ("modular.other_plane", "2 => size_of(v - between(n, west, nw))", "2 => (v - between(n, west, nw)).abs()"),
    # Coefficients: contexts, large ones, what they are worth, four streams at a time.
    ("blocks.expect", "(a + b + 1) >> 1", "(a + b) >> 1"),
    ("blocks.expect", "if left && top { 32u64 }", "if false { 32u64 }"),
    ("blocks.fill_pairs", "zero + (if some > 4 { 0 } else { 1 })", "zero + 1"),
    ("blocks.fill_pairs", "(if e < 8 { e } else { 4 + e / 2 })", "(if e < 8 { e } else { 3 + e / 2 })"),
    ("blocks.fill_pairs", " || MANY[some - 1] != MANY[some - 2] {", " {"),
    ("blocks.fill_tokens", "(if more && (n > 9 || from + (1u64 << n) > 1024) { HUGE } else { 0 })", "0"),
    ("blocks.apply", "                table |= x & 127\n", ""),
    ("blocks.apply", "let u = (how >> 8) + (peek32(d, at) & ((1u32 << (how & 31)) - 1))", "let u = how >> 8"),
    ("blocks.worth", "16384 * m - (0.145 * 16384.0 / m.to_f32()).to_i32()", "16384 * m"),
    ("blocks.worth_one", "BIAS[std.num.min(c, 2)]", "BIAS[1]"),
    ("blocks.go_on", "[COVER + ((row >> 35) & 1023)] |= ", "[COVER + ((row >> 35) & 1023)] = "),
    ("blocks.run", "                l[k] = last\n", ""),
    ("blocks.put_any", "if (row >> 48) & 255 == 0 {", "if false {"),
    # Headers, sizes, and what is shown.
    ("header", "for r in downs[i]..3 {", "for r in downs[i] + 1..3 {"),
    ("header", "    if sorted {\n        for i", "    if false {\n        for i"),
    ("header", "if first != second || (first != 0 && first != brightness) { fail .Unsupported }", ""),
    ("header", "h.half_h = if brightness == 1 || brightness == 3 { 1 }", "h.half_h = if brightness == 1 { 1 }"),
    ("frame.end_of", "{ 2 + h.areas + h.groups * h.needs[r].to_u64() }", "{ 1 + h.areas + h.groups * h.needs[r].to_u64() }"),
    ("frame.end_of", "if h.count == 1 { 1 } else if r == 3", "if r == 3"),
    ("frame.read_area", "if v1 > f.limits[16 + (i & 15)] { k += 1 }", "if v1 >= f.limits[16 + (i & 15)] { k += 1 }"),
    ("frame.finish_means", "let inside = smooth && y > 0 && y + 1 < h", "let inside = smooth && y > 0 && y + 2 < h"),
    ("frame.finish_means", "if f.h.ycc != 0 { 0.0 } else { 8192.0 }", "0.0"),
    ("frame.finish_means", "std.simd.f32x8.max(b, zero - b)", "b"),
    ("frame.fill_values", "{ SCALE4[row] * SCALE4[column] }", "{ 1.0 }"),
    ("frame.fill_values", "{ cover |= ANY | (if row >= 4 { TALL } else { 0 })", "{ cover |= ANY"),
    # Enough for most pictures. Those after a damaged one of a certain size were wrong.
    ("frame.prepare", "while i < 65536 {", "while i < 16384 {"),
    ("frame.fill_side", "top && y == 0", "top"),
    ("frame.draw_straight", "std.num.min(f.h.w / 8 - x, count)", "count"),
    ("frame.decode_frame", "at % across == across - 1 { show_row", "at % across == 0 { show_row"),
    ("frame.show", "{ std.num.min(near + 1, ch - 1) }", "{ near + 1 }"),
    ("frame.show", "let above = far < kept", "let above = false"),
    ("frame.show", "                    m[line - 1] = m[line]\n", ""),
    ("frame.show", "                    m[line + cw] = m[line + cw - 1]\n", ""),
    ("pixels.pass8_half", "r + high(r, t.t3, 0))", "high(r, t.t3, 0))"),
    ("pixels.take", "    save(none, mut f.coefs, at)\n", ""),
    ("pixels.small_colours", "v8(by_red << 3)", "v8(by_red << 2)"),
    ("pixels.mix", "* factor.to_i32() + 4096) >> 13", "* factor.to_i32()) >> 13"),
]
FIRST = {"wavelet": "wavelet matches", "lossy": "small frames", "frame": "small frames"} | dict.fromkeys(["decode", "bits", "tables", "refine"], "blocks from real")
def plant(s, function, old, new):
    a = s.index(f"fn {function}(") if function else 0; b = s.index("\n}", a) if function else len(s)
    return s[:a] + s[a:b].replace(old, new) + s[b:] if s.count(old, a, b) == 1 else None
def run_jxl(m):
    where, old, new = m; name, _, function = where.partition(".")
    with tempfile.TemporaryDirectory(dir=sys.argv[1]) as d:
        for f in ("src", "testdata"): shutil.copytree(f"jxl/{f}", f"{d}/{f}")
        shutil.copy("jxl/package.blood", d); p = f"{d}/src/{name}.blood"; s = plant(open(p).read(), function, old, new)
        if s is None: return "STALE", m
        open(p, "w").write(s)
        r = subprocess.run("ulimit -s 65520; blood test --release -x", shell=True, cwd=d, capture_output=True, text=True, timeout=120)
        return "DID NOT BUILD" if "refused=0" not in r.stdout + r.stderr else "caught" if r.returncode else "MISSED", m
def run(m):
    where, old, new, *more = m; name, _, function = where.partition("."); way = more == ["wasm"]
    with tempfile.TemporaryDirectory(dir=sys.argv[1]) as d:
        shutil.copytree("htj2k/src", f"{d}/src"); shutil.copytree("htj2k/testdata", f"{d}/testdata"); shutil.copy("htj2k/package.blood", d)
        p = f"{d}/src/{name}.blood"; s = open(p).read()
        s = plant(s, function, old, new)
        if s is None: return "STALE", m
        open(p, "w").write(s)
        if way:
            p = f"{d}/src/decode.blood"; s = plant(open(p).read(), "", *WASM)
            if s is None: return "STALE", m
            open(p, "w").write(s)
        # The likeliest test alone takes half as long as all of them. Those run if it does not notice.
        for only in (["-k", more[0] if more and not way else FIRST[name]], []):
            r = subprocess.run(["blood", "test", "--release", "-x", *only], cwd=d, capture_output=True, text=True, timeout=120)
            if "refused=0" not in r.stdout + r.stderr: return "DID NOT BUILD", m
            if r.returncode: return "caught", m
        return "MISSED", m
if sys.argv[2:] == ["jxl"]: run, MUTANTS = run_jxl, JXL
else:
    parts, *which = (int(a) for a in sys.argv[2:] or (1, 0))
    MUTANTS = [m for part in which for m in MUTANTS[part::parts]]
with cf.ThreadPoolExecutor(int(os.environ.get("THREADS", 6))) as pool: results = list(pool.map(run, MUTANTS))
for verdict, (name, old, new, *way) in results:
    if verdict != "caught": print(f"{verdict:14} {name}: {old.strip()[:90]!r} -> {new.strip()[:60]!r}", *way)
bad = sum(v != "caught" for v, _ in results)
print(f"FAILED: {bad} of {len(results)} planted bugs not caught" if bad else f"ok: all {len(results)} planted bugs caught")
sys.exit(bad > 0)
