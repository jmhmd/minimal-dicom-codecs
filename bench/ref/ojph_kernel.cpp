// OpenJPH's block decoder alone, with the C ABI the wasm harness calls. The size of this module
// is the fair comparison for Blood's: neither carries a codestream parser.
#include <cstdint>
#include <cstddef>
#include <cstdlib>
namespace ojph { namespace local {
bool ojph_decode_codeblock32(uint8_t*, uint32_t*, uint32_t, uint32_t, uint32_t, uint32_t, uint32_t, uint32_t, uint32_t, bool);
bool ojph_decode_codeblock_wasm(uint8_t*, uint32_t*, uint32_t, uint32_t, uint32_t, uint32_t, uint32_t, uint32_t, uint32_t, bool);
}}
#ifdef OJPH_SCALAR
#define DECODE ojph::local::ojph_decode_codeblock32
#else
#define DECODE ojph::local::ojph_decode_codeblock_wasm
#endif
extern "C" {
__attribute__((export_name("c_decode"))) uint32_t c_decode(uint8_t* c, uint32_t* o, uint32_t mm, uint32_t np, uint32_t l1, uint32_t l2,
  uint32_t w, uint32_t h, uint32_t s, uint32_t causal) { return DECODE(c, o, mm, np, l1, l2, w, h, s, causal != 0); }
__attribute__((export_name("c_alloc"))) void* c_alloc(size_t n) { return aligned_alloc(16, (n + 15) & ~15u); }
}
