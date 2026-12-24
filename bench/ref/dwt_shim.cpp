// OpenJPH's reversible 5/3 synthesis for one level, driven line by line as ojph_resolution.cpp does.
// Source lines need one free element on each side, as in OpenJPH's own line buffers.
#include <cstdint>
#include <cstddef>
#include <cstdlib>
#include "ojph_mem.h"
#include "ojph_params.h"
#define private public
#include "ojph_params_local.h"
#undef private
#include "ojph_transform.h"
#include "ojph_transform_local.h"
#ifdef __wasm__
#define EXPORT(n) __attribute__((export_name(n)))
#define VERT wasm_rev_vert_step
#define HORZ wasm_rev_horz_syn
#else
#define EXPORT(n)
#define VERT gen_rev_vert_step
#define HORZ gen_rev_horz_syn
#endif
using namespace ojph; using namespace ojph::local;
extern "C" {
EXPORT("c_inverse53") uint32_t ojph_inverse53(int32_t* ll, int32_t* hl, int32_t* lh, int32_t* hh, uint32_t bs,
                                              uint32_t w, uint32_t h, int32_t* out, uint32_t stride) {
  static param_atk atk; atk.init_rev53();
  const lifting_step *s0 = atk.get_step(0), *s1 = atk.get_step(1);
  line_buf l, g, d, a, b, c;
  auto set = [](line_buf& x, int32_t* p, uint32_t n) { x.wrap(p, n, 1); };
  uint32_t nl = (w + 1) >> 1, rows = (h + 1) >> 1, high = h >> 1;
  for (uint32_t k = 0; k < rows; ++k) {
    int32_t* r = out + (size_t)2 * k * stride;
    set(l, ll + (size_t)k * bs, nl); set(g, hl + (size_t)k * bs, nl); set(d, r, w); HORZ(&atk, &d, &l, &g, w, true);
    if (k < high) { set(l, lh + (size_t)k * bs, nl); set(g, hh + (size_t)k * bs, nl); set(d, r + stride, w); HORZ(&atk, &d, &l, &g, w, true); }
    if (!high) break;
    int32_t* below = k < high ? r + stride : r - stride; int32_t* above = k ? r - stride : below;
    set(a, above, w); set(b, below, w); set(c, r, w); VERT(s0, &a, &b, &c, w, true);
    if (k) { set(a, r - 2 * stride, w); set(b, r, w); set(c, r - stride, w); VERT(s1, &a, &b, &c, w, true); }
  }
  if (h == 2 * high) { int32_t* r = out + (size_t)(h - 1) * stride; set(a, r - stride, w); set(c, r, w); VERT(s1, &a, &a, &c, w, true); }
  return 0;
}
#ifdef __wasm__
EXPORT("c_alloc") void* dwt_alloc(size_t n) { return aligned_alloc(16, (n + 15) & ~(size_t)15); }
#endif
}
