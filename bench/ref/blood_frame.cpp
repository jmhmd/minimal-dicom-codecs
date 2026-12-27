// The native build of this decoder, with the interface of ojph_frame.cpp. It keeps its memory from frame to frame, as the WebAssembly host does.
#include <cstdint>
#include <cstdlib>
#define API extern "C" __attribute__((used, visibility("default")))
extern "C" {
uint32_t hb_decoder_size(void);
uint32_t hb_frame_info(void* state, const uint8_t* data, size_t len, uint32_t reduce, uint32_t* info, size_t words, uint32_t rgb);
uint32_t hb_frame(void* state, const uint8_t* data, size_t len, uint32_t* scratch, size_t words, uint8_t* out, size_t room);
}
API void* c_alloc(size_t n) { return aligned_alloc(64, (n + 63) & ~(size_t)63); }
API int c_frame(const uint8_t* data, uint32_t len, uint8_t* out, uint32_t room, uint32_t* info, uint32_t reduce) {
  static void* state; static uint32_t* scratch; static size_t have;
  if (!state) state = calloc(1, hb_decoder_size());
  uint32_t said[16]; if (hb_frame_info(state, data, len, reduce, said, 16, 0)) return 1;
  for (int i = 0; i < 5; ++i) info[i] = said[i];
  const size_t size = said[5], words = said[6]; if (size > room) return 2;
  if (words > have) { free(scratch); scratch = (uint32_t*)malloc(4 * words); have = words; }
  return hb_frame(state, data, len, scratch, words, out, size) ? 1 : 0;
}
