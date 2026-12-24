"""Insert a code-block dump hook into a *copy* of OpenJPH's ojph_codeblock.cpp.

usage: dump_hook.py path/to/ojph_codeblock.cpp

With HB_DUMP=FILE set, the patched library writes one record per decoded 32-bit code block:
  u32 x8: width, height, missing_msbs, num_passes, len1, len2, stripe_causal, ok
  bytes : coded data (len1 + len2), zero-padded to a multiple of 4
  u32   : width * height samples, exactly as OpenJPH's scalar decoder produced them
"""
import sys

path = sys.argv[1]
src = open(path).read()
HOOK = '''
#include <cstdio>
#include <cstdlib>
static void hb_dump(const unsigned char* c, const unsigned* d, unsigned mm, unsigned np,
                    unsigned l1, unsigned l2, unsigned w, unsigned h, unsigned st, bool sc, bool ok)
{
  static FILE* f = getenv("HB_DUMP") ? fopen(getenv("HB_DUMP"), "wb") : NULL;
  if (!f) return;
  unsigned hd[8] = {w, h, mm, np, l1, l2, sc ? 1u : 0u, ok ? 1u : 0u};
  fwrite(hd, 4, 8, f);
  fwrite(c, 1, l1 + l2, f);
  static const char z[4] = {0};
  fwrite(z, 1, (4 - ((l1 + l2) & 3)) & 3, f);
  for (unsigned y = 0; y < h; ++y) fwrite(d + y * st, 4, w, f);
  fflush(f);
}
namespace ojph {'''
OLD = '''            cb_size.w, cb_size.h, stride, stripe_causal);
        }
        else
        {
          assert(precision == BUF64);'''
NEW = '''            cb_size.w, cb_size.h, stride, stripe_causal);
          hb_dump(coded_cb->next_coded->buf + coded_cb_header::prefix_buf_size,
            buf32, coded_cb->missing_msbs, coded_cb->num_passes,
            coded_cb->pass_length[0], coded_cb->pass_length[1],
            cb_size.w, cb_size.h, stride, stripe_causal, result);
        }
        else
        {
          assert(precision == BUF64);'''
if "hb_dump" not in src:
    assert src.count("\nnamespace ojph {") == 1 and src.count(OLD) == 1, "OpenJPH source moved"
    src = src.replace("\nnamespace ojph {", HOOK, 1).replace(OLD, NEW)
    open(path, "w").write(src)
