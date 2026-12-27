// Compares the JPEG XL decoder in jxl/ with the JPEG files that its input was made from, and with libjxl.
//   check DIR NAME...    DIR/NAME.jpg, and all DIR/NAME-FORM.jxl. LOUD=1 names each file, HASHES=1 prints what scripts/check-jxl.mjs compares.
//   scripts/verify-jxl.sh runs it on a whole folder.
// Coefficients must be those of the JPEG file, read by libjpeg. Pixels must be within 1 of the rounded results of a slow decoder in here, which uses double
// precision and follows the format's rules, at every size. At full size, the same with libjxl. That is 1.5 before rounding.
#include <algorithm>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <filesystem>
#include <fstream>
#include <string>
#include <vector>
#include <jpeglib.h>
#include <jxl/decode.h>

extern "C" {
uint32_t jb_decoder_size();
uint32_t jb_frame_info(void*, const uint8_t*, size_t, uint32_t, uint32_t*, size_t);
uint32_t jb_frame(void*, const uint8_t*, size_t, int16_t*, size_t, uint8_t*, size_t);
uint32_t jb_raw(void*, const uint8_t*, size_t, int16_t*, size_t, int16_t*, size_t);
}
typedef std::vector<uint8_t> Bytes;

static Bytes read(const std::string& p) { std::ifstream f(p, std::ios::binary); return Bytes(std::istreambuf_iterator<char>(f), {}); }

// The picture's parts out of their boxes.
static Bytes codestream(const Bytes& b) {
  if (b.size() < 2 || b[0] == 0xff) return b;
  Bytes out;
  for (size_t p = 0; p + 8 <= b.size();) {
    size_t n = size_t(b[p]) << 24 | b[p + 1] << 16 | b[p + 2] << 8 | b[p + 3], head = 8;
    if (n == 0) n = b.size() - p;
    std::string kind(b.begin() + p + 4, b.begin() + p + 8);
    if (kind == "jxlp") head = 12;
    if (kind == "jxlc" || kind == "jxlp") out.insert(out.end(), b.begin() + p + head, b.begin() + std::min(p + n, b.size()));
    p += n;
  }
  return out;
}

struct Jpeg { int w, h, n, hs, vs; bool ycc; std::vector<int16_t> c[3]; int across[3], down[3]; int q[3][64]; };
static Jpeg jpeg(const Bytes& b) {
  jpeg_decompress_struct s; jpeg_error_mgr e; s.err = jpeg_std_error(&e); jpeg_create_decompress(&s);
  jpeg_mem_src(&s, b.data(), b.size()); jpeg_read_header(&s, TRUE);
  jvirt_barray_ptr* a = jpeg_read_coefficients(&s);
  Jpeg j; j.w = s.image_width; j.h = s.image_height; j.n = s.num_components; j.ycc = s.jpeg_color_space != JCS_RGB;
  j.hs = j.n == 3 ? s.comp_info[0].h_samp_factor / s.comp_info[1].h_samp_factor : 1; j.vs = j.n == 3 ? s.comp_info[0].v_samp_factor / s.comp_info[1].v_samp_factor : 1;
  for (int c = 0; c < j.n; c++) {
    auto& i = s.comp_info[c]; j.across[c] = i.width_in_blocks; j.down[c] = i.height_in_blocks;
    for (int k = 0; k < 64; k++) j.q[c][k] = i.quant_table->quantval[k];
    j.c[c].resize(64 * size_t(i.width_in_blocks) * i.height_in_blocks);
    for (int y = 0; y < int(i.height_in_blocks); y++) {
      JBLOCKARRAY row = s.mem->access_virt_barray((j_common_ptr)&s, a[c], y, 1, FALSE);
      memcpy(&j.c[c][64 * size_t(y) * i.width_in_blocks], row[0], 128 * size_t(i.width_in_blocks));
    }
  }
  jpeg_finish_decompress(&s); jpeg_destroy_decompress(&s);
  return j;
}

static std::vector<float> libjxl(const Bytes& b, int n) {
  std::vector<float> out; JxlDecoder* d = JxlDecoderCreate(nullptr); JxlDecoderSetKeepOrientation(d, JXL_TRUE);
  JxlDecoderSubscribeEvents(d, JXL_DEC_FULL_IMAGE); JxlDecoderSetInput(d, b.data(), b.size()); JxlDecoderCloseInput(d);
  JxlPixelFormat f = {uint32_t(n), JXL_TYPE_FLOAT, JXL_NATIVE_ENDIAN, 0};
  for (;;) {
    JxlDecoderStatus s = JxlDecoderProcessInput(d);
    if (s == JXL_DEC_NEED_IMAGE_OUT_BUFFER) { size_t z; JxlDecoderImageOutBufferSize(d, &f, &z); out.resize(z / 4); JxlDecoderSetImageOutBuffer(d, &f, out.data(), z); }
    else if (s != JXL_DEC_FULL_IMAGE) break;
  }
  JxlDecoderDestroy(d);
  return out;
}

struct Raw { int across[3], down[3], fw; std::vector<int16_t> v; size_t at[3], factors, planes; bool progressive; };

// Channels are in JPEG XL's order here: blue, brightness, red, or red, green, blue.
static std::vector<double> reference(const Jpeg& j, const Raw& r, int k) {
  const double bias[3] = {1 - 0.05465007330715401, 1 - 0.07005449891748593, 1 - 0.049935103337343655};
  int from[3] = {j.ycc ? 1 : 0, j.ycc ? 0 : 1, 2};
  double base[8][8];
  for (int u = 0; u < k; u++) for (int x = 0; x < k; x++) base[u][x] = u ? sqrt(2) * cos((2 * x + 1) * u * M_PI / (2 * k)) : 1;
  std::vector<double> means[3], plane[3];
  bool all = j.hs == 1 && j.vs == 1;
  int colours = j.n == 1 ? 1 : 3;
  for (int c = 0; c < 3; c++) {
    int w = r.across[c], h = r.down[c]; means[c].resize(size_t(w) * h); plane[c].resize(size_t(w) * h * k * k);
    if (colours == 1 && c != 1) continue;
    for (int i = 0; i < w * h; i++) means[c][i] = r.v[r.at[c] + 64 * size_t(i)] * j.q[from[c]][0] / 8.0;
  }
  int W = r.across[1], H = r.down[1];
  if (all && W > 2 && H > 2) {
    const double w1 = 0.20345139757231578, w2 = 0.0334829185968739, w0 = 1 - 4 * (w1 + w2);
    std::vector<double> old[3] = {means[0], means[1], means[2]};
    for (int y = 1; y < H - 1; y++) for (int x = 1; x < W - 1; x++) {
      double gap = 0.5, sm[3];
      for (int c = 0; c < 3; c++) {
        if (colours == 1 && c != 1) continue;
        auto o = [&](int dx, int dy) { return old[c][size_t(y + dy) * W + x + dx]; };
        sm[c] = w0 * o(0, 0) + w1 * (o(-1, 0) + o(1, 0) + o(0, -1) + o(0, 1)) + w2 * (o(-1, -1) + o(1, -1) + o(-1, 1) + o(1, 1));
        gap = std::max(gap, fabs(o(0, 0) - sm[c]) / (j.q[from[c]][0] / 8.0));
      }
      double f = std::max(0.0, 3 - 4 * gap);
      for (int c = 0; c < 3; c++) if (colours == 3 || c == 1) means[c][size_t(y) * W + x] += (sm[c] - old[c][size_t(y) * W + x]) * f;
    }
  }
  // Two passes have the 3 x 3 lowest frequencies.
  int kept = r.progressive && k == 4 ? 3 : k;
  for (int c = 0; c < 3; c++) {
    if (colours == 1 && c != 1) continue;
    int w = r.across[c], h = r.down[c];
    for (int by = 0; by < h; by++) for (int bx = 0; bx < w; bx++) {
      double F[8][8] = {};
      auto value = [&](int cc, int u, int v) {
        int x = r.v[r.at[cc] + 64 * (size_t(by) * w + bx) + 8 * u + v];
        double a = x == 0 ? 0 : x == 1 ? bias[cc] : x == -1 ? -bias[cc] : x - 0.145 / x;
        return a * j.q[from[cc]][8 * v + u] / 8.0;
      };
      for (int u = 0; u < kept; u++) for (int v = 0; v < kept; v++) {
        if (u + v == 0) continue;
        F[u][v] = value(c, u, v);
        if (all && c != 1) F[u][v] += r.v[r.factors + (c == 2 ? r.planes : 0) + (by / 8) * size_t(r.fw) + bx / 8] / 84.0 * value(1, u, v);
      }
      F[0][0] = means[c][size_t(by) * w + bx];
      double t[8][8] = {};
      for (int v = 0; v < kept; v++) for (int x = 0; x < k; x++) for (int u = 0; u < kept; u++) t[v][x] += F[u][v] * base[u][x];
      for (int y = 0; y < k; y++) for (int x = 0; x < k; x++) { double s = 0; for (int v = 0; v < kept; v++) s += t[v][x] * base[v][y]; plane[c][(size_t(by) * k + y) * w * k + bx * k + x] = s; }
    }
  }
  int s = 8 / k, w = (j.w + s - 1) / s, h = (j.h + s - 1) / s, cw = (w + j.hs - 1) / j.hs, ch = (h + j.vs - 1) / j.vs;
  std::vector<double> out(size_t(w) * h * colours);
  for (int y = 0; y < h; y++) for (int x = 0; x < w; x++) {
    double p[3];
    for (int c = 0; c < 3; c++) {
      if (colours == 1 && c != 1) continue;
      auto at = [&](int xx, int yy) { return plane[c][size_t(yy) * r.across[c] * k + xx]; };
      if (c == 1 || (j.hs == 1 && j.vs == 1)) { p[c] = at(x, y); continue; }
      auto across = [&](int yy) {
        if (j.hs == 1) return at(x, yy);
        int n = x / 2, f = std::clamp(x & 1 ? n + 1 : n - 1, 0, cw - 1);
        return 0.75 * at(n, yy) + 0.25 * at(f, yy);
      };
      if (j.vs == 1) { p[c] = across(y); continue; }
      int n = y / 2, f = std::clamp(y & 1 ? n + 1 : n - 1, 0, ch - 1);
      p[c] = 0.75 * across(n) + 0.25 * across(f);
    }
    double* o = &out[(size_t(y) * w + x) * colours];
    if (colours == 1) o[0] = p[1] + 128;
    else if (j.ycc) { double l = p[1] + 128; o[0] = l + 1.402 * p[2]; o[1] = l - 0.114 * 1.772 / 0.587 * p[0] - 0.299 * 1.402 / 0.587 * p[2]; o[2] = l + 1.772 * p[0]; }
    else { o[0] = p[0]; o[1] = p[1]; o[2] = p[2]; }
  }
  return out;
}

struct Spread { double most = 0, sum = 0, square = 0; size_t n = 0;
  template <class T> void add(const uint8_t* a, const T* b, size_t count, double scale) {
    for (size_t i = 0; i < count; i++) { double d = a[i] - std::clamp(b[i] * scale, 0.0, 255.0); most = std::max(most, fabs(d)); sum += d; square += d * d; }
    n += count; } };

int main(int argc, char** argv) {
  setvbuf(stdout, nullptr, _IOLBF, 1 << 16);  // several of these write to one pipe
  std::string dir = argv[1]; int failed = 0, files = 0; Spread sizes[4], theirs; bool loud = getenv("LOUD"), hashes = getenv("HASHES");
  std::vector<std::string> forms = {"plain", "prog", "fd1", "e1", "e3", "e8", "e9", "e10", "fd4", "q", "nocfl", "centre", "bare"};
  std::vector<uint8_t> state(jb_decoder_size() + 16);
  void* s = (void*)((uintptr_t(state.data()) + 15) & ~uintptr_t(15));
  int refused = 0;
  for (int a = 2; a < argc; a++) {
    Jpeg j = jpeg(read(dir + "/" + argv[a] + ".jpg"));
    for (auto& form : forms) {
      std::string p = dir + "/" + argv[a] + "-" + form + ".jxl"; if (!std::filesystem::exists(p)) continue;
      files++;
      Bytes file = read(p), d = codestream(file); uint32_t info[10]; std::string bad; double most[5] = {};
      // These have what the decoder leaves out. It finds that in the headers.
      bool refuse = form == "q" || std::string(argv[a]) == "fix-odd";
      uint32_t e = jb_frame_info(s, d.data(), d.size(), 0, info, 10);
      if (e == 2 && refuse) { refused++; continue; }
      if (e || refuse) { printf("%s: headers: error %u\n", p.c_str(), e); failed++; continue; }
      if (int(info[0]) != j.w || int(info[1]) != j.h || int(info[2]) != j.n) bad += " size or components;";
      std::vector<int16_t> m(info[5]);
      Raw r;
      int gw = (j.w + 8 * j.hs - 1) / (8 * j.hs), gh = (j.h + 8 * j.vs - 1) / (8 * j.vs);
      size_t total = 0; for (int c : {1, 0, 2}) { r.across[c] = c == 1 ? gw * j.hs : gw; r.down[c] = c == 1 ? gh * j.vs : gh; r.at[c] = total; total += 64 * size_t(r.across[c]) * r.down[c]; }
      r.fw = (r.across[1] + 7) / 8; r.planes = size_t(r.fw) * ((r.down[1] + 7) / 8); r.factors = total; r.v.resize(total + 2 * r.planes + 1);
      if (uint32_t e = jb_raw(s, d.data(), d.size(), m.data(), m.size(), r.v.data(), r.v.size())) { printf("%s: coefficients: error %u\n", p.c_str(), e); failed++; continue; }
      r.progressive = r.v.back();
      size_t wrong = 0; uint32_t hash[4] = {};
      for (int c = 0; c < 3; c++) {
        int from = j.ycc ? (c == 1 ? 0 : c == 0 ? 1 : 2) : c; if (from >= j.n) continue;
        for (int y = 0; y < j.down[from]; y++) for (int x = 0; x < j.across[from]; x++) for (int k = 0; k < 64; k++) {
          size_t b = 64 * (size_t(y) * r.across[c] + x); int v = r.v[r.at[c] + b + 8 * (k % 8) + k / 8];
          if (c != 1 && k && j.hs == 1 && j.vs == 1) {
            int f = r.v[r.factors + (c == 2 ? r.planes : 0) + (y / 8) * size_t(r.fw) + x / 8] * 2048 / 84, q = 2048 * j.q[j.ycc ? 0 : 1][k] / j.q[from][k];
            v += (r.v[r.at[1] + b + 8 * (k % 8) + k / 8] * ((q * f + 1024) >> 11) + 1024) >> 11;
          }
          if (k == 0 && !j.ycc) v -= 1024 / j.q[from][0];
          wrong += v != j.c[from][64 * (size_t(y) * j.across[from] + x) + k];
        }
      }
      if (wrong) bad += " " + std::to_string(wrong) + " coefficients;";
      for (int reduce = 0; reduce < 4; reduce++) {
        jb_frame_info(s, d.data(), d.size(), reduce, info, 10); m.assign(info[5], 0x5555);
        Bytes out(info[4]);
        // Only as much of the file as the size needs, and all of it.
        if (uint32_t e = jb_frame(s, d.data(), info[6 + reduce], m.data(), m.size(), out.data(), out.size())) { bad += " 1:" + std::to_string(1 << reduce) + " error " + std::to_string(e) + ";"; continue; }
        hash[reduce] = 2166136261u; for (uint8_t v : out) hash[reduce] = (hash[reduce] ^ v) * 16777619u;
        std::vector<double> ref = reference(j, r, 8 >> reduce); Spread one;
        if (ref.size() != out.size()) { bad += " size of 1:" + std::to_string(1 << reduce) + ";"; continue; }
        one.add(out.data(), ref.data(), out.size(), 1); sizes[reduce].add(out.data(), ref.data(), out.size(), 1); most[reduce] = one.most;
        if (one.most > 1.5) bad += " 1:" + std::to_string(1 << reduce) + " off by " + std::to_string(one.most) + ";";
        if (reduce == 0) {
          std::vector<float> l = libjxl(file, j.n); Spread two;
          if (l.size() != out.size()) { bad += " libjxl fails;"; continue; }
          two.add(out.data(), l.data(), out.size(), 255); theirs.add(out.data(), l.data(), out.size(), 255); most[4] = two.most;
          if (two.most > 1.5) bad += " off libjxl by " + std::to_string(two.most) + ";";
        }
      }
      if (hashes) printf("hash %s-%s %u %u %u %u\n", argv[a], form.c_str(), hash[0], hash[1], hash[2], hash[3]);
      if (bad.size()) { printf("%s:%s\n", p.c_str(), bad.c_str()); failed++; }
      else if (loud) printf("%s: ok, off by %.2f %.2f %.2f %.2f, libjxl %.2f\n", p.c_str(), most[0], most[1], most[2], most[3], most[4]);
    }
  }
  auto show = [](const char* n, Spread& s) { printf("  %s: at most %.3f, on average %+.4f, spread %.4f\n", n, s.most, s.sum / s.n, sqrt(s.square / s.n)); };
  printf("%d files, %d failed, %d refused\n", files, failed, refused);
  if (theirs.n) { show("1:1", sizes[0]); show("1:2", sizes[1]); show("1:4", sizes[2]); show("1:8", sizes[3]); show("libjxl", theirs); }
  return failed != 0;
}
