// JPEG files to JPEG XL and back, byte for byte, and JPEG XL without loss to pixels, with libjxl.
#include <jxl/decode_cxx.h>
#include <jxl/encode_cxx.h>

#include "codec.h"

// ask: whether 1:2 and 1:4 shall need only a part of the file
bool jxl_from_jpeg(Job& job) {
  JxlEncoderPtr e = JxlEncoderMake(nullptr);
  JxlEncoderFrameSettings* s = JxlEncoderFrameSettingsCreate(e.get(), nullptr);
  if (JxlEncoderUseContainer(e.get(), JXL_TRUE) || JxlEncoderStoreJPEGMetadata(e.get(), JXL_TRUE) ||
      JxlEncoderFrameSettingsSetOption(s, JXL_ENC_FRAME_SETTING_PROGRESSIVE_AC, job.ask[0] != 0))
    return job.fail("libjxl refuses its settings");
  if (JxlEncoderAddJPEGFrame(s, job.in, job.size)) return job.fail("libjxl cannot pack this JPEG file");
  JxlEncoderCloseInput(e.get());
  job.out.resize(job.size + 4096);
  uint8_t* to = job.out.data();
  size_t left = job.out.size();
  JxlEncoderStatus r;
  while ((r = JxlEncoderProcessOutput(e.get(), &to, &left)) == JXL_ENC_NEED_MORE_OUTPUT) {
    const size_t at = to - job.out.data();
    job.out.resize(2 * job.out.size());
    to = job.out.data() + at;
    left = job.out.size() - at;
  }
  if (r != JXL_ENC_SUCCESS) return job.fail(JxlEncoderGetError(e.get()) == JXL_ENC_ERR_OOM ? "out of memory" : "libjxl cannot pack this JPEG file");
  job.out.resize(to - job.out.data());
  return true;
}

bool jpeg_from_jxl(Job& job) {
  JxlDecoderPtr d = JxlDecoderMake(nullptr);
  if (JxlDecoderSubscribeEvents(d.get(), JXL_DEC_JPEG_RECONSTRUCTION | JXL_DEC_FULL_IMAGE) || JxlDecoderSetInput(d.get(), job.in, job.size))
    return job.fail("libjxl refuses its settings");
  JxlDecoderCloseInput(d.get());
  size_t used = 0;
  bool is_jpeg = false;
  for (;;) {
    switch (JxlDecoderProcessInput(d.get())) {
      case JXL_DEC_JPEG_RECONSTRUCTION: is_jpeg = true; job.out.resize(2 * job.size + 4096); break;
      case JXL_DEC_JPEG_NEED_MORE_OUTPUT: used = job.out.size() - JxlDecoderReleaseJPEGBuffer(d.get()); job.out.resize(2 * job.out.size()); break;
      case JXL_DEC_FULL_IMAGE:
        if (!is_jpeg) return job.fail("the file was not made from a JPEG file");
        job.out.resize(job.out.size() - JxlDecoderReleaseJPEGBuffer(d.get()));
        return true;
      default: return job.fail(is_jpeg ? "libjxl cannot rebuild the JPEG file" : "the file was not made from a JPEG file");
    }
    if (JxlDecoderSetJPEGBuffer(d.get(), job.out.data() + used, job.out.size() - used)) return job.fail("libjxl cannot rebuild the JPEG file");
  }
}

// ask: whether only the numbers are wanted
// say: width, height, components, bits, signed, and whether the file is of a kind that cannot be without loss or has no single meaning. There are no pixels then,
// nor for more than 16 bits, which libjxl cannot give exactly.
bool pixels_from_jxl(Job& job) {
  JxlDecoderPtr d = JxlDecoderMake(nullptr);
  if (JxlDecoderSubscribeEvents(d.get(), JXL_DEC_BASIC_INFO | JXL_DEC_FULL_IMAGE) || JxlDecoderSetKeepOrientation(d.get(), JXL_TRUE) ||
      JxlDecoderSetInput(d.get(), job.in, job.size))
    return job.fail("libjxl refuses its settings");
  JxlDecoderCloseInput(d.get());
  JxlPixelFormat format{0, JXL_TYPE_UINT8, JXL_NATIVE_ENDIAN, 0};
  for (;;) {
    switch (JxlDecoderProcessInput(d.get())) {
      case JXL_DEC_BASIC_INFO: {
        JxlBasicInfo i;
        if (JxlDecoderGetBasicInfo(d.get(), &i)) return job.fail("libjxl cannot read the header");
        const uint32_t comps = i.num_color_channels + i.num_extra_channels;
        if (too_large(i.xsize, i.ysize, comps)) return job.fail("too large");
        const bool other = !i.uses_original_profile || i.have_animation || i.orientation != JXL_ORIENT_IDENTITY || i.exponent_bits_per_sample;
        job.say[0] = i.xsize; job.say[1] = i.ysize; job.say[2] = comps; job.say[3] = i.bits_per_sample; job.say[5] = other;
        if (job.ask[0] || other || i.num_extra_channels || i.bits_per_sample > 16) return true;
        format.num_channels = comps;
        if (i.bits_per_sample > 8) format.data_type = JXL_TYPE_UINT16;
        break;
      }
      case JXL_DEC_NEED_IMAGE_OUT_BUFFER: {
        const JxlBitDepth depth{JXL_BIT_DEPTH_FROM_CODESTREAM, 0, 0};
        size_t size;
        if (JxlDecoderImageOutBufferSize(d.get(), &format, &size)) return job.fail("libjxl cannot give these pixels");
        job.out.resize(size);
        if (JxlDecoderSetImageOutBuffer(d.get(), &format, job.out.data(), size) || JxlDecoderSetImageOutBitDepth(d.get(), &depth))
          return job.fail("libjxl cannot give these pixels");
        break;
      }
      case JXL_DEC_FULL_IMAGE: return true;
      default: return job.fail("libjxl cannot decode it");
    }
  }
}
