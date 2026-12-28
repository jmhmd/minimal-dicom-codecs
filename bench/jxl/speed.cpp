// Native times for bench/jxl/compare.mjs, all in one thread: this repo's JPEG XL and HTJ2K decoders, libjxl, jxl-rs, jxl-oxide, OpenJPH and libjpeg-turbo.
//   speed ROUNDS NAME...    pictures of build/jxl/corpus. One JSON line for each decoder, form and size: the median over rounds, in ms for a picture
// A round decodes all pictures one after another, as an application would. The same one again and again would suit the processor's branch prediction too well.
#include <algorithm>
#include <chrono>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <dlfcn.h>
#include <fstream>
#include <functional>
#include <string>
#include <vector>
#include <jpeglib.h>
#include <jxl/decode.h>

extern "C" {
uint32_t jb_decoder_size();
uint32_t jb_frame_info(void*, const uint8_t*, size_t, uint32_t, uint32_t*, size_t);
uint32_t jb_frame(void*, const uint8_t*, size_t, int16_t*, size_t, uint8_t*, size_t);
}
typedef std::vector<uint8_t> Bytes;
typedef int (*Frame)(const uint8_t* data, uint32_t len, uint8_t* out, uint32_t room, uint32_t* info, uint32_t reduce);

static void need(bool ok, const std::string& what) { if (!ok) { fprintf(stderr, "%s\n", what.c_str()); exit(1); } }
// Some decoders read a little past the end.
struct File { Bytes bytes; size_t size; };
static File read(const std::string& p) {
  std::ifstream f(p, std::ios::binary); Bytes b(std::istreambuf_iterator<char>(f), {}); need(b.size() > 0, p + ": cannot read it");
  size_t n = b.size(); b.resize(n + 64); return {b, n};
}
static File codestream(const File& f) {
  const Bytes& b = f.bytes; Bytes out;
  for (size_t p = 0; p + 8 <= f.size;) {
    size_t n = size_t(b[p]) << 24 | b[p + 1] << 16 | b[p + 2] << 8 | b[p + 3]; std::string kind(b.begin() + p + 4, b.begin() + p + 8);
    if (n == 0) n = f.size - p;
    if (kind == "jxlc" || kind == "jxlp") out.insert(out.end(), b.begin() + p + (kind == "jxlp" ? 12 : 8), b.begin() + p + n);
    p += n;
  }
  size_t n = out.size(); out.resize(n + 64); return {out, n};
}

static Bytes room(4096 * 4096 * 3);
static std::vector<int16_t> scratch;
static Bytes space(jb_decoder_size() + 16);
static void* state = (void*)((uintptr_t(space.data()) + 15) & ~uintptr_t(15));

static bool blood(const File& f, int reduce) {
  uint32_t info[10]; if (jb_frame_info(state, f.bytes.data(), f.size, reduce, info, 10)) return false;
  if (scratch.size() < info[5]) scratch.resize(info[5]);
  return !jb_frame(state, f.bytes.data(), f.size, scratch.data(), info[5], room.data(), info[4]);
}
// libjxl has no smaller sizes. What comes closest to 1:8 is its first preview, at full size.
static bool libjxl(const File& f, int reduce) {
  static JxlDecoder* d = JxlDecoderCreate(nullptr); JxlPixelFormat p = {3, JXL_TYPE_UINT8, JXL_NATIVE_ENDIAN, 0};
  JxlDecoderReset(d); JxlDecoderSetKeepOrientation(d, JXL_TRUE); JxlDecoderSubscribeEvents(d, JXL_DEC_FULL_IMAGE | (reduce ? JXL_DEC_FRAME_PROGRESSION : 0));
  if (reduce) JxlDecoderSetProgressiveDetail(d, kDC);
  JxlDecoderSetInput(d, f.bytes.data(), f.size); JxlDecoderCloseInput(d);
  for (;;) {
    JxlDecoderStatus s = JxlDecoderProcessInput(d);
    if (s == JXL_DEC_NEED_IMAGE_OUT_BUFFER) JxlDecoderSetImageOutBuffer(d, &p, room.data(), room.size());
    else if (s == JXL_DEC_FRAME_PROGRESSION) return JxlDecoderFlushImage(d) == JXL_DEC_SUCCESS;
    else return s == JXL_DEC_FULL_IMAGE;
  }
}
static bool turbo(const File& f, int reduce) {
  jpeg_decompress_struct c; jpeg_error_mgr e; c.err = jpeg_std_error(&e); jpeg_create_decompress(&c); jpeg_mem_src(&c, f.bytes.data(), f.size); jpeg_read_header(&c, TRUE);
  c.scale_num = 1; c.scale_denom = 1 << reduce; jpeg_start_decompress(&c);
  while (c.output_scanline < c.output_height) { JSAMPROW row = &room[size_t(c.output_scanline) * c.output_width * c.output_components]; jpeg_read_scanlines(&c, &row, 1); }
  jpeg_finish_decompress(&c); jpeg_destroy_decompress(&c); return true;
}
// The others, with the interface that bench/ref/ojph_frame.cpp describes.
static std::function<bool(const File&, int)> wrapped(const std::string& name) {
  std::string at = "build/rivals/native/" + name + ".dylib"; void* l = dlopen(at.c_str(), RTLD_NOW | RTLD_LOCAL);
  need(l, at + ": run scripts/build.sh and scripts/build-rivals.sh"); Frame f = (Frame)dlsym(l, "c_frame");
  return [f](const File& a, int reduce) { uint32_t info[5]; return !f(a.bytes.data(), uint32_t(a.size), room.data(), uint32_t(room.size()), info, reduce); };
}

struct Case { std::string who, form; int reduce; std::function<bool(const File&, int)> decode; std::vector<File>* files; std::vector<double> ms; };
int main(int argc, char** argv) {
  int rounds = atoi(argv[1]); std::vector<File> jpeg, boxed[3], bare[3], same, lossless; const char* forms[] = {"steps", "plain", "gradient"}; const char* files[] = {"prog", "plain", "fd1"};
  for (int a = 2; a < argc; a++) {
    std::string n = std::string("build/jxl/corpus/") + argv[a], h = std::string("build/jxl/htj2k/") + argv[a]; jpeg.push_back(read(n + ".jpg"));
    for (int f = 0; f < 3; f++) { boxed[f].push_back(read(n + "-" + files[f] + ".jxl")); bare[f].push_back(codestream(boxed[f].back())); }
    same.push_back(read(h + "-same.j2c")); lossless.push_back(read(h + "-lossless.j2c"));
  }
  std::vector<Case> cases; auto ours = wrapped("blood"), openjph = wrapped("openjph"), jxlrs = wrapped("jxlrs"), oxide = wrapped("oxide");
  for (int f = 0; f < 3; f++) {
    for (int r = 0; r < 4; r++) if (f == 0 || r % 3 == 0) cases.push_back({"blood", forms[f], r, blood, &bare[f], {}});
    for (int r : {0, 3}) cases.push_back({"libjxl", forms[f], r, libjxl, &boxed[f], {}});
    if (f < 2) { cases.push_back({"jxlrs", forms[f], 0, jxlrs, &boxed[f], {}}); cases.push_back({"oxide", forms[f], 0, oxide, &boxed[f], {}}); }
  }
  for (int r = 0; r < 4; r++) {
    cases.push_back({"turbo", "jpeg", r, turbo, &jpeg, {}});
    for (auto* l : {&same, &lossless}) { const char* form = l == &same ? "same" : "lossless"; cases.push_back({"blood", form, r, ours, l, {}}); cases.push_back({"openjph", form, r, openjph, l, {}}); }
  }
  for (int round = -1; round < rounds; round++) for (auto& c : cases) {
    // At least 2 ms for each measurement.
    auto now = [] { return std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now().time_since_epoch()).count(); };
    double from = now(); int n = 0; do { for (const File& f : *c.files) need(c.decode(f, c.reduce), c.who + " cannot decode one: " + c.form); n++; } while (now() - from < 2);
    if (round >= 0) c.ms.push_back((now() - from) / n / c.files->size());
  }
  for (auto& c : cases) { std::sort(c.ms.begin(), c.ms.end()); printf("{\"who\":\"%s\",\"form\":\"%s\",\"reduce\":%d,\"ms\":%.4f}\n", c.who.c_str(), c.form.c_str(), c.reduce, c.ms[c.ms.size() / 2]); }
}
