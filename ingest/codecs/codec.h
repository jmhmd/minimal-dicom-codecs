// What all codecs here look like: bytes and a few numbers in, bytes and a few numbers out. wasm.cpp and node.cpp hand them to JavaScript.
#pragma once
#include <cstddef>
#include <cstdint>
#include <string>
#include <vector>

struct Job {
  const uint8_t* in;
  size_t size;
  uint32_t ask[8];
  std::vector<uint8_t> out;
  uint32_t say[8] = {};
  std::string error;  // why it failed

  bool fail(const char* why) {
    error = why;
    return false;
  }
};

using Codec = bool(Job&);

// Pixels lie in rows from top to bottom, with the samples of a pixel next to each other: 1 byte each for up to 8 bits, 2 for up to 16, else 4.
constexpr uint32_t bytes_for(uint32_t bits) { return bits > 16 ? 4 : bits > 8 ? 2 : 1; }

// No decoder may be made to fill more memory than the decoders of this repository take samples for.
constexpr uint64_t MOST_SAMPLES = 1ull << 27;
constexpr bool too_large(uint64_t w, uint64_t h, uint64_t components) { return !w || !h || w > 65535 || h > 65535 || w * h * components > 3 * MOST_SAMPLES; }
