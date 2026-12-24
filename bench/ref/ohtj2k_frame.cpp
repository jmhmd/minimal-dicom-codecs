// Whole-frame decode with OpenHTJ2K, with the interface of ojph_frame.cpp. It keeps its decoder from frame to frame, which is that
// library's way to decode many alike: rows for colour, and straight into the image for one component, where it can.
#include <cstdint>
#include <cstdlib>
#include <vector>
#include "decoder.hpp"
#include "pack.h"
#define API extern "C" __attribute__((used, visibility("default")))
API void* c_alloc(size_t n) { return aligned_alloc(64, (n + 63) & ~(size_t)63); }
static open_htj2k::openhtj2k_decoder* dec;
API int c_frame(const uint8_t* data, uint32_t len, uint8_t* out, uint32_t room, uint32_t* info, uint32_t reduce) {
  try {
    if (!dec) { dec = new open_htj2k::openhtj2k_decoder; dec->enable_single_tile_reuse(true); }
    dec->init(data, len, (uint8_t)reduce, 1); dec->parse();
    const uint32_t n = dec->get_num_component(), depth = dec->get_component_depth(0); const bool sign = dec->get_component_signedness(0);
    auto halved = [&](uint32_t v) { return (uint32_t)(((uint64_t)v + (1ull << reduce) - 1) >> reduce); };
    const uint32_t w = halved(dec->get_component_width(0)), h = halved(dec->get_component_height(0));
    info[0] = w; info[1] = h; info[2] = n; info[3] = depth; info[4] = sign;
    if ((uint64_t)w * h * n * (depth > 8 ? 2 : 1) > room || depth > 16) return 2;
    std::vector<uint32_t> ws, hs; std::vector<uint8_t> ds; std::vector<bool> ss;
    if (n == 1 && !sign) {
      open_htj2k::PlanarOutputDesc d{out, w, w, h, 1, 1 << (depth - 1), (1 << depth) - 1, 0, 0, depth > 8};
      dec->invoke_line_based_direct(&d, 1, ws, hs, ds, ss);
    } else dec->invoke_line_based_stream_reuse([&](uint32_t y, int32_t* const* rows, uint16_t) { pack_image_row(rows, n, w, depth, sign, y, out); }, ws, hs, ds, ss);
    return 0;
  } catch (...) { delete dec; dec = nullptr; return 1; }
}
