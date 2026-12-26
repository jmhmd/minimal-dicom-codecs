// Native harness: checks every decoder against the corpus, then times them interleaved.
//   native verify FILE...        exit 1 on any mismatch
//   native bench [-r ROUNDS] FILE...
//   native fill FILE...          for blocks without samples: writes those that OpenJPH's scalar decoder makes of them
// Every timed pass decodes the whole file. Implementations alternate within a round, so drift
// (thermal, other processes) hits all of them alike. The table shows the median and the best.
#include <algorithm>
#include <chrono>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <string>
#include <vector>

extern "C" {
uint32_t hb_workspace_size(void);
uint32_t hb_decode(void* ws, const uint8_t* coded, size_t coded_len, uint32_t* list, size_t list_len, uint32_t* out,
                   size_t out_len);
uint32_t rs_decode(const uint8_t* coded, uint32_t* out, uint32_t mm, uint32_t passes, uint32_t l1, uint32_t l2,
                   uint32_t w, uint32_t h, uint32_t stride, uint32_t causal);
uint32_t twin_decode(uint8_t* coded, uint32_t* out, uint32_t mm, uint32_t passes, uint32_t l1, uint32_t l2,
                     uint32_t w, uint32_t h, uint32_t stride, uint32_t causal);
void hb_inverse53(uint32_t* m, size_t len, uint32_t ll, uint32_t hl, uint32_t lh, uint32_t bs, uint32_t w, uint32_t h, uint32_t out, uint32_t stride, uint32_t narrow);
uint32_t ojph_inverse53(int32_t* ll, int32_t* hl, int32_t* lh, int32_t* hh, uint32_t bs, uint32_t w, uint32_t h,
                        int32_t* out, uint32_t stride);
#ifdef HAVE_OHTJ2K
uint32_t oh_decode(uint8_t* coded, uint32_t* out, uint32_t mm, uint32_t passes, uint32_t l1, uint32_t l2,
                   uint32_t w, uint32_t h, uint32_t stride, uint32_t causal);
#endif
}
namespace ojph { namespace local {
bool ojph_decode_codeblock32(uint8_t*, uint32_t*, uint32_t, uint32_t, uint32_t, uint32_t, uint32_t, uint32_t,
                             uint32_t, bool);
}}

struct Rec { uint32_t w, h, mm, np, l1, l2, causal, ok; size_t code, want; };
struct Corpus { std::string name; std::vector<uint8_t> code; std::vector<uint32_t> want; std::vector<Rec> recs; double samples = 0;
                std::vector<uint32_t> list; };

static const size_t WORDS = 12, LANES = 8, AREA = 12288;  // list entry; blocks per check; samples per block

// Fraction bits that are zero in every sample of a block: Blood is asked to drop them.
static uint32_t fraction(const Rec& r) { return (uint32_t)std::max(0, 29 - (int)r.mm - (r.np > 1)); }

static Corpus load(const char* path) {
  Corpus c; c.name = path;
  c.name = c.name.substr(c.name.find_last_of('/') + 1); c.name = c.name.substr(0, c.name.find_last_of('.'));
  FILE* f = fopen(path, "rb"); if (!f) { perror(path); exit(2); }
  uint32_t hd[8];
  while (fread(hd, 4, 8, f) == 8) {
    Rec r{hd[0], hd[1], hd[2], hd[3], hd[4], hd[5], hd[6], hd[7], 0, 0};
    size_t n = (hd[4] + hd[5] + 3) & ~3u;
    r.code = c.code.size() + 16; c.code.resize(r.code + n + 32);  // OpenJPH's SIMD decoders read past the end
    r.want = c.want.size(); c.want.resize(r.want + (size_t)r.w * r.h);
    if (fread(&c.code[r.code], 1, n, f) != n || fread(&c.want[r.want], 4, (size_t)r.w * r.h, f) != (size_t)r.w * r.h) exit(2);
    c.samples += (double)r.w * r.h; c.recs.push_back(r);
  }
  fclose(f);
  // Blood takes a list of blocks. Those decoded side by side write to separate parts of the output.
  for (size_t i = 0; i < c.recs.size(); ++i) {
    const Rec& r = c.recs[i];
    c.list.insert(c.list.end(), {(uint32_t)r.code, r.l1, r.l2, r.w, r.h, r.mm, r.np, r.causal, (uint32_t)(i % LANES * AREA), (r.w + 7) & ~7u, fraction(r), 9});
  }
  return c;
}

static void* ws;
static uint32_t* out;
static const size_t OUT = 1024 * 1026;  // more than LANES * AREA
static uint32_t stride_of(const Rec& r) { return (r.w + 7) & ~7u; }

typedef bool (*Decode)(Corpus&, const Rec&);
static void blood(Corpus& c, size_t from, size_t to) {
  hb_decode(ws, c.code.data(), c.code.size(), &c.list[from * WORDS], (to - from) * WORDS, out, OUT);
}
static bool ojph_scalar(Corpus& c, const Rec& r) {
  return ojph::local::ojph_decode_codeblock32(&c.code[r.code], out, r.mm, r.np, r.l1, r.l2, r.w, r.h, stride_of(r), r.causal);
}
static bool rust(Corpus& c, const Rec& r) {
  return rs_decode(&c.code[r.code], out, r.mm, r.np, r.l1, r.l2, r.w, r.h, stride_of(r), r.causal);
}
static bool twin(Corpus& c, const Rec& r) {
  return twin_decode(&c.code[r.code], out, r.mm, r.np, r.l1, r.l2, r.w, r.h, stride_of(r), r.causal);
}
#ifdef HAVE_OHTJ2K
static bool ohtj2k(Corpus& c, const Rec& r) {
  return oh_decode(&c.code[r.code], out, r.mm, r.np, r.l1, r.l2, r.w, r.h, stride_of(r), r.causal);
}
#endif
// No `run`: Blood's batch call. `ints`: the decoder writes dequantised integers instead of OpenJPH's sample format.
struct Impl { const char* name; Decode run; bool ints; };
static uint32_t as_int(uint32_t v, int p) { int32_t m = (int32_t)((v & 0x7fffffffu) >> p); return (uint32_t)(v >> 31 ? -m : m); }
static const Impl IMPLS[] = {{"blood", nullptr, false}, {"c++-twin", twin, false}, {"openjph-c++", ojph_scalar, false}, {"rust-port", rust, false},
#ifdef HAVE_OHTJ2K
                             {"ohtj2k-neon", ohtj2k, true},
#endif
};
static const int N = sizeof IMPLS / sizeof *IMPLS;

static bool matches(const Corpus& c, const Impl& impl, size_t i, bool ok, const uint32_t* got, bool say) {
  const Rec& r = c.recs[i]; const uint32_t stride = stride_of(r);
  if (ok != (r.ok != 0)) return false;
  for (uint32_t y = 0; ok && y < r.h; ++y)
    for (uint32_t x = 0; x < r.w; ++x) {
      uint32_t want = c.want[r.want + (size_t)y * r.w + x];
      if (!impl.run) want = as_int(want, (int)fraction(r));
      if (impl.ints) want = as_int(want, 30 - (int)r.mm - (r.np > 1));
      if (got[y * stride + x] == want) continue;
      if (say) printf("  %s %s block %zu (%ux%u mm%u np%u) at %u,%u: %08x want %08x\n", c.name.c_str(), impl.name, i,
                      r.w, r.h, r.mm, r.np, x, y, got[y * stride + x], want);
      return false;
    }
  return true;
}

static int verify(Corpus& c) {
  int bad = 0; const size_t n = c.recs.size();
  auto wipe = [&](size_t i, uint32_t* to) { memset(to, 0xAB, 4 * (size_t)stride_of(c.recs[i]) * (c.recs[i].h + 2)); };
  for (const Impl& impl : IMPLS) {
    int wrong = 0;
    if (impl.run) for (size_t i = 0; i < n; ++i) { wipe(i, out); wrong += !matches(c, impl, i, impl.run(c, c.recs[i]), out, wrong < 2); }
    // Several times, so that every block sits in every lane with different neighbours.
    else for (size_t start = 0; start < LANES; ++start) for (size_t i = start; i < n; i += LANES) {
      const size_t end = std::min(n, i + LANES);
      for (size_t k = i; k < end; ++k) wipe(k, out + k % LANES * AREA);
      blood(c, i, end);
      for (size_t k = i; k < end; ++k) wrong += !matches(c, impl, k, c.list[k * WORDS + 11] == 0, out + k % LANES * AREA, wrong < 2);
    }
    if (wrong) { printf("FAIL %s %s: %d wrong results\n", c.name.c_str(), impl.name, wrong); bad = 1; }
  }
  return bad;
}

static int fill(const char* path) {
  Corpus c = load(path); FILE* f = fopen(path, "wb"); if (!f) { perror(path); return 1; }
  for (Rec& r : c.recs) {
    r.ok = ojph_scalar(c, r); fwrite(&r, 4, 8, f); fwrite(&c.code[r.code], 1, (r.l1 + r.l2 + 3) & ~3u, f);
    for (uint32_t y = 0; y < r.h; ++y) fwrite(out + (size_t)y * stride_of(r), 4, r.w, f);
  }
  return fclose(f);
}

// The 5/3 wavelet, one level, with samples of 32 and of 16 bits, against OpenJPH and against the definition in T.800 written out plainly.
static std::vector<int32_t> plain53(const std::vector<int32_t>* b, int bs, int w, int h) {
  std::vector<int32_t> a((size_t)w * h);
  for (int y = 0; y < h; ++y) for (int x = 0; x < w; ++x) a[(size_t)y * w + x] = b[(y & 1) * 2 + (x & 1)][(size_t)(y >> 1) * bs + (x >> 1) + 4];
  auto line = [](int32_t* p, int n, int step) {
    if (n < 2) return;
    auto at = [&](int i) -> int32_t& { if (i < 0) i = -i; if (i >= n) i = 2 * (n - 1) - i; return p[(size_t)i * step]; };
    for (int i = 0; i < n; i += 2) at(i) -= (at(i - 1) + at(i + 1) + 2) >> 2;
    for (int i = 1; i < n; i += 2) at(i) += (at(i - 1) + at(i + 1)) >> 1;
  };
  for (int y = 0; y < h; ++y) line(&a[(size_t)y * w], w, 1);
  for (int x = 0; x < w; ++x) line(&a[x], h, w);
  return a;
}
static int wavelet(bool timing, int rounds) {
  int bad = 0, cases = 0; uint32_t seed = 1;
  std::vector<std::pair<int, int>> sizes;
  if (timing) sizes = {{512, 512}, {2048, 2048}};
  else { for (int w = 1; w <= 35; ++w) for (int h = 1; h <= 9; ++h) sizes.push_back({w, h}); sizes.push_back({513, 301}); }
  for (auto& size : sizes) for (int narrow = 0; narrow < 2; ++narrow) {
    const int w = size.first, h = size.second, most = narrow ? 8000 : 32768;  // the largest that the decoder leaves to 16 bits: a sample can reach the sum of all four bands
    int nl = (w + 1) / 2, bs = (nl + 8 + 3) & ~3, rows = (h + 1) / 2, stride = (w + 7) & ~7; ++cases;
    std::vector<int32_t> b[4];
    for (auto& v : b) { v.resize((size_t)bs * (rows + 1)); for (auto& x : v) { seed = seed * 1664525 + 1013904223; x = (int32_t)(seed >> 8) % (2 * most) - most; } }
    std::vector<int32_t> theirs((size_t)stride * h + 8, -7); uint32_t bn = (uint32_t)(bs * rows);
    // Blood's four bands, then its image, which has at least four rows, and what the last row's checks ask for. Rubbish between the samples.
    std::vector<uint32_t> m(4 * (size_t)bn + (size_t)stride * std::max(h, 4) + 8, 0xabababab);
    auto sample = [&](size_t row, int x) -> int32_t { return narrow ? (int16_t)(m[row + x / 2] >> (x & 1) * 16) : (int32_t)m[row + x]; };
    for (int k = 0; k < 4; ++k) for (int y = 0; y < rows; ++y) for (int x = 0; x < nl; ++x) {
      const int32_t v = b[k][(size_t)y * bs + 4 + x]; uint32_t* row = &m[(size_t)k * bn + (size_t)y * bs];
      if (narrow) memcpy((char*)row + 2 * x, &v, 2); else row[x] = (uint32_t)v;
    }
    auto blood53 = [&] { hb_inverse53(m.data(), m.size(), 0, bn, 2 * bn, bs, w, h, 4 * bn, stride, narrow); };
    if (timing) {
      std::vector<double> t[2]; int reps = std::max(1, (int)(8e6 / ((double)w * h)));
      for (int r = -1; r < rounds; ++r) for (int j = 0; j < 2; ++j) {
        int k = (r & 1) ^ j; auto t0 = std::chrono::steady_clock::now();
        for (int q = 0; q < reps; ++q) k ? (void)ojph_inverse53(&b[0][4], &b[1][4], &b[2][4], &b[3][4], bs, w, h, theirs.data(), stride) : blood53();
        double s = std::chrono::duration<double>(std::chrono::steady_clock::now() - t0).count();
        if (r >= 0) t[k].push_back((double)w * h * reps / s / 1e6);
      }
      for (auto& v : t) std::sort(v.begin(), v.end());
      printf("5/3 %4dx%-5d %d bits  blood %8.1f   openjph-c++ (32 bits) %8.1f Msamples/s (median)\n", w, h, narrow ? 16 : 32, t[0][rounds / 2], t[1][rounds / 2]);
      continue;
    }
    auto want = plain53(b, bs, w, h); bool ok = true; blood53(); if (w > 1) ojph_inverse53(&b[0][4], &b[1][4], &b[2][4], &b[3][4], bs, w, h, theirs.data(), stride);
    for (int y = 0; y < h; ++y) for (int x = 0; x < w; ++x) {
      if (sample(4 * (size_t)bn + (size_t)y * stride, x) != want[(size_t)y * w + x]) ok = false;
      if (w > 1 && theirs[(size_t)y * stride + x] != want[(size_t)y * w + x]) { printf("FAIL 5/3 openjph shim %dx%d\n", w, h); return 1; }
    }
    if (!ok) { printf("FAIL 5/3 blood %dx%d, %d bits\n", w, h, narrow ? 16 : 32); bad = 1; }
  }
  if (!timing) printf("%s: 5/3 wavelet, %d sizes, each with 16 and with 32 bits\n", bad ? "FAILED" : "ok", cases / 2);
  return bad;
}

int main(int argc, char** argv) {
  if (argc > 1 && !strcmp(argv[1], "wavelet")) return wavelet(false, 0) || (argc == 2 && wavelet(true, 15));
  if (argc < 3) { fprintf(stderr, "usage: native verify|bench|fill [-r N] FILE...\n"); return 2; }
  bool timing = !strcmp(argv[1], "bench"); int rounds = 15, a = 2;
  if (!strcmp(argv[a], "-r")) { rounds = atoi(argv[a + 1]); a += 2; }
  posix_memalign(&ws, 64, hb_workspace_size()); memset(ws, 0, hb_workspace_size());
  posix_memalign((void**)&out, 64, OUT * 4);
  int bad = 0; size_t blocks = 0;
  if (!strcmp(argv[1], "fill")) { for (; a < argc; ++a) bad |= fill(argv[a]); return bad; }
  if (timing) { printf("%-14s", "Msamples/s"); for (auto& i : IMPLS) printf(" %20s", i.name); printf("   (median / best)\n"); }
  for (; a < argc; ++a) {
    Corpus c = load(argv[a]); blocks += c.recs.size();
    if (!timing) { bad |= verify(c); continue; }
    std::vector<double> t[N];
    // Repeat small files until a pass is long enough to time.
    int reps = std::max(1, (int)(2e6 / c.samples));
    for (int r = -1; r < rounds; ++r)
      for (int j = 0; j < N; ++j) {
        int k = r & 1 ? N - 1 - j : j;
        auto t0 = std::chrono::steady_clock::now();
        for (int q = 0; q < reps; ++q) {
          if (!IMPLS[k].run) blood(c, 0, c.recs.size());
          else for (auto& rec : c.recs) IMPLS[k].run(c, rec);
        }
        double s = std::chrono::duration<double>(std::chrono::steady_clock::now() - t0).count();
        if (r >= 0) t[k].push_back(c.samples * reps / s / 1e6);
      }
    printf("%-14s", c.name.c_str());
    for (int k = 0; k < N; ++k) { std::sort(t[k].begin(), t[k].end()); printf(" %11.1f /%7.1f", t[k][t[k].size() / 2], t[k].back()); }
    printf("\n"); fflush(stdout);
  }
  if (!timing) printf("%s: %zu blocks, %d decoders\n", bad ? "FAILED" : "ok", blocks, N);
  return bad;
}
