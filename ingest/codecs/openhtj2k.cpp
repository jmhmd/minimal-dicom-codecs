// JPEG 2000 to HTJ2K without going through pixels, with OpenHTJ2K. The smallest size comes first, whatever order the source had.
#include <exception>

#include "codec.h"
#include "transcoder.hpp"

bool htj2k_from_j2k(Job& job) {
  open_htj2k::transcode_options options;
  options.num_threads = 1;
  options.progression = open_htj2k::transcode_progression::rpcl;
  options.drop_profile = true;
  try {
    open_htj2k::transcode_part1_to_htj2k(job.in, job.size, job.out, options);
    return true;
  } catch (const std::exception& e) {
    return job.fail(e.what());
  }
}
