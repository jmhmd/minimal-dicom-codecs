// OpenHTJ2K's block decoder on its fastest path: samples come out dequantised to integers.
// The block object borrows the coded bytes, as its own codestream reader does.
#include <cstdint>
#include <cstddef>
#include <cstdlib>
#include <cstring>
#include <vector>
#include <memory>
#include <string>
#include <mutex>
#include <functional>
#include <atomic>
#include <cmath>
#include <algorithm>
#define private public
#include "coding_units.hpp"
#undef private
#include "ht_block_decoding.hpp"
#ifdef __wasm__
#define EXPORT(n) __attribute__((export_name(n)))
#else
#define EXPORT(n)
#endif
namespace open_htj2k { bool htj2k_decode(j2k_codeblock* block, const uint8_t ROIshift); }
using namespace open_htj2k;
static int32_t samples[1032 * 1032 / 4 + 65536];
static uint8_t states[(1024 + 10) * 1034 / 4 + 65536];
extern "C" {
// `o` receives two's-complement integers with the uncoded planes removed.
EXPORT("c_decode") uint32_t oh_decode(uint8_t* c, uint32_t* o, uint32_t mm, uint32_t np, uint32_t l1, uint32_t l2,
                                      uint32_t w, uint32_t h, uint32_t s, uint32_t causal) {
  j2k_codeblock b(0, 0, (uint8_t)(mm + (np > 1 ? 2 : 1)), 0, 1, 1.0f, s, reinterpret_cast<sprec_t*>(o), 0, 1,
                  (uint8_t)(0x40 | (causal ? 8 : 0)), element_siz(0, 0), element_siz(w, h), element_siz(w, h));
  b.compressed_data = c; b.current_address = c; b.compressed_is_pooled = true;
  b.length = l1 + l2; b.num_passes = (uint8_t)(l2 ? np : 1); b.num_ZBP = (uint8_t)mm;
  b.pass_length_count = l2 ? 2 : 1; b.pass_length[0] = l1; b.pass_length[1] = l2;
  b.dequant_i32 = true; b.sample_buf = samples; b.block_states = states;
  if (np > 1) memset(states, 0, b.blkstate_stride * (h + 3));
  return htj2k_decode(&b, 0);
}
EXPORT("c_alloc") void* oh_alloc(size_t n) { return aligned_alloc(16, (n + 15) & ~(size_t)15); }
}
