// JPEG files without loss, and those of 12 bits, to pixels, with libjpeg-turbo.
#include <csetjmp>
#include <cstdio>

#include <jerror.h>
#include <jpeglib.h>

#include "codec.h"

namespace {
struct Errors {
  jpeg_error_mgr mgr;
  jmp_buf out;
  char why[JMSG_LENGTH_MAX];
};
void stop(j_common_ptr c) {
  Errors* e = reinterpret_cast<Errors*>(c->err);
  c->err->format_message(c, e->why);
  longjmp(e->out, 1);
}
// Damaged data only brings warnings, and grey where the rest of the picture should be. Three of them are about nothing that matters.
void message(j_common_ptr c, int level) {
  const int code = c->err->msg_code;
  if (level < 0 && code != JWRN_NOT_SEQUENTIAL && code != JWRN_ADOBE_XFORM && code != JWRN_JFIF_MAJOR) stop(c);
}
}  // namespace

// say: width, height, components, bits
bool pixels_from_jpeg(Job& job) {
  jpeg_decompress_struct c;
  Errors errors;
  c.err = jpeg_std_error(&errors.mgr);
  errors.mgr.error_exit = stop;
  errors.mgr.emit_message = message;
  if (setjmp(errors.out)) {
    jpeg_destroy_decompress(&c);
    return job.fail(errors.why);
  }
  jpeg_create_decompress(&c);
  jpeg_mem_src(&c, job.in, job.size);
  jpeg_read_header(&c, TRUE);
  c.out_color_space = c.jpeg_color_space;  // samples as they are, whatever they mean
  const uint32_t w = c.image_width, h = c.image_height, comps = c.num_components, bits = c.data_precision;
  if (too_large(w, h, comps) || comps > 4) {
    jpeg_destroy_decompress(&c);
    return job.fail("too large");
  }
  jpeg_start_decompress(&c);
  const size_t row = size_t(w) * comps * bytes_for(bits);
  job.out.resize(row * h);
  while (c.output_scanline < h) {
    uint8_t* to = job.out.data() + row * c.output_scanline;
    if (bits <= 8) jpeg_read_scanlines(&c, reinterpret_cast<JSAMPARRAY>(&to), 1);
    else if (bits <= 12) jpeg12_read_scanlines(&c, reinterpret_cast<J12SAMPARRAY>(&to), 1);
    else jpeg16_read_scanlines(&c, reinterpret_cast<J16SAMPARRAY>(&to), 1);
  }
  jpeg_finish_decompress(&c);
  jpeg_destroy_decompress(&c);
  job.say[0] = w; job.say[1] = h; job.say[2] = comps; job.say[3] = bits;
  return true;
}
