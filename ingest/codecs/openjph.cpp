// Pixels to HTJ2K without loss, with OpenJPH. What the decoder here and DICOM's "HTJ2K Lossless RPCL" want is fixed; the caller says what the pixels are.
#include <exception>

#include "codec.h"
#include "ojph_codestream.h"
#include "ojph_file.h"
#include "ojph_mem.h"
#include "ojph_params.h"

using namespace ojph;

template <class T>
static void take(line_buf* line, const uint8_t* row, uint32_t first, uint32_t width, uint32_t step) {
  const T* p = reinterpret_cast<const T*>(row) + first;
  for (uint32_t i = 0; i < width; i++) line->i32[i] = static_cast<si32>(p[i * step]);
}

// ask: width, height, components, bits, signed, whether to use the colour transform, wavelet levels
bool htj2k_from_pixels(Job& job) {
  const auto [w, h, comps, bits, is_signed, transform, levels, _] = job.ask;
  const uint32_t bytes = bytes_for(bits);
  if (too_large(w, h, comps) || comps > 4 || !bits || bits > 32 || levels > 32 || job.size != size_t(w) * h * comps * bytes) return job.fail("wrong size");
  try {
    codestream c;
    param_siz siz = c.access_siz();
    siz.set_image_extent(point(w, h));
    siz.set_num_components(comps);
    for (uint32_t i = 0; i < comps; i++) siz.set_component(i, point(1, 1), bits, is_signed);
    param_cod cod = c.access_cod();
    cod.set_num_decomposition(levels);
    cod.set_block_dims(64, 64);
    cod.set_progression_order("RPCL");
    cod.set_color_transform(transform);
    cod.set_reversible(true);
    c.set_planar(false);
    c.set_tilepart_divisions(true, false);
    c.request_tlm_marker(true);
    mem_outfile out;
    out.open(job.size / 2 + 65536);
    c.write_headers(&out);
    ui32 i;
    line_buf* line = c.exchange(nullptr, i);
    for (uint32_t y = 0; y < h; y++) {
      const uint8_t* row = job.in + size_t(y) * w * comps * bytes;
      for (uint32_t n = 0; n < comps; n++) {
        if (bytes == 1) is_signed ? take<int8_t>(line, row, i, w, comps) : take<uint8_t>(line, row, i, w, comps);
        else if (bytes == 2) is_signed ? take<int16_t>(line, row, i, w, comps) : take<uint16_t>(line, row, i, w, comps);
        else take<int32_t>(line, row, i, w, comps);
        line = c.exchange(line, i);
      }
    }
    c.flush();
    job.out.assign(out.get_data(), out.get_data() + out.get_used_size());
    c.close();
    return true;
  } catch (const std::exception& e) {
    return job.fail(e.what());
  }
}
