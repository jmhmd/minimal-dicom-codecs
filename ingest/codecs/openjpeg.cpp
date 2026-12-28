// JPEG 2000 to pixels, with OpenJPEG.
#include <algorithm>
#include <cstring>
#include <memory>

#include <openjpeg.h>

#include "codec.h"

namespace {
struct Source {
  const uint8_t* data;
  size_t size, at;
};
OPJ_SIZE_T read(void* to, OPJ_SIZE_T n, void* user) {
  Source& s = *static_cast<Source*>(user);
  n = std::min(n, s.size - s.at);
  if (!n) return static_cast<OPJ_SIZE_T>(-1);
  memcpy(to, s.data + s.at, n);
  s.at += n;
  return n;
}
OPJ_BOOL seek(OPJ_OFF_T to, void* user) {
  Source& s = *static_cast<Source*>(user);
  if (to < 0 || static_cast<uint64_t>(to) > s.size) return OPJ_FALSE;
  s.at = static_cast<size_t>(to);
  return OPJ_TRUE;
}
OPJ_OFF_T skip(OPJ_OFF_T n, void* user) { return seek(static_cast<OPJ_OFF_T>(static_cast<Source*>(user)->at) + n, user) ? n : -1; }

template <auto destroy>
struct Destroy {
  template <class T>
  void operator()(T* p) const { destroy(p); }
};
template <class T, auto destroy>
using Owned = std::unique_ptr<T, Destroy<destroy>>;

template <class T>
void write(std::vector<uint8_t>& out, const opj_image_t& image, uint32_t w, uint32_t h) {
  const uint32_t comps = image.numcomps;
  for (uint32_t i = 0; i < comps; i++) {
    const opj_image_comp_t& c = image.comps[i];
    T* to = reinterpret_cast<T*>(out.data()) + i;
    for (uint32_t y = 0; y < h; y++)
      for (uint32_t x = 0; x < w; x++, to += comps) *to = static_cast<T>(c.data[size_t(y / c.dy) * c.w + x / c.dx]);
  }
}
void keep(const char* message, void* error) {
  std::string& e = *static_cast<std::string*>(error);
  if (e.empty()) e.assign(message, std::min(strcspn(message, "\n"), size_t(200)));
}
}  // namespace

// say: width, height, components, bits, signed. Colour of half the width or height is repeated, as the decoder here does.
bool pixels_from_j2k(Job& job) {
  Source source{job.in, job.size, 0};
  Owned<opj_stream_t, opj_stream_destroy> stream(opj_stream_create(std::min(job.size + 1, size_t(1) << 20), OPJ_TRUE));
  Owned<opj_codec_t, opj_destroy_codec> codec(opj_create_decompress(OPJ_CODEC_J2K));
  if (!stream || !codec) return job.fail("out of memory");
  opj_stream_set_read_function(stream.get(), read);
  opj_stream_set_seek_function(stream.get(), seek);
  opj_stream_set_skip_function(stream.get(), skip);
  opj_stream_set_user_data(stream.get(), &source, nullptr);
  opj_stream_set_user_data_length(stream.get(), job.size);
  opj_set_error_handler(codec.get(), keep, &job.error);
  opj_dparameters_t options;
  opj_set_default_decoder_parameters(&options);
  opj_image_t* made = nullptr;
  const bool opened = opj_setup_decoder(codec.get(), &options) && opj_decoder_set_strict_mode(codec.get(), OPJ_TRUE) &&
                      opj_read_header(stream.get(), codec.get(), &made);
  Owned<opj_image_t, opj_image_destroy> image(made);
  if (!opened) return job.error.empty() ? job.fail("OpenJPEG cannot read the header") : false;
  const uint32_t w = image->x1 - image->x0, h = image->y1 - image->y0, comps = image->numcomps;
  if (too_large(w, h, comps) || comps > 4 || image->x0 || image->y0) return job.fail("too large");
  if (!opj_decode(codec.get(), stream.get(), image.get()) || !opj_end_decompress(codec.get(), stream.get()))
    return job.error.empty() ? job.fail("OpenJPEG cannot decode it") : false;
  uint32_t bits = 0;
  for (uint32_t i = 0; i < comps; i++) {
    const opj_image_comp_t& c = image->comps[i];
    const bool whole = c.data && c.dx && c.dy && c.w >= (w + c.dx - 1) / c.dx && c.h >= (h + c.dy - 1) / c.dy;
    if (!whole || c.sgnd != image->comps[0].sgnd) return job.fail("the components differ too much");
    bits = std::max(bits, c.prec);
  }
  job.out.resize(size_t(w) * h * comps * bytes_for(bits));
  if (bits > 16) write<int32_t>(job.out, *image, w, h);
  else if (bits > 8) write<int16_t>(job.out, *image, w, h);
  else write<int8_t>(job.out, *image, w, h);
  job.say[0] = w; job.say[1] = h; job.say[2] = comps; job.say[3] = bits; job.say[4] = image->comps[0].sgnd;
  job.error.clear();
  return true;
}
