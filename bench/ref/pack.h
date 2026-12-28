// For the wrappers around decoders that give rows of 32-bit samples: packs them as interleaved ones of 8, 16 or 32 bits, clamped
// to their range. With vectors for one and three components of up to 16 bits, so that no decoder loses time here that its users could save.
#pragma once
#include <algorithm>
#include <cstddef>
#include <cstdint>
#ifdef __wasm_simd128__
#include <wasm_simd128.h>
#endif

struct Range {
  int32_t lo, hi;
  Range(uint32_t depth, bool sign) : lo(sign ? (int32_t)-(1ll << (depth - 1)) : 0), hi((int32_t)std::min((1ll << (sign ? depth - 1 : depth)) - 1, (long long)INT32_MAX)) {}
};

template <class T> static void pack_row(const int32_t* const* rows, uint32_t n, uint32_t w, Range r, T* __restrict out) {
  const int32_t lo = r.lo, hi = r.hi;
  uint32_t x = 0;
  if (n == 1) {
    const int32_t* __restrict a = rows[0];
    for (; x < w; ++x) out[x] = (T)std::min(std::max(a[x], lo), hi);
    return;
  }
  if (n == 3) {
    const int32_t *__restrict a = rows[0], *__restrict b = rows[1], *__restrict c = rows[2];
#ifdef __wasm_simd128__
    const v128_t l = wasm_i32x4_splat(lo), h = wasm_i32x4_splat(hi);
    auto eight = [&](const int32_t* p) {
      const v128_t u = wasm_i32x4_min(wasm_i32x4_max(wasm_v128_load(p), l), h), v = wasm_i32x4_min(wasm_i32x4_max(wasm_v128_load(p + 4), l), h);
      return wasm_i16x8_shuffle(u, v, 0, 2, 4, 6, 8, 10, 12, 14);
    };
    for (; x + 8 <= w; x += 8) {
      const v128_t p = eight(a + x), q = eight(b + x), s = eight(c + x);
      if constexpr (sizeof(T) == 2) {
        T* o = out + 3 * (size_t)x;
        wasm_v128_store(o, wasm_i16x8_shuffle(wasm_i16x8_shuffle(p, q, 0, 8, 0, 1, 9, 0, 2, 10), s, 0, 1, 8, 3, 4, 9, 6, 7));
        wasm_v128_store(o + 8, wasm_i16x8_shuffle(wasm_i16x8_shuffle(p, q, 0, 3, 11, 0, 4, 12, 0, 5), s, 10, 1, 2, 11, 4, 5, 12, 7));
        wasm_v128_store(o + 16, wasm_i16x8_shuffle(wasm_i16x8_shuffle(p, q, 13, 0, 6, 14, 0, 7, 15, 0), s, 0, 13, 2, 3, 14, 5, 6, 15));
      } else {
        T* o = out + 3 * (size_t)x;
        const v128_t pq = wasm_i8x16_shuffle(p, q, 0, 2, 4, 6, 8, 10, 12, 14, 16, 18, 20, 22, 24, 26, 28, 30);
        wasm_v128_store(o, wasm_i8x16_shuffle(pq, s, 0, 8, 16, 1, 9, 18, 2, 10, 20, 3, 11, 22, 4, 12, 24, 5));
        wasm_v128_store64_lane(o + 16, wasm_i8x16_shuffle(pq, s, 13, 26, 6, 14, 28, 7, 15, 30, 0, 0, 0, 0, 0, 0, 0, 0), 0);
      }
    }
#endif
    for (; x < w; ++x) {
      out[3 * (size_t)x] = (T)std::min(std::max(a[x], lo), hi);
      out[3 * (size_t)x + 1] = (T)std::min(std::max(b[x], lo), hi);
      out[3 * (size_t)x + 2] = (T)std::min(std::max(c[x], lo), hi);
    }
    return;
  }
  for (; x < w; ++x) for (uint32_t c = 0; c < n; ++c) out[(size_t)x * n + c] = (T)std::min(std::max(rows[c][x], lo), hi);
}

// More than 16 bits are rare, so they get neither vectors nor a copy in each caller, which would only make modules larger.
__attribute__((noinline)) static void pack_deep_row(const int32_t* const* rows, uint32_t n, uint32_t w, Range r, int32_t* out) {
  for (uint32_t x = 0; x < w; ++x) for (uint32_t c = 0; c < n; ++c) *out++ = std::min(std::max(rows[c][x], r.lo), r.hi);
}

// Row `y` of an image whose rows follow each other in `out`.
static inline void pack_image_row(const int32_t* const* rows, uint32_t n, uint32_t w, uint32_t depth, bool sign, uint32_t y, uint8_t* out) {
  const size_t at = (size_t)y * w * n;
  if (depth > 16) pack_deep_row(rows, n, w, Range(depth, sign), (int32_t*)out + at);
  else if (depth > 8) pack_row(rows, n, w, Range(depth, sign), (uint16_t*)out + at);
  else pack_row(rows, n, w, Range(depth, sign), out + at);
}
