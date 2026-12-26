// OpenHTJ2K's converter from JPEG 2000 to HTJ2K for a Worker: put the file at input(length), call convert(), and read that many bytes at output().
#include <cstdint>
#include <exception>
#include <vector>

#include "transcoder.hpp"

static std::vector<uint8_t> in, out;

extern "C" {
uint8_t *input(size_t length) {
  in.assign(length + 16, 0);
  return in.data();
}
int convert(void) {
  open_htj2k::transcode_options options;
  options.input_padded = true;
  options.num_threads = 1;
  try {
    out.clear();
    open_htj2k::transcode_part1_to_htj2k(in.data(), in.size() - 16, out, options);
    return static_cast<int>(out.size());
  } catch (const std::exception &) {
    return -1;
  }
}
uint8_t *output(void) { return out.data(); }
}
