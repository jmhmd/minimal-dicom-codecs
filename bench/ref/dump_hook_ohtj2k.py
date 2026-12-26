"""Insert a code-block dump hook into a *copy* of OpenHTJ2K's ht_block_decoding.cpp.

usage: dump_hook_ohtj2k.py path/to/ht_block_decoding.cpp

With HB_DUMP=FILE set, the patched decoder writes the records of dump_hook.py, but with zeros for samples: `native fill` puts OpenJPH's there.
"""
import sys

path = sys.argv[1]
src = open(path).read()
HOOK = '''
#include <cstdio>
#include <cstdlib>
static void hb_dump(const uint8_t *c, unsigned w, unsigned h, unsigned mm, unsigned np, unsigned l1, unsigned l2, bool causal) {
  static FILE *f = getenv("HB_DUMP") ? fopen(getenv("HB_DUMP"), "wb") : nullptr;
  if (!f) return;
  const unsigned hd[8] = {w, h, mm, np, l1, l2, causal, 1};
  static const unsigned none[4096] = {0};
  fwrite(hd, 4, 8, f);
  fwrite(c, 1, l1 + l2, f);
  fwrite(none, 1, (4 - ((l1 + l2) & 3)) & 3, f);
  fwrite(none, 4, w * h, f);
  fflush(f);
}
struct ht_dec_setup {'''
OLD = '''  su.Pcup = static_cast<int32_t>(su.Lcup - su.Scup);
  su.ok   = true;
'''
NEW = OLD + '''  hb_dump(Dcup, block->size.x, block->size.y, su.S_blk, su.num_ht_passes, su.Lcup, su.Lref, (block->Cmodes & CAUSAL) != 0);
'''
if "hb_dump" not in src:
    assert src.count("\nstruct ht_dec_setup {") == 1 and src.count(OLD) == 1, "OpenHTJ2K source moved"
    open(path, "w").write(src.replace("\nstruct ht_dec_setup {", HOOK).replace(OLD, NEW))
