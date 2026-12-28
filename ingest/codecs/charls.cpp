// JPEG-LS to pixels, with CharLS.
#include <charls/charls.h>

#include "codec.h"

template <class T>
static std::vector<uint8_t> next_to_each_other(const std::vector<uint8_t>& planes, size_t pixels, uint32_t comps) {
  std::vector<uint8_t> out(planes.size());
  const T* from = reinterpret_cast<const T*>(planes.data());
  T* to = reinterpret_cast<T*>(out.data());
  for (uint32_t c = 0; c < comps; c++)
    for (size_t i = 0; i < pixels; i++) to[i * comps + c] = *from++;
  return out;
}

// say: width, height, components, bits
bool pixels_from_jpegls(Job& job) {
  try {
    charls::jpegls_decoder d;
    d.source(job.in, job.size);
    d.read_header();
    const charls::frame_info& f = d.frame_info();
    const uint32_t comps = f.component_count, bits = f.bits_per_sample;
    if (too_large(f.width, f.height, comps) || comps > 4) return job.fail("too large");
    job.out.resize(size_t(f.width) * f.height * comps * bytes_for(bits));
    d.decode(job.out);
    if (comps > 1 && d.interleave_mode() == charls::interleave_mode::none) {
      const size_t pixels = size_t(f.width) * f.height;
      job.out = bits > 8 ? next_to_each_other<uint16_t>(job.out, pixels, comps) : next_to_each_other<uint8_t>(job.out, pixels, comps);
    }
    job.say[0] = f.width; job.say[1] = f.height; job.say[2] = comps; job.say[3] = bits;
    return true;
  } catch (const std::exception& e) {
    return job.fail(e.what());
  }
}
