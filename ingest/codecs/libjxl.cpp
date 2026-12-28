// JPEG files to JPEG XL and back, byte for byte, with libjxl.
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
