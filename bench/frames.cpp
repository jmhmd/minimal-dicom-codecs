// Native harness for whole frames. Every decoder is a library with the interface of bench/ref/ojph_frame.cpp: see scripts/build-rivals.sh.
//   frames check LIB OTHER_LIB FILE...         compares the pixels of two decoders, at full size and at a quarter of the width and height
//   frames bench ROUNDS REDUCE LIB... -- FILE...  median and best milliseconds; the decoders take turns, so that drift hits all alike
//   frames memory LIB FILE REDUCE              how much one decode in a fresh process adds to its peak physical footprint: what the decoder
//                                              takes besides the coded frame and the image, which are there already
// One JSON object per line. bench/compare.mjs runs it.
#include <algorithm>
#include <chrono>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <dlfcn.h>
#include <libproc.h>
#include <string>
#include <unistd.h>
#include <vector>

typedef int (*Decode)(const uint8_t* data, uint32_t len, uint8_t* out, uint32_t room, uint32_t* info, uint32_t reduce);
struct Library { std::string name; Decode decode; };

static std::string stem(const std::string& path) { std::string s = path.substr(path.find_last_of('/') + 1); return s.substr(0, s.find_last_of('.')); }
static Library open_library(const std::string& path) {
  void* l = dlopen(path.c_str(), RTLD_NOW | RTLD_LOCAL); if (!l) { fprintf(stderr, "%s\n", dlerror()); exit(2); }
  return {stem(path), (Decode)dlsym(l, "c_frame")};
}
struct Frame { std::vector<uint8_t> data; uint32_t len, w, h, comps, depth; bool sign; size_t size; };
static uint32_t be(const uint8_t* p, int n) { uint32_t v = 0; while (n--) v = v << 8 | *p++; return v; }
// A frame, what its SIZ marker says, and the bytes that its pixels take. Some decoders read a little past the end.
static Frame load(const char* path, uint32_t reduce) {
  FILE* f = fopen(path, "rb"); if (!f) { perror(path); exit(2); }
  Frame r; fseek(f, 0, SEEK_END); r.len = (uint32_t)ftell(f); rewind(f); r.data.resize(r.len + 64);
  if (fread(r.data.data(), 1, r.len, f) != r.len) exit(2);
  fclose(f);
  const uint8_t* d = r.data.data(); auto halved = [&](uint32_t v) { return (uint32_t)(((uint64_t)v + (1ull << reduce) - 1) >> reduce); };
  r.w = halved(be(d + 8, 4) - be(d + 16, 4)); r.h = halved(be(d + 12, 4) - be(d + 20, 4)); r.comps = be(d + 40, 2); r.depth = (d[42] & 127) + 1; r.sign = d[42] > 127;
  r.size = (size_t)r.w * r.h * r.comps * (r.depth > 8 ? 2 : 1); return r;
}
static bool fits(const Frame& f, const uint32_t* i) { return i[0] == f.w && i[1] == f.h && i[2] == f.comps && i[3] == f.depth && (i[4] != 0) == f.sign; }

template <class T> static void differ(const uint8_t* a, const uint8_t* b, size_t n, int& most, size_t& count) {
  const T *x = (const T*)a, *y = (const T*)b; for (size_t i = 0; i < n; ++i) { const int d = std::abs((int)x[i] - (int)y[i]); if (d) { ++count; most = std::max(most, d); } }
}

int main(int argc, char** argv) {
  const std::string mode = argc > 1 ? argv[1] : "";
  uint32_t info[5];
  if (mode == "check" && argc > 4) {
    const Library l = open_library(argv[2]), mine = open_library(argv[3]);
    for (int k = 4; k < argc; ++k) for (uint32_t reduce : {0u, 2u}) {
      Frame f = load(argv[k], reduce); std::vector<uint8_t> a(f.size + 64, 7), b(f.size + 64, 9); int most = 0; size_t count = 0;
      if (mine.decode(f.data.data(), f.len, a.data(), (uint32_t)f.size, info, reduce) || !fits(f, info)) { fprintf(stderr, "%s: cannot decode it\n", argv[k]); return 1; }
      const int status = l.decode(f.data.data(), f.len, b.data(), (uint32_t)f.size, info, reduce); const size_t n = f.size / (f.depth > 8 ? 2 : 1);
      const bool same = !status && fits(f, info);
      if (same) { if (f.depth > 8) f.sign ? differ<int16_t>(a.data(), b.data(), n, most, count) : differ<uint16_t>(a.data(), b.data(), n, most, count); else f.sign ? differ<int8_t>(a.data(), b.data(), n, most, count) : differ<uint8_t>(a.data(), b.data(), n, most, count); }
      printf("{\"file\":\"%s\",\"reduce\":%u,\"lib\":\"%s\",\"ok\":%s,\"most\":%d,\"share\":%.6f}\n", stem(argv[k]).c_str(), reduce, l.name.c_str(), same ? "true" : "false", most, (double)count / n); fflush(stdout);
    }
    return 0;
  }
  if (mode == "memory" && argc == 5) {
    const Library l = open_library(argv[2]); const uint32_t reduce = (uint32_t)atoi(argv[4]); Frame f = load(argv[3], reduce);
    uint8_t* out = (uint8_t*)malloc(f.size + 64); memset(out, 1, f.size + 64);
    rusage_info_v4 before, after; proc_pid_rusage(getpid(), RUSAGE_INFO_V4, (rusage_info_t*)&before);
    const int status = l.decode(f.data.data(), f.len, out, (uint32_t)f.size, info, reduce);
    proc_pid_rusage(getpid(), RUSAGE_INFO_V4, (rusage_info_t*)&after);
    // Had the process been larger at some time before, this decode would be too small to be seen.
    const bool seen = after.ri_lifetime_max_phys_footprint > before.ri_lifetime_max_phys_footprint;
    printf("{\"file\":\"%s\",\"reduce\":%u,\"lib\":\"%s\",\"ok\":%s,\"bytes\":%lld,\"seen\":%s}\n", stem(argv[3]).c_str(), reduce, l.name.c_str(), status ? "false" : "true",
           (long long)(after.ri_lifetime_max_phys_footprint - before.ri_phys_footprint), seen ? "true" : "false");
    return 0;
  }
  if (mode == "bench" && argc > 5) {
    const int rounds = atoi(argv[2]); const uint32_t reduce = (uint32_t)atoi(argv[3]); std::vector<Library> libs; int k = 4;
    for (; k < argc && strcmp(argv[k], "--"); ++k) libs.push_back(open_library(argv[k]));
    for (++k; k < argc; ++k) {
      Frame f = load(argv[k], reduce); std::vector<uint8_t> out(f.size + 64); std::vector<std::vector<double>> t(libs.size()); std::vector<bool> bad(libs.size());
      const int reps = std::max(1, (int)(4e6 / f.size));  // a few milliseconds at least
      for (int r = -2; r < rounds; ++r) for (size_t j = 0; j < libs.size(); ++j) {
        const size_t i = (j + (r + 2)) % libs.size(); if (bad[i]) continue;
        const auto t0 = std::chrono::steady_clock::now();
        for (int q = 0; q < reps; ++q) if (libs[i].decode(f.data.data(), f.len, out.data(), (uint32_t)f.size, info, reduce)) { bad[i] = true; break; }
        if (r >= 0) t[i].push_back(std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - t0).count() / reps);
      }
      for (size_t i = 0; i < libs.size(); ++i) if (!bad[i]) {
        std::sort(t[i].begin(), t[i].end());
        printf("{\"file\":\"%s\",\"reduce\":%u,\"lib\":\"%s\",\"ms\":%.4f,\"best\":%.4f}\n", stem(argv[k]).c_str(), reduce, libs[i].name.c_str(), t[i][t[i].size() / 2], t[i][0]);
      }
      fflush(stdout);
    }
    return 0;
  }
  fprintf(stderr, "see the top of bench/frames.cpp\n"); return 2;
}
