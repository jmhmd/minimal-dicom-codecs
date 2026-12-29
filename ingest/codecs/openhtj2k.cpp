// JPEG 2000 or HTJ2K to HTJ2K without going through pixels, with OpenHTJ2K. The smallest size comes first, in one quality layer, whatever the source had.
#include <exception>

#include "codec.h"
#include "transcoder.hpp"

template <class Options>
static Options wanted() {
  Options o;
  o.layers = open_htj2k::transcode_layers::merge;
  o.progression = open_htj2k::transcode_progression::rpcl;
  o.drop_profile = true;
  return o;
}

bool htj2k_from_j2k(Job& job) {
  try {
    if (open_htj2k::transcode_input_is_htj2k(job.in, job.size)) {
      open_htj2k::transcode_reorder(job.in, job.size, job.out, wanted<open_htj2k::transcode_reorder_options>());
    } else {
      auto options = wanted<open_htj2k::transcode_options>();
      options.num_threads = 1;
      open_htj2k::transcode_part1_to_htj2k(job.in, job.size, job.out, options);
    }
    return true;
  } catch (const std::exception& e) {
    return job.fail(e.what());
  }
}
