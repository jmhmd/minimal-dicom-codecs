// The first version of this project's block decoder, step for step, in C++ with raw pointers and no bounds checks.
// It answered one question: how much of Blood's result was the language, and how much the design? Where the two differed in speed,
// the language, its safety checks or its SIMD library was the cause. The Blood code has a newer design since; this still checks its output.
#include <cstdint>
#include <cstddef>
#include <cstdlib>
#include <cstring>
#include <algorithm>
#ifdef __wasm__
#include <wasm_simd128.h>
#define EXPORT(n) __attribute__((export_name(n)))
#else
#include <arm_neon.h>
#define EXPORT(n)
#endif
#define AI static inline __attribute__((always_inline))
#define NI static __attribute__((noinline))
typedef uint8_t u8; typedef uint16_t u16; typedef uint32_t u32; typedef uint64_t u64; typedef int16_t i16; typedef int32_t i32;
typedef u8 v16 __attribute__((vector_size(16))); typedef i16 v8 __attribute__((vector_size(16)));
typedef u32 v4 __attribute__((vector_size(16))); typedef i32 vi __attribute__((vector_size(16))); typedef float vf __attribute__((vector_size(16)));
AI v16 swz(v16 t, v16 i) {
#ifdef __wasm__
  return (v16)wasm_i8x16_swizzle((v128_t)t, (v128_t)i);
#else
  return (v16)vqtbl1q_u8((uint8x16_t)t, (uint8x16_t)i);
#endif
}
template <class V> AI V ld(const void* p) { V v; memcpy(&v, p, sizeof v); return v; }
template <class V> AI void st(void* p, V v) { memcpy(p, &v, sizeof v); }
template <class V> AI V dup(int x) { return V{} + (decltype(V{}[0] + 0))x; }
AI v8 s8(int x) { i16 k = (i16)x; return v8{k, k, k, k, k, k, k, k}; }
AI v4 s4(u32 x) { return v4{x, x, x, x}; }
template <int K> AI v16 alignr(v16 a, v16 b) {
  return __builtin_shufflevector(a, b, K, K+1, K+2, K+3, K+4, K+5, K+6, K+7, K+8, K+9, K+10, K+11, K+12, K+13, K+14, K+15);
}

#include "twin_rows.inc"
struct Tables { u16 vlc[2048]; u16 uvlc[1024]; };
constexpr u16 uentry(u32 mode, u32 bits) {
  const u32 P[8] = {0xb7, 0x21, 0x42, 0x21, 0x67, 0x21, 0x42, 0x21};
  if (!mode) return 0;
  u32 d0 = P[bits & 7], l0 = d0 & 3, s0 = (d0 >> 2) & 7, v0 = d0 >> 5;
  if (mode == 1) return (u16)(l0 | s0 << 3 | s0 << 7 | v0 << 10);
  if (mode == 2) return (u16)(l0 | s0 << 3 | v0 << 13);
  u32 rest = bits >> l0;
  if (mode == 3 && l0 == 3) return (u16)(4 | s0 << 3 | s0 << 7 | v0 << 10 | ((rest & 1) + 1) << 13);
  u32 d1 = P[rest & 7], ex = mode == 4 ? 2 : 0;
  return (u16)((l0 + (d1 & 3)) | (s0 + ((d1 >> 2) & 7)) << 3 | s0 << 7 | (v0 + ex) << 10 | ((d1 >> 5) + ex) << 13);
}
constexpr Tables make() {
  Tables t{};
  auto fill = [&](const u32* rows, int n, int base) {
    for (int i = 0; i < n; ++i) {
      u32 r = rows[i], len = r & 7, cwd = (r >> 3) & 127;
      u16 e = (u16)(((r >> 14) & 15) << 12 | ((r >> 10) & 15) << 8 | ((r >> 19) & 15) << 4 | ((r >> 18) & 1) << 3 | len);
      for (u32 f = 0; f < (1u << (7 - len)); ++f) t.vlc[base + ((r >> 23) << 7) + (cwd | f << len)] = e;
    }
  };
  fill(VLC_ROWS0, 444, 0); fill(VLC_ROWS1, 358, 1024);
  for (u32 i = 0; i < 320; ++i) t.uvlc[i] = uentry(i >> 6, i & 63);
  for (u32 i = 0; i < 256; ++i) t.uvlc[512 + i] = uentry((i >> 6) == 3 ? 5 : i >> 6, i & 63);
  return t;
}
static constexpr Tables T = make();

static const u64 FLAT = 16384, VFLAT = 4096, LOW7 = 0x7f7f7f7f7f7f7f7f, ONES = 0x0101010101010101;
struct alignas(16) Ws { u8 fwd[16448], back[4160], quads[4224], north[4224], below16[2112]; u32 below32[2048], sigma[2048]; };
AI bool has_ff(u64 w) { return ((~w - ONES) & w & ~LOW7) != 0; }

static u64 unstuff_forward(const u8* src, u64 len, u8* dst, u8 fill) {
  u64 acc = 0, held = 0, at = 0, out = 0, sh = 0;
  while (at < len && out < FLAT - 8) {
    if (len - at >= 8 && !sh) {
      u64 w = ld<u64>(src + at);
      if (!has_ff(w)) { st(dst + out, acc | w << held); acc = (w >> 1) >> (63 - held); out += 8; at += 8; continue; }
    }
    u64 d = src[at++]; acc |= d << held; held += 8 - sh; sh = d == 0xff;
    if (held >= 8) { dst[out++] = (u8)acc; acc >>= 8; held -= 8; }
  }
  st(dst + out, acc | (fill * ONES) << held); memset(dst + out + 1, fill, 32); return out + 1;
}
static u64 unstuff_backward(const u8* src, u64 at, u64 left, u64 acc, u64 held, bool high, u8* dst) {
  u64 out = 0;
  while (left && out < VFLAT - 8) {
    if (left >= 8) {
      u64 w = __builtin_bswap64(ld<u64>(src + at - 8));
      if (!has_ff(w | ~LOW7)) { st(dst + out, acc | w << held); acc = (w >> 1) >> (63 - held); high = (w >> 56) > 0x8f; out += 8; at -= 8; left -= 8; continue; }
    }
    --at; --left; u64 d = src[at]; acc |= d << held; held += high && (d & 0x7f) == 0x7f ? 7 : 8; high = d > 0x8f;
    if (held >= 8) { dst[out++] = (u8)acc; acc >>= 8; held -= 8; }
  }
  st(dst + out, acc); memset(dst + out + 1, 0, 32); return out + 1;
}
struct Mel { u64 acc, held, k, at, end, sh, run; };
NI void mel_fill(Mel& m, const u8* src) {
  while (m.held <= 48) {
    u64 d = 0xff;
    if (m.at < m.end) { d = src[m.at++]; if (m.at == m.end) d |= 15; }
    u64 bits = 8 - m.sh; m.acc |= d << (64 - m.held - bits); m.held += bits; m.sh = d == 0xff;
  }
}
NI void mel_next(Mel& m, const u8* src) {
  u64 run = 0;
  while (run < 4096) {
    if (m.held < 6) mel_fill(m, src);
    u64 e = (0x5433222111000ull >> (4 * m.k)) & 7;
    if (m.acc >> 63) { run += 1ull << e; if (m.k < 12) ++m.k; m.acc <<= 1; --m.held; }
    else { run += (m.acc >> (63 - e)) & ((1ull << e) - 1); if (m.k) --m.k; m.acc <<= e + 1; m.held -= e + 1; break; }
  }
  m.run = run;
}
template <bool FIRST> AI void vlc_row(Ws& ws, u64& vpos, u64 vend, Mel& mel, const u8* src, u64 qw) {
  const u16 *tab = T.vlc + (FIRST ? 0 : 1024), *ut = T.uvlc + (FIRST ? 0 : 512);
  u64 west = 0, pos = vpos, run = mel.run, i = 0;
  for (; i < qw; i += 2) {
    u64 near = FIRST ? 0 : ld<u64>(ws.north + i * 4);
    if ((near | west) == 0 && run >= 2 && i + 1 < qw) { st(ws.quads + i * 4, (u64)0); run -= 2; continue; }
    u64 v = ld<u64>(ws.back + std::min(pos >> 3, vend)) >> (pos & 7);
    u64 c0 = west | (near & 0xffff), t0 = tab[c0 + (v & 0x7f)];
    if (!c0) { if (!run) { mel_next(mel, src); run = mel.run; } else { --run; t0 = 0; } }
    u64 used = t0 & 7, t1 = 0; v >>= used;
    if (i + 1 < qw) {
      u64 c1 = FIRST ? (t0 & 0x10) << 3 | (t0 & 0xe0) << 2 : (t0 & 0x40) << 2 | (t0 & 0x80) << 1 | near >> 32;
      t1 = tab[c1 + (v & 0x7f)];
      if (!c1) { if (!run) { mel_next(mel, src); run = mel.run; } else { --run; t1 = 0; } }
      used += t1 & 7; v >>= t1 & 7;
    }
    u64 mode = (t0 & 8) << 3 | (t1 & 8) << 4;
    if (FIRST && mode == 0xc0) { if (!run) { mel_next(mel, src); run = mel.run; mode = 0x100; } else --run; }
    u64 u = ut[mode + (v & 63)]; v >>= u & 7;
    u64 len = (u >> 3) & 15, suf = v & ((1ull << len) - 1), l0 = (u >> 7) & 7;
    u64 u0 = ((u >> 10) & 7) + (suf & ((1ull << l0) - 1)), u1 = (u >> 13) + (suf >> l0);
    pos += used + (u & 7) + len;
    st(ws.quads + i * 4, t0 | u0 << 16 | t1 << 32 | u1 << 48);
    west = FIRST ? (t1 & 0x10) << 3 | (t1 & 0xe0) << 2 : (t1 & 0x40) << 2 | (t1 & 0x80) << 1;
  }
  memset(ws.quads + i * 4, 0, 32); vpos = pos; mel.run = run;
}
AI u32 predict_row(Ws& ws, u64 qw, bool wide) {
  v4 top{}; v16 before{};
  for (u64 i = 0; i < qw; i += 4) {
    v16 q8 = ld<v16>(ws.quads + i * 4); v4 q = (v4)q8, prev = (v4)alignr<12>(before, q8), next = ld<v4>(ws.quads + i * 4 + 4); before = q8;
    st(ws.north + i * 4, (prev & 0x80) | (q & 0xa0) << 2 | (next & 0x20) << 4);
    v4 ex;
    if (wide) for (int j = 0; j < 4; ++j) { const u32* c = ws.below32 + 2 * (i + j); ex[j] = 31 - __builtin_clz(c[0] | c[1] | c[2] | c[3] | 2); }
    else {
      const u8* b = ws.below16 + i * 4;
      v4 near = (ld<v4>(b) | ld<v4>(b + 2) | ld<v4>(b + 4) | ld<v4>(b + 6)) & 0xffff;
      ex = ((v4)__builtin_convertvector((vi)(near | 2), vf) >> 23) - 127;
    }
    v4 rho = q & 0xf0, single = (v4)((rho & (rho - 16)) == 0), kappa = (single & 1) | (~single & ex), big = q + (kappa << 16);
    st(ws.quads + i * 4, big); top = (v4)__builtin_elementwise_max(top, big);
  }
  return std::max(std::max(top[0], top[1]), std::max(top[2], top[3])) >> 16;
}
AI v4 expand(v4 r, int s) { return r << s | r << 31 | ((v4)(r != 0) & s4(1u << s)); }
NI u64 row16(Ws& ws, u64 pos, u64 end, u64 qw, int shift, u32 stride, u32* out) {
  const v16 TL{0,1,0,1,0,1,0,1,4,5,4,5,4,5,4,5}, UL{2,3,2,3,2,3,2,3,6,7,6,7,6,7,6,7}, EB{0,0,2,2,4,4,6,6,8,8,10,10,12,12,14,14};
  const v8 FB{0x1110,0x2220,0x4440,-0x7780,0x1110,0x2220,0x4440,-0x7780}, FM{8,4,2,1,8,4,2,1};
  const v16 SM{0,128,64,32,16,8,4,2,1}, P2{1,2,4,8,16,32,64,128};
  const v16 TR{0,1,16,16,4,5,16,16,8,9,16,16,12,13,16,16}, LR{2,3,16,16,6,7,16,16,10,11,16,16,14,15,16,16}, LP{2,3,6,7,10,11,14,15,16,16,16,16,16,16,16,16};
  const v16 z{};
  for (u64 i = 0; i < qw; i += 2) {
    u64 x = i * 2; v16 p8 = ld<v16>(ws.quads + i * 4);
    if (!(ld<u64>(ws.quads + i * 4) & 0xf0000000f0ull)) { st(out + x, z); st(out + stride + x, z); st(ws.below16 + i * 4 + 2, z); continue; }
    v8 fl = ((v8)swz(p8, TL) & FB) * FM, U = (v8)swz(p8, UL), sig = (v8)(fl != 0), bits = (U + (fl >> 15)) & sig;
    v8 sum = bits + (v8)alignr<14>(z, (v16)bits); sum += (v8)alignr<12>(z, (v16)sum); sum += (v8)alignr<8>(z, (v16)sum);
    v8 first = s8((int)(pos & 7)) + (v8)alignr<14>(z, (v16)sum);
    v16 win = ld<v16>(ws.fwd + std::min(pos >> 3, end)); pos += (u16)sum[7];
    v8 from = (v8)swz((v16)(first >> 3), EB);
    v8 b01 = (v8)swz(win, (v16)(from + s8(0x0100))), b12 = (v8)swz(win, (v16)(from + s8(0x0201)));
    v8 mul = (v8)swz(SM, (v16)((first & s8(7)) * s8(0x0101) + s8(0x0800)));
    v8 data = (((b01 * mul) >> 8) & s8(0xff)) | ((b12 * mul) & s8(-256));
    v8 p2 = (v8)swz(P2, (v16)(bits * s8(0x0101) - s8(0x0800))), e1 = (fl << 4) >> 15, raw = (data & (p2 - s8(1))) | (p2 & e1);
    st(ws.below16 + i * 4 + 2, swz((v16)raw, LP));
    v16 val = (v16)((raw + s8(2)) & sig);
    st(out + x, expand((v4)swz(val, TR), shift)); st(out + stride + x, expand((v4)swz(val, LR), shift));
  }
  return pos;
}
NI u64 row32(Ws& ws, u64 pos, u64 end, u64 qw, int shift, u32 stride, u32* out) {
  for (u64 i = 0; i < qw; ++i) {
    u32 q = ld<u32>(ws.quads + i * 4), U = q >> 16;
    for (u32 n = 0; n < 4; ++n) {
      u32 raw = 0, val = 0;
      if ((q >> (4 + n)) & 1) {
        u32 bits = U - ((q >> (12 + n)) & 1), w = (u32)(ld<u64>(ws.fwd + std::min(pos >> 3, end)) >> (pos & 7));
        pos += bits; raw = (w & ((1u << bits) - 1)) | ((q >> (8 + n)) & 1) << bits; val = ((raw | 1) + 2) << shift | raw << 31;
      }
      u64 x = 2 * i + (n >> 1);
      if (n & 1) { out[stride + x] = val; ws.below32[x + 1] = raw; } else out[x] = val;
    }
  }
  return pos;
}
NI void record(Ws& ws, u64 row, u64 qw, u64 ss) {
  u32* s = ws.sigma + (row >> 1) * ss;
  for (u64 i = 0; i < qw; i += 2) {
    u32 a = ld<u32>(ws.quads + i * 4), b = ld<u32>(ws.quads + i * 4 + 4);
    u32 v = ((a >> 4) & 3) | ((a >> 2) & 0x30) | ((b << 4) & 0x300) | ((b << 6) & 0x3000);
    s[i >> 1] = row & 1 ? s[i >> 1] | v << 2 : v;
  }
}
AI u32 inside(u64 x, u64 y, u64 w, u64 h) {
  u32 r = h - y >= 4 ? 0xffff : 0x1111 * ((1u << (h - y)) - 1); return w - x >= 4 ? r : r & ((1u << (4 * (w - x))) - 1);
}
NI void sig_prop(Ws& ws, u64 end, u64 w, u64 h, bool causal, u32 val, u32* out, u64 stride) {
  static const u32 W[4] = {0x32, 0x74, 0xe8, 0xc0};
  u64 ss = ((w + 3) >> 2) + 1, pos = 0; u32 above[264] = {};
  for (u64 y = 0; y < h; y += 4) {
    u32 *s = ws.sigma + (y >> 2) * ss, prev = 0;
    for (u64 x = 0; x < w; x += 4) {
      u64 g = x >> 2; u32 cs = s[g] | s[g + 1] << 16, edge = ((above[g] | above[g + 1] << 16) & 0x88888888) >> 3;
      if (!causal) edge |= ((s[g + ss] | s[g + ss + 1] << 16) & 0x11111111) << 3;
      u32 near = cs | (cs & 0x77777777) << 1 | (cs & 0xeeeeeeee) >> 1 | edge; near |= near << 4 | near >> 4 | prev >> 12;
      u32 fr = inside(x, y, w, h) & ~cs, pend = near & fr, nw = 0;
      if (pend) {
        u32 left = (u32)(ld<u64>(ws.fwd + std::min(pos >> 3, end)) >> (pos & 7));
        while (pend) { u32 n = __builtin_ctz(pend); pend &= pend - 1; if (left & 1) { nw |= 1u << n; pend |= (W[n & 3] << (n & 12)) & fr; } left >>= 1; ++pos; }
        for (u32 t = nw; t; t &= t - 1) { u32 n = __builtin_ctz(t); out[(y + (n & 3)) * stride + x + (n >> 2)] = left << 31 | val; left >>= 1; ++pos; }
      }
      u32 now = nw | (cs & 0xffff); above[g] = now; prev = (now | (now & 0x7777) << 1 | (now & 0xeeee) >> 1 | edge) & 0xf000;
    }
  }
}
NI void mag_ref(Ws& ws, u64 end, u64 w, u64 h, u32 half, u32* out, u64 stride) {
  u64 ss = ((w + 3) >> 2) + 1, pos = 0;
  for (u64 y = 0; y < h; y += 4) for (u64 x = 0; x < w; x += 4) {
    u32 t = ws.sigma[(y >> 2) * ss + (x >> 2)] & inside(x, y, w, h), b = (u32)(ld<u64>(ws.back + std::min(pos >> 3, end)) >> (pos & 7));
    pos += __builtin_popcount(t);
    for (; t; t &= t - 1) { u32 n = __builtin_ctz(t); out[(y + (n & 3)) * stride + x + (n >> 2)] ^= ((~b & 1) << 1) * half | half; b >>= 1; }
  }
}
static bool decode(Ws& ws, const u8* c, u64 w, u64 h, u32 mm, u32 np, u32 l1, u32 l2, bool causal, u32* out, u32 stride) {
  if (!w || !h || w > 1024 || h > 1024 || w * h > 4096 || !np || np > 3 || l1 < 2 || mm >= 30) return false;
  u32 passes = !l2 || mm == 29 ? 1 : np; u64 tail = (c[l1 - 1] << 4) + (c[l1 - 2] & 15);
  if (tail < 2 || tail > l1 || tail > 4079) return false;
  u64 end = unstuff_forward(c, l1 - tail, ws.fwd, 0xff), half = c[l1 - 2] >> 4;
  u64 vend = unstuff_backward(c, l1 - 2, tail - 2, half, (half & 7) == 7 ? 3 : 4, half > 8, ws.back), vpos = 0, pos = 0;
  Mel mel{0, 0, 0, l1 - tail, l1 - 1, 0, 0}; mel_next(mel, c);
  u64 qw = (w + 1) >> 1, rows = (h + 1) >> 1, ss = ((w + 3) >> 2) + 1; int shift = 29 - (int)mm; bool wide = false;
  memset(ws.below16, 0, ((qw + 7) >> 2) * 16);
  for (u64 r = 0; r < rows; ++r) {
    if (r) vlc_row<false>(ws, vpos, vend, mel, c, qw); else vlc_row<true>(ws, vpos, vend, mel, c, qw);
    u32 most = wide ? predict_row(ws, qw, true) : predict_row(ws, qw, false);
    if (most > mm + 2) return false;
    if (passes > 1) record(ws, r, qw, ss);
    u32* o = out + r * 2 * stride; wide = most > 15;
    if (wide) { ws.below32[0] = ws.below32[2 * qw + 1] = ws.below32[2 * qw + 2] = 0; pos = row32(ws, pos, end, qw, shift, stride, o); }
    else pos = row16(ws, pos, end, qw, shift, stride, o);
  }
  if (passes > 1) {
    u64 st4 = (h + 3) >> 2; for (u64 s = 0; s < st4; ++s) ws.sigma[s * ss + ss - 1] = 0; memset(ws.sigma + st4 * ss, 0, ss * 4);
    u32 p = 30 - mm; end = unstuff_forward(c + l1, l2, ws.fwd, 0); sig_prop(ws, end, w, h, causal, 3u << (p - 2), out, stride);
    if (passes > 2) { u64 e = unstuff_backward(c + l1, l2, l2, 0, 0, true, ws.back); mag_ref(ws, e, w, h, 1u << (p - 2), out, stride); }
  }
  return true;
}
static Ws workspace;
extern "C" {
EXPORT("c_decode") uint32_t twin_decode(uint8_t* c, uint32_t* o, uint32_t mm, uint32_t np, uint32_t l1, uint32_t l2,
  uint32_t w, uint32_t h, uint32_t s, uint32_t causal) { return decode(workspace, c, w, h, mm, np, l1, l2, causal != 0, o, s); }
#ifdef __wasm__
EXPORT("c_alloc") void* twin_alloc(size_t n) { return aligned_alloc(16, (n + 15) & ~(size_t)15); }
#endif
}
