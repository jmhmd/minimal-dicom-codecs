// Whole-frame decode with OpenJPH, the way its JavaScript wrappers use it: interleaved samples of 8, 16 or 32 bits.
// The other wrappers for whole frames, here and in rivals/, have the same interface.
#include <cstdint>
#include <cstdlib>
#include <vector>
#include "ojph_arch.h"
#include "ojph_codestream.h"
#include "ojph_file.h"
#include "ojph_mem.h"
#include "ojph_params.h"
#include "pack.h"
#define API extern "C" __attribute__((used, visibility("default")))
API void* c_alloc(size_t n) { return aligned_alloc(64, (n + 63) & ~(size_t)63); }
// Decodes at the full size, or with width and height halved `reduce` times. Subsampled components are repeated to the size of the first.
// info: width, height, components, depth, signed. Returns 0, or 1 on an error, 2 if `out` is too small.
API int c_frame(const uint8_t* data, uint32_t len, uint8_t* out, uint32_t room, uint32_t* info, uint32_t reduce) {
  try {
    ojph::mem_infile file; file.open(data, len);
    ojph::codestream cs; cs.read_headers(&file);
    if (reduce) cs.restrict_input_resolution(reduce, reduce);
    ojph::param_siz siz = cs.access_siz();
    const uint32_t w = siz.get_recon_width(0), h = siz.get_recon_height(0), n = siz.get_num_components();
    const uint32_t depth = siz.get_bit_depth(0); bool sign = siz.is_signed(0);
    info[0] = w; info[1] = h; info[2] = n; info[3] = depth; info[4] = sign;
    // OpenJPH hands out unsigned samples above 2^31 as negative ones. At smaller sizes the wavelet makes those out of dark edges, too.
    sign = sign || (depth == 32 && !reduce);
    if ((uint64_t)w * h * n * (depth > 16 ? 4 : depth > 8 ? 2 : 1) > room || depth > 32) return 2;
    std::vector<const int32_t*> rows(n);
    bool alike = true; for (uint32_t c = 1; c < n; ++c) alike = alike && siz.get_recon_width(c) == w && siz.get_recon_height(c) == h;
    cs.set_planar(!alike); cs.create();
    if (!alike) {
      std::vector<std::vector<int32_t>> full(n);
      for (uint32_t c = 0; c < n; ++c) {
        const ojph::point by = siz.get_downsampling(c); const uint32_t lines = siz.get_recon_height(c); full[c].resize((size_t)w * h);
        for (uint32_t l = 0; l < lines; ++l) {
          uint32_t k; const int32_t* p = cs.pull(k)->i32;
          for (uint32_t y = l * by.y; y < h && y < (l + 1) * by.y; ++y) for (uint32_t x = 0; x < w; ++x) full[c][(size_t)y * w + x] = p[x / by.x];
        }
      }
      for (uint32_t y = 0; y < h; ++y) { for (uint32_t c = 0; c < n; ++c) rows[c] = &full[c][(size_t)y * w]; pack_image_row(rows.data(), n, w, depth, sign, y, out); }
      cs.close(); return 0;
    }
    // A line is only valid until the next one of its component.
    for (uint32_t y = 0; y < h; ++y) {
      for (uint32_t k = 0; k < n; ++k) { uint32_t c; const int32_t* p = cs.pull(c)->i32; rows[c] = p; }
      pack_image_row(rows.data(), n, w, depth, sign, y, out);
    }
    cs.close(); return 0;
  } catch (...) { return 1; }
}
