// The codecs of one library as a WebAssembly module, for ingest/src/codecs.mjs: write the input to input(size) and the numbers to numbers(), then call
// a codec by its name. It returns the size of what lies at output(), with new numbers at numbers(). If it returns -1, the reason lies there, as text.
#include <new>

#include "codec.h"

#define EXPORT(name) extern "C" __attribute__((export_name(#name)))

static std::vector<uint8_t> in;
static uint32_t numbers_[8];
static Job job;

EXPORT(input) uint8_t* input(size_t size) {
  in.resize(size);
  return in.data();
}
EXPORT(numbers) uint32_t* numbers() { return numbers_; }
EXPORT(output) const uint8_t* output() { return job.out.data(); }

static int32_t run(Codec codec) {
  job = Job{in.data(), in.size()};
  std::copy_n(numbers_, 8, job.ask);
  const bool done = codec(job);
  if (!done) job.out.assign(job.error.begin(), job.error.end());
  std::copy_n(done ? job.say : std::begin({uint32_t(job.out.size()), 0u, 0u, 0u, 0u, 0u, 0u, 0u}), 8, numbers_);
  return done ? int32_t(job.out.size()) : -1;
}

#define CODEC(name) \
  bool name(Job&);  \
  EXPORT(name) int32_t name##_() { return run(name); }
CODECS
