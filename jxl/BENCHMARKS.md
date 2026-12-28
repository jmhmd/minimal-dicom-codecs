# Benchmarks of the JPEG XL decoder

Written by `node bench/jxl/compare.mjs`, which measures everything again. Do not edit. [README.md](README.md#results) says what follows from it.
Last runs, UTC: native 2026-12-28 02:24, wasm 2026-12-28 02:25, chrome 2026-12-28 02:25, safari 2026-12-28 02:26, modules 2026-12-28 02:26. On Apple M2, node 26.8.2, Darwin 27.2.0. One thread each, except for Chrome's own decoders.

## The pictures

| KB for a picture | slide tiles, 240 and 256 px | tissue tiles, 512 px | ultrasound, 320 x 240 | ultrasound, 640 x 480 | tissue, 2268 x 1512 |
|---|--:|--:|--:|--:|--:|
| pictures | 26 | 12 | 30 | 3 | 1 |
| JPEG XL with steps | 6.1 | 72.6 | 5.8 | 58.0 | 917 |
| JPEG XL, plain | 5.8 | 71.7 | 5.4 | 56.8 | 911 |
| JPEG XL with steps, gradient | 6.1 | 74.0 | 5.8 | 58.8 | 943 |
| HTJ2K, same size | 6.0 | 72.6 | 5.8 | 58.0 | 915 |
| HTJ2K, lossless | 39.8 | 447 | 24.6 | 192 | 5633 |
| JPEG | 8.5 | 85.6 | 6.3 | 70.6 | 1133 |
| HTJ2K, same size: difference from the JPEG | 42.2 dB | 35.4 dB | 44.6 dB | 38.5 dB | 36.6 dB |

- *JPEG XL* files are made from the JPEG files with `cjxl --lossless_jpeg=1`, and give them back byte for byte. *With steps*: `--progressive_ac`.
  *Gradient*: also `--faster_decoding=1`.
- *HTJ2K* files are made by OpenJPH from the pixels of the JPEG files. *Same size* means as large as JPEG XL with steps. These lose quality a second time.

Share of the JPEG file that a size takes, from the beginning of the file:

|  | slide tiles, 240 and 256 px | tissue tiles, 512 px | ultrasound, 320 x 240 | ultrasound, 640 x 480 | tissue, 2268 x 1512 |
|---|--:|--:|--:|--:|--:|
| JPEG XL with steps, 1:8 | 14% | 10% | 20% | 6% | 9% |
| JPEG XL with steps, 1:4 | 33% | 33% | 44% | 21% | 30% |
| JPEG XL with steps, 1:2 | 49% | 58% | 62% | 37% | 55% |
| JPEG XL with steps, 1:1 | 72% | 85% | 92% | 82% | 81% |
| HTJ2K, same size, 1:8 | 14% | 10% | 19% | 8% | 10% |
| HTJ2K, same size, 1:4 | 29% | 30% | 33% | 20% | 29% |
| HTJ2K, same size, 1:2 | 54% | 66% | 58% | 47% | 63% |
| HTJ2K, same size, 1:1 | 71% | 85% | 92% | 82% | 81% |
| HTJ2K, lossless, 1:8 | 19% | 13% | 22% | 9% | 12% |
| HTJ2K, lossless, 1:4 | 56% | 49% | 54% | 29% | 47% |
| HTJ2K, lossless, 1:2 | 171% | 171% | 143% | 91% | 164% |
| HTJ2K, lossless, 1:1 | 469% | 522% | 389% | 272% | 497% |

## WebAssembly

In node, whose engine is Chrome's. *libjxl* and *OpenJPH* are Cornerstone's npm packages, `codec-libjxl` 1.2.1 and `codec-openjph` 2.4.12, both with SIMD.

| full size, ms | slide tiles, 240 and 256 px | tissue tiles, 512 px | ultrasound, 320 x 240 | ultrasound, 640 x 480 | tissue, 2268 x 1512 |
|---|--:|--:|--:|--:|--:|
| JPEG XL with steps: **this repo's** | 0.366 | 2.00 | 0.342 | 1.65 | 24.4 |
| JPEG XL with steps: libjxl | 0.868 | 4.67 | 0.866 | 4.34 | 61.2 |
| JPEG XL, plain: **this repo's** | 0.308 | 1.62 | 0.269 | 1.41 | 21.2 |
| JPEG XL, plain: libjxl | 0.742 | 4.20 | 0.744 | 3.90 | 55.7 |
| JPEG XL with steps, gradient: **this repo's** | 0.336 | 1.85 | 0.320 | 1.51 | 22.2 |
| JPEG XL with steps, gradient: libjxl | 0.820 | 4.40 | 0.836 | 4.06 | 54.3 |
| HTJ2K, same size: **this repo's** | 0.267 | 1.58 | 0.258 | 1.18 | 19.7 |
| HTJ2K, same size: OpenJPH | 0.771 | 4.26 | 0.821 | 3.86 | 53.4 |
| HTJ2K, lossless: **this repo's** | 0.339 | 1.19 | 0.286 | 0.879 | 14.7 |
| HTJ2K, lossless: OpenJPH | 1.07 | 4.69 | 1.14 | 3.73 | 60.5 |

| smaller sizes, ms | slide tiles, 240 and 256 px | tissue tiles, 512 px | ultrasound, 320 x 240 | ultrasound, 640 x 480 | tissue, 2268 x 1512 |
|---|--:|--:|--:|--:|--:|
| 1:2, JPEG XL with steps: **this repo's** | 0.275 | 1.53 | 0.216 | 0.902 | 18.7 |
| 1:4, JPEG XL with steps: **this repo's** | 0.196 | 0.892 | 0.146 | 0.572 | 11.0 |
| 1:8, JPEG XL with steps: **this repo's** | 0.068 | 0.282 | 0.049 | 0.227 | 3.35 |
| 1:2, JPEG XL, plain: **this repo's** | 0.302 | 1.64 | 0.216 | 1.27 | 21.6 |
| 1:4, JPEG XL, plain: **this repo's** | 0.280 | 1.45 | 0.196 | 1.19 | 19.2 |
| 1:8, JPEG XL, plain: **this repo's** | 0.066 | 0.278 | 0.047 | 0.226 | 3.34 |
| 1:2, JPEG XL with steps, gradient: **this repo's** | 0.246 | 1.40 | 0.194 | 0.807 | 17.0 |
| 1:4, JPEG XL with steps, gradient: **this repo's** | 0.166 | 0.786 | 0.124 | 0.482 | 9.63 |
| 1:8, JPEG XL with steps, gradient: **this repo's** | 0.042 | 0.189 | 0.030 | 0.139 | 2.10 |
| 1:2, HTJ2K, same size: **this repo's** | 0.119 | 0.530 | 0.092 | 0.358 | 6.49 |
| 1:4, HTJ2K, same size: **this repo's** | 0.046 | 0.136 | 0.034 | 0.106 | 1.48 |
| 1:8, HTJ2K, same size: **this repo's** | 0.019 | 0.044 | 0.016 | 0.037 | 0.367 |
| 1:2, HTJ2K, same size: OpenJPH | 0.292 | 1.34 | 0.278 | 1.21 | 16.8 |
| 1:4, HTJ2K, same size: OpenJPH | 0.111 | 0.365 | 0.108 | 0.360 | 4.26 |
| 1:8, HTJ2K, same size: OpenJPH | 0.045 | 0.115 | 0.046 | 0.111 | 1.11 |
| 1:2, HTJ2K, lossless: **this repo's** | 0.101 | 0.317 | 0.091 | 0.262 | 3.79 |
| 1:4, HTJ2K, lossless: **this repo's** | 0.035 | 0.096 | 0.033 | 0.081 | 1.02 |
| 1:8, HTJ2K, lossless: **this repo's** | 0.014 | 0.034 | 0.015 | 0.030 | 0.292 |
| 1:2, HTJ2K, lossless: OpenJPH | 0.308 | 1.23 | 0.332 | 1.14 | 15.5 |
| 1:4, HTJ2K, lossless: OpenJPH | 0.103 | 0.341 | 0.108 | 0.328 | 4.05 |
| 1:8, HTJ2K, lossless: OpenJPH | 0.043 | 0.111 | 0.044 | 0.102 | 1.14 |

## In Chrome

WebAssembly again, and Chrome's own decoders behind `createImageBitmap`. These work outside the page's thread, and seem to share large pictures among several:
the largest takes them less time than libjxl needs natively.

| full size, ms | slide tiles, 240 and 256 px | tissue tiles, 512 px | ultrasound, 320 x 240 | ultrasound, 640 x 480 | tissue, 2268 x 1512 |
|---|--:|--:|--:|--:|--:|
| JPEG XL with steps: **this repo's** | 0.346 | 1.93 | 0.333 | 1.59 | 23.7 |
| JPEG XL with steps: libjxl | 0.846 | 4.58 | 0.853 | 4.27 | 60.4 |
| JPEG XL with steps: Chrome's own | 0.754 | 2.65 | 0.770 | 2.03 | 19.0 |
| JPEG XL, plain: **this repo's** | 0.287 | 1.58 | 0.257 | 1.36 | 20.8 |
| JPEG XL, plain: libjxl | 0.712 | 4.14 | 0.730 | 3.80 | 55.2 |
| JPEG XL, plain: Chrome's own | 0.623 | 2.38 | 0.637 | 1.78 | 17.9 |
| JPEG XL with steps, gradient: **this repo's** | 0.317 | 1.82 | 0.308 | 1.44 | 21.8 |
| JPEG XL with steps, gradient: libjxl | 0.804 | 4.34 | 0.827 | 4.00 | 54.2 |
| JPEG XL with steps, gradient: Chrome's own | 0.708 | 2.40 | 0.727 | 1.77 | 16.2 |
| HTJ2K, same size: **this repo's** | 0.267 | 1.62 | 0.270 | 1.21 | 20.4 |
| HTJ2K, same size: OpenJPH | 0.758 | 4.25 | 0.827 | 3.83 | 53.0 |
| HTJ2K, lossless: **this repo's** | 0.337 | 1.22 | 0.298 | 0.900 | 15.4 |
| HTJ2K, lossless: OpenJPH | 1.05 | 4.71 | 1.15 | 3.73 | 60.5 |
| JPEG: Chrome's own | 0.281 | 1.41 | 0.245 | 1.17 | 17.4 |

| smaller sizes, ms | slide tiles, 240 and 256 px | tissue tiles, 512 px | ultrasound, 320 x 240 | ultrasound, 640 x 480 | tissue, 2268 x 1512 |
|---|--:|--:|--:|--:|--:|
| 1:2, JPEG XL with steps: **this repo's** | 0.258 | 1.45 | 0.205 | 0.850 | 17.8 |
| 1:4, JPEG XL with steps: **this repo's** | 0.185 | 0.867 | 0.140 | 0.543 | 10.7 |
| 1:8, JPEG XL with steps: **this repo's** | 0.065 | 0.275 | 0.048 | 0.219 | 3.28 |

## In Safari's engine

The same modules in JavaScriptCore on the same machine, without a browser. iPhones have this engine too, but none was measured.

| full size, ms | slide tiles, 240 and 256 px | tissue tiles, 512 px | ultrasound, 320 x 240 | ultrasound, 640 x 480 | tissue, 2268 x 1512 |
|---|--:|--:|--:|--:|--:|
| JPEG XL with steps: **this repo's** | 0.372 | 2.05 | 0.345 | 1.69 | 24.9 |
| JPEG XL, plain: **this repo's** | 0.312 | 1.65 | 0.265 | 1.41 | 21.6 |
| JPEG XL with steps, gradient: **this repo's** | 0.334 | 1.89 | 0.317 | 1.51 | 22.6 |
| HTJ2K, same size: **this repo's** | 0.247 | 1.52 | 0.249 | 1.17 | 18.9 |
| HTJ2K, lossless: **this repo's** | 0.331 | 1.21 | 0.286 | 0.903 | 14.9 |

| smaller sizes, ms | slide tiles, 240 and 256 px | tissue tiles, 512 px | ultrasound, 320 x 240 | ultrasound, 640 x 480 | tissue, 2268 x 1512 |
|---|--:|--:|--:|--:|--:|
| 1:2, JPEG XL with steps: **this repo's** | 0.273 | 1.48 | 0.220 | 0.903 | 17.9 |
| 1:4, JPEG XL with steps: **this repo's** | 0.204 | 0.903 | 0.155 | 0.600 | 11.2 |
| 1:8, JPEG XL with steps: **this repo's** | 0.074 | 0.298 | 0.053 | 0.248 | 3.57 |
| 1:2, JPEG XL, plain: **this repo's** | 0.299 | 1.58 | 0.217 | 1.28 | 21.1 |
| 1:4, JPEG XL, plain: **this repo's** | 0.288 | 1.51 | 0.204 | 1.23 | 19.7 |
| 1:8, JPEG XL, plain: **this repo's** | 0.072 | 0.298 | 0.050 | 0.247 | 3.57 |
| 1:2, JPEG XL with steps, gradient: **this repo's** | 0.237 | 1.33 | 0.193 | 0.804 | 16.0 |
| 1:4, JPEG XL with steps, gradient: **this repo's** | 0.170 | 0.792 | 0.128 | 0.488 | 9.72 |
| 1:8, JPEG XL with steps, gradient: **this repo's** | 0.044 | 0.197 | 0.032 | 0.147 | 2.20 |
| 1:2, HTJ2K, same size: **this repo's** | 0.112 | 0.503 | 0.089 | 0.351 | 6.32 |
| 1:4, HTJ2K, same size: **this repo's** | 0.044 | 0.134 | 0.034 | 0.104 | 1.45 |
| 1:8, HTJ2K, same size: **this repo's** | 0.018 | 0.043 | 0.015 | 0.037 | 0.361 |
| 1:2, HTJ2K, lossless: **this repo's** | 0.098 | 0.315 | 0.091 | 0.267 | 3.85 |
| 1:4, HTJ2K, lossless: **this repo's** | 0.034 | 0.098 | 0.033 | 0.084 | 1.05 |
| 1:8, HTJ2K, lossless: **this repo's** | 0.014 | 0.035 | 0.015 | 0.031 | 0.301 |

## Native

libjxl `191cf7e1`, OpenJPH 0.33.0 and libjpeg-turbo 3.2.1, compiled for this machine. libjxl has no smaller sizes: the time at 1:8 is that of its first preview, at full
size. libjpeg-turbo has them, but needs the whole file for each.

| full size, ms | slide tiles, 240 and 256 px | tissue tiles, 512 px | ultrasound, 320 x 240 | ultrasound, 640 x 480 | tissue, 2268 x 1512 |
|---|--:|--:|--:|--:|--:|
| JPEG XL with steps: **this repo's** | 0.271 | 1.54 | 0.243 | 1.25 | 19.4 |
| JPEG XL with steps: libjxl | 0.664 | 3.64 | 0.658 | 3.33 | 48.6 |
| JPEG XL, plain: **this repo's** | 0.229 | 1.26 | 0.190 | 1.06 | 17.0 |
| JPEG XL, plain: libjxl | 0.561 | 3.29 | 0.561 | 3.00 | 44.7 |
| JPEG XL with steps, gradient: **this repo's** | 0.244 | 1.43 | 0.224 | 1.13 | 17.5 |
| JPEG XL with steps, gradient: libjxl | 0.627 | 3.41 | 0.634 | 3.11 | 42.4 |
| HTJ2K, same size: **this repo's** | 0.201 | 1.21 | 0.194 | 0.925 | 15.7 |
| HTJ2K, same size: OpenJPH | 0.528 | 3.15 | 0.555 | 2.85 | 40.2 |
| HTJ2K, lossless: **this repo's** | 0.274 | 0.940 | 0.224 | 0.707 | 11.9 |
| HTJ2K, lossless: OpenJPH | 0.852 | 4.58 | 0.849 | 2.95 | 60.7 |
| JPEG: libjpeg-turbo | 0.152 | 0.985 | 0.108 | 0.768 | 12.9 |

| smaller sizes, ms | slide tiles, 240 and 256 px | tissue tiles, 512 px | ultrasound, 320 x 240 | ultrasound, 640 x 480 | tissue, 2268 x 1512 |
|---|--:|--:|--:|--:|--:|
| 1:2, JPEG XL with steps: **this repo's** | 0.198 | 1.08 | 0.153 | 0.670 | 13.5 |
| 1:4, JPEG XL with steps: **this repo's** | 0.146 | 0.673 | 0.105 | 0.429 | 8.49 |
| 1:8, JPEG XL with steps: **this repo's** | 0.052 | 0.230 | 0.037 | 0.187 | 2.83 |
| 1:8, JPEG XL with steps: libjxl | 0.438 | 1.81 | 0.410 | 1.69 | 23.3 |
| 1:8, JPEG XL, plain: **this repo's** | 0.051 | 0.230 | 0.035 | 0.187 | 2.83 |
| 1:8, JPEG XL, plain: libjxl | 0.560 | 1.80 | 0.405 | 1.69 | 23.2 |
| 1:8, JPEG XL with steps, gradient: **this repo's** | 0.030 | 0.147 | 0.021 | 0.110 | 1.69 |
| 1:8, JPEG XL with steps, gradient: libjxl | 0.406 | 1.69 | 0.388 | 1.57 | 21.6 |
| 1:2, HTJ2K, same size: **this repo's** | 0.090 | 0.408 | 0.070 | 0.279 | 5.14 |
| 1:2, HTJ2K, same size: OpenJPH | 0.218 | 1.16 | 0.201 | 0.981 | 14.6 |
| 1:4, HTJ2K, same size: **this repo's** | 0.035 | 0.102 | 0.025 | 0.079 | 1.16 |
| 1:4, HTJ2K, same size: OpenJPH | 0.085 | 0.353 | 0.082 | 0.294 | 4.32 |
| 1:8, HTJ2K, same size: **this repo's** | 0.014 | 0.030 | 0.011 | 0.026 | 0.280 |
| 1:8, HTJ2K, same size: OpenJPH | 0.034 | 0.104 | 0.033 | 0.091 | 1.07 |
| 1:2, HTJ2K, lossless: **this repo's** | 0.080 | 0.249 | 0.073 | 0.210 | 3.04 |
| 1:2, HTJ2K, lossless: OpenJPH | 0.259 | 1.19 | 0.251 | 0.911 | 15.4 |
| 1:4, HTJ2K, lossless: **this repo's** | 0.027 | 0.075 | 0.025 | 0.062 | 0.811 |
| 1:4, HTJ2K, lossless: OpenJPH | 0.089 | 0.320 | 0.082 | 0.265 | 3.88 |
| 1:8, HTJ2K, lossless: **this repo's** | 0.010 | 0.025 | 0.011 | 0.021 | 0.228 |
| 1:8, HTJ2K, lossless: OpenJPH | 0.032 | 0.095 | 0.030 | 0.079 | 0.993 |
| 1:2, JPEG: libjpeg-turbo | 0.111 | 0.855 | 0.079 | 0.627 | 11.0 |
| 1:4, JPEG: libjpeg-turbo | 0.096 | 0.788 | 0.068 | 0.582 | 10.2 |
| 1:8, JPEG: libjpeg-turbo | 0.083 | 0.701 | 0.062 | 0.517 | 9.11 |

## Module, memory and first picture

In fresh processes. *First picture*: from the module's bytes to the pixels of one 512 px tile. *Memory*: what holds data in WebAssembly memory afterwards,
and in brackets how much is reserved.

|  | module, KB | download with gzip, KB | with brotli, KB | first picture, ms | memory for the tile, MB | for 2268 x 1512, MB |
|---|--:|--:|--:|--:|--:|--:|
| JPEG XL: **this repo's** | 80.2 | 36.7 | 31.4 | 6.2 | 1.4 (5.5) | 12.0 (15.9) |
| JPEG XL: libjxl | 1093 | 391 | 288 | 25.0 | 3.9 (16.3) | 33.7 (40.3) |
| HTJ2K: **this repo's** | 53.9 | 30.2 | 26.5 | 5.1 | 0.9 (0.9) | 3.0 (3.3) |
| HTJ2K: OpenJPH | 300 | 112 | 91.3 | 16.7 | 2.5 (50.0) | 17.8 (50.0) |

Downloads include the JavaScript that belongs to the module.
