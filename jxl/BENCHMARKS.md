# Benchmarks of the JPEG XL decoder

Written by `node bench/jxl/compare.mjs`, which measures everything again. Do not edit. [README.md](README.md#results) says what follows from it.
Last runs, UTC: native 2026-12-27 06:00, wasm 2026-12-27 06:00, chrome 2026-12-27 06:01, safari 2026-12-27 06:01, modules 2026-12-27 06:02. On Apple M2, node 26.8.2, Darwin 27.2.0. One thread each, except for Chrome's own decoders.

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
| JPEG XL with steps: **this repo's** | 0.530 | 3.28 | 0.497 | 2.39 | 42.3 |
| JPEG XL with steps: libjxl | 0.847 | 4.52 | 0.916 | 4.21 | 59.7 |
| JPEG XL, plain: **this repo's** | 0.398 | 2.44 | 0.364 | 1.94 | 33.3 |
| JPEG XL, plain: libjxl | 0.713 | 4.03 | 0.728 | 3.79 | 56.2 |
| JPEG XL with steps, gradient: **this repo's** | 0.487 | 3.02 | 0.470 | 2.16 | 41.0 |
| JPEG XL with steps, gradient: libjxl | 0.797 | 4.25 | 0.819 | 3.95 | 54.6 |
| HTJ2K, same size: **this repo's** | 0.256 | 1.53 | 0.253 | 1.15 | 20.3 |
| HTJ2K, same size: OpenJPH | 0.745 | 4.52 | 0.810 | 3.76 | 55.9 |
| HTJ2K, lossless: **this repo's** | 0.340 | 1.23 | 0.279 | 0.862 | 14.7 |
| HTJ2K, lossless: OpenJPH | 1.04 | 4.88 | 1.12 | 3.65 | 59.3 |

| smaller sizes, ms | slide tiles, 240 and 256 px | tissue tiles, 512 px | ultrasound, 320 x 240 | ultrasound, 640 x 480 | tissue, 2268 x 1512 |
|---|--:|--:|--:|--:|--:|
| 1:2, JPEG XL with steps: **this repo's** | 0.344 | 2.02 | 0.287 | 1.16 | 25.1 |
| 1:4, JPEG XL with steps: **this repo's** | 0.249 | 1.21 | 0.192 | 0.743 | 14.9 |
| 1:8, JPEG XL with steps: **this repo's** | 0.085 | 0.351 | 0.056 | 0.267 | 4.14 |
| 1:2, JPEG XL, plain: **this repo's** | 0.336 | 1.98 | 0.272 | 1.56 | 26.4 |
| 1:4, JPEG XL, plain: **this repo's** | 0.323 | 1.92 | 0.237 | 1.49 | 25.5 |
| 1:8, JPEG XL, plain: **this repo's** | 0.079 | 0.347 | 0.052 | 0.268 | 4.14 |
| 1:2, JPEG XL with steps, gradient: **this repo's** | 0.304 | 1.83 | 0.263 | 1.03 | 25.7 |
| 1:4, JPEG XL with steps, gradient: **this repo's** | 0.205 | 1.09 | 0.164 | 0.636 | 14.2 |
| 1:8, JPEG XL with steps, gradient: **this repo's** | 0.055 | 0.247 | 0.036 | 0.172 | 2.92 |
| 1:2, HTJ2K, same size: **this repo's** | 0.114 | 0.513 | 0.091 | 0.350 | 6.75 |
| 1:4, HTJ2K, same size: **this repo's** | 0.045 | 0.132 | 0.035 | 0.104 | 1.54 |
| 1:8, HTJ2K, same size: **this repo's** | 0.018 | 0.046 | 0.016 | 0.036 | 0.382 |
| 1:2, HTJ2K, same size: OpenJPH | 0.284 | 1.39 | 0.275 | 1.18 | 16.9 |
| 1:4, HTJ2K, same size: OpenJPH | 0.107 | 0.378 | 0.106 | 0.351 | 4.20 |
| 1:8, HTJ2K, same size: OpenJPH | 0.044 | 0.118 | 0.045 | 0.108 | 1.10 |
| 1:2, HTJ2K, lossless: **this repo's** | 0.098 | 0.322 | 0.088 | 0.255 | 3.72 |
| 1:4, HTJ2K, lossless: **this repo's** | 0.034 | 0.098 | 0.032 | 0.079 | 1.03 |
| 1:8, HTJ2K, lossless: **this repo's** | 0.014 | 0.035 | 0.015 | 0.029 | 0.286 |
| 1:2, HTJ2K, lossless: OpenJPH | 0.299 | 1.21 | 0.354 | 1.12 | 15.3 |
| 1:4, HTJ2K, lossless: OpenJPH | 0.101 | 0.335 | 0.108 | 0.320 | 4.01 |
| 1:8, HTJ2K, lossless: OpenJPH | 0.042 | 0.109 | 0.046 | 0.100 | 1.13 |

## In Chrome

WebAssembly again, and Chrome's own decoders behind `createImageBitmap`. These work outside the page's thread, and seem to share large pictures among several:
the largest takes them less time than libjxl needs natively.

| full size, ms | slide tiles, 240 and 256 px | tissue tiles, 512 px | ultrasound, 320 x 240 | ultrasound, 640 x 480 | tissue, 2268 x 1512 |
|---|--:|--:|--:|--:|--:|
| JPEG XL with steps: **this repo's** | 0.554 | 3.15 | 0.480 | 2.35 | 45.0 |
| JPEG XL with steps: libjxl | 0.912 | 4.40 | 0.827 | 4.20 | 62.3 |
| JPEG XL with steps: Chrome's own | 0.781 | 2.62 | 0.783 | 2.00 | 18.9 |
| JPEG XL, plain: **this repo's** | 0.392 | 2.37 | 0.357 | 1.92 | 32.9 |
| JPEG XL, plain: libjxl | 0.723 | 3.96 | 0.710 | 3.73 | 54.2 |
| JPEG XL, plain: Chrome's own | 0.642 | 2.37 | 0.640 | 1.77 | 17.5 |
| JPEG XL with steps, gradient: **this repo's** | 0.481 | 2.96 | 0.460 | 2.13 | 37.3 |
| JPEG XL with steps, gradient: libjxl | 0.812 | 4.17 | 0.813 | 3.90 | 52.9 |
| JPEG XL with steps, gradient: Chrome's own | 0.704 | 2.38 | 0.733 | 1.75 | 16.0 |
| HTJ2K, same size: **this repo's** | 0.271 | 1.57 | 0.267 | 1.21 | 19.9 |
| HTJ2K, same size: OpenJPH | 0.750 | 4.11 | 0.803 | 3.77 | 51.8 |
| HTJ2K, lossless: **this repo's** | 0.358 | 1.17 | 0.292 | 0.875 | 14.9 |
| HTJ2K, lossless: OpenJPH | 1.12 | 4.53 | 1.11 | 3.67 | 58.9 |
| JPEG: Chrome's own | 0.292 | 1.43 | 0.245 | 1.22 | 17.4 |

| smaller sizes, ms | slide tiles, 240 and 256 px | tissue tiles, 512 px | ultrasound, 320 x 240 | ultrasound, 640 x 480 | tissue, 2268 x 1512 |
|---|--:|--:|--:|--:|--:|
| 1:2, JPEG XL with steps: **this repo's** | 0.342 | 1.98 | 0.287 | 1.16 | 25.2 |
| 1:4, JPEG XL with steps: **this repo's** | 0.248 | 1.20 | 0.183 | 0.727 | 14.9 |
| 1:8, JPEG XL with steps: **this repo's** | 0.088 | 0.347 | 0.056 | 0.267 | 4.13 |

## In Safari's engine

The same modules in JavaScriptCore on the same machine, without a browser. iPhones have this engine too, but none was measured.

| full size, ms | slide tiles, 240 and 256 px | tissue tiles, 512 px | ultrasound, 320 x 240 | ultrasound, 640 x 480 | tissue, 2268 x 1512 |
|---|--:|--:|--:|--:|--:|
| JPEG XL with steps: **this repo's** | 0.538 | 3.23 | 0.511 | 2.35 | 40.4 |
| JPEG XL, plain: **this repo's** | 0.385 | 2.53 | 0.364 | 1.90 | 32.1 |
| JPEG XL with steps, gradient: **this repo's** | 0.465 | 2.94 | 0.457 | 2.07 | 35.4 |
| HTJ2K, same size: **this repo's** | 0.247 | 1.68 | 0.247 | 1.12 | 19.0 |
| HTJ2K, lossless: **this repo's** | 0.324 | 1.30 | 0.283 | 0.857 | 14.6 |

| smaller sizes, ms | slide tiles, 240 and 256 px | tissue tiles, 512 px | ultrasound, 320 x 240 | ultrasound, 640 x 480 | tissue, 2268 x 1512 |
|---|--:|--:|--:|--:|--:|
| 1:2, JPEG XL with steps: **this repo's** | 0.362 | 2.15 | 0.313 | 1.21 | 25.9 |
| 1:4, JPEG XL with steps: **this repo's** | 0.253 | 1.37 | 0.207 | 0.793 | 16.1 |
| 1:8, JPEG XL with steps: **this repo's** | 0.099 | 0.445 | 0.072 | 0.326 | 5.18 |
| 1:2, JPEG XL, plain: **this repo's** | 0.343 | 2.28 | 0.285 | 1.63 | 27.6 |
| 1:4, JPEG XL, plain: **this repo's** | 0.339 | 2.17 | 0.269 | 1.57 | 26.6 |
| 1:8, JPEG XL, plain: **this repo's** | 0.095 | 0.432 | 0.067 | 0.324 | 5.08 |
| 1:2, JPEG XL with steps, gradient: **this repo's** | 0.308 | 2.00 | 0.261 | 1.03 | 22.8 |
| 1:4, JPEG XL with steps, gradient: **this repo's** | 0.206 | 1.25 | 0.168 | 0.636 | 13.6 |
| 1:8, JPEG XL with steps, gradient: **this repo's** | 0.057 | 0.287 | 0.038 | 0.179 | 2.92 |
| 1:2, HTJ2K, same size: **this repo's** | 0.109 | 0.550 | 0.090 | 0.340 | 6.50 |
| 1:4, HTJ2K, same size: **this repo's** | 0.043 | 0.145 | 0.033 | 0.101 | 1.41 |
| 1:8, HTJ2K, same size: **this repo's** | 0.017 | 0.046 | 0.015 | 0.035 | 0.351 |
| 1:2, HTJ2K, lossless: **this repo's** | 0.103 | 0.326 | 0.088 | 0.255 | 3.77 |
| 1:4, HTJ2K, lossless: **this repo's** | 0.034 | 0.100 | 0.032 | 0.079 | 1.02 |
| 1:8, HTJ2K, lossless: **this repo's** | 0.015 | 0.038 | 0.015 | 0.029 | 0.291 |

## Native

libjxl `191cf7e1`, OpenJPH 0.33.0 and libjpeg-turbo 3.2.1, compiled for this machine. libjxl has no smaller sizes: the time at 1:8 is that of its first preview, at full
size. libjpeg-turbo has them, but needs the whole file for each.

| full size, ms | slide tiles, 240 and 256 px | tissue tiles, 512 px | ultrasound, 320 x 240 | ultrasound, 640 x 480 | tissue, 2268 x 1512 |
|---|--:|--:|--:|--:|--:|
| JPEG XL with steps: **this repo's** | 0.368 | 2.35 | 0.334 | 1.87 | 31.7 |
| JPEG XL with steps: libjxl | 0.647 | 3.54 | 0.647 | 3.36 | 47.6 |
| JPEG XL, plain: **this repo's** | 0.279 | 1.75 | 0.241 | 1.41 | 26.4 |
| JPEG XL, plain: libjxl | 0.555 | 3.19 | 0.549 | 3.00 | 43.9 |
| JPEG XL with steps, gradient: **this repo's** | 0.339 | 2.18 | 0.313 | 1.58 | 29.3 |
| JPEG XL with steps, gradient: libjxl | 0.639 | 3.32 | 0.621 | 3.14 | 42.8 |
| HTJ2K, same size: **this repo's** | 0.195 | 1.18 | 0.189 | 0.962 | 15.4 |
| HTJ2K, same size: OpenJPH | 0.513 | 3.06 | 0.542 | 2.82 | 39.1 |
| HTJ2K, lossless: **this repo's** | 0.266 | 0.916 | 0.218 | 0.694 | 11.7 |
| HTJ2K, lossless: OpenJPH | 0.829 | 4.46 | 0.826 | 2.98 | 59.5 |
| JPEG: libjpeg-turbo | 0.148 | 0.958 | 0.105 | 0.777 | 12.6 |

| smaller sizes, ms | slide tiles, 240 and 256 px | tissue tiles, 512 px | ultrasound, 320 x 240 | ultrasound, 640 x 480 | tissue, 2268 x 1512 |
|---|--:|--:|--:|--:|--:|
| 1:2, JPEG XL with steps: **this repo's** | 0.245 | 1.51 | 0.200 | 0.916 | 19.6 |
| 1:4, JPEG XL with steps: **this repo's** | 0.164 | 0.891 | 0.121 | 0.564 | 11.2 |
| 1:8, JPEG XL with steps: **this repo's** | 0.059 | 0.279 | 0.041 | 0.228 | 3.37 |
| 1:8, JPEG XL with steps: libjxl | 0.426 | 1.76 | 0.408 | 1.68 | 22.8 |
| 1:8, JPEG XL, plain: **this repo's** | 0.058 | 0.278 | 0.039 | 0.219 | 3.50 |
| 1:8, JPEG XL, plain: libjxl | 0.554 | 1.75 | 0.399 | 1.70 | 22.8 |
| 1:8, JPEG XL with steps, gradient: **this repo's** | 0.035 | 0.167 | 0.023 | 0.127 | 1.99 |
| 1:8, JPEG XL with steps, gradient: libjxl | 0.395 | 1.64 | 0.384 | 1.60 | 21.1 |
| 1:2, HTJ2K, same size: **this repo's** | 0.088 | 0.396 | 0.068 | 0.278 | 5.09 |
| 1:2, HTJ2K, same size: OpenJPH | 0.212 | 1.12 | 0.195 | 0.972 | 14.3 |
| 1:4, HTJ2K, same size: **this repo's** | 0.035 | 0.099 | 0.025 | 0.078 | 1.14 |
| 1:4, HTJ2K, same size: OpenJPH | 0.083 | 0.344 | 0.080 | 0.288 | 4.18 |
| 1:8, HTJ2K, same size: **this repo's** | 0.013 | 0.030 | 0.011 | 0.027 | 0.275 |
| 1:8, HTJ2K, same size: OpenJPH | 0.033 | 0.101 | 0.032 | 0.096 | 1.06 |
| 1:2, HTJ2K, lossless: **this repo's** | 0.078 | 0.243 | 0.072 | 0.205 | 2.95 |
| 1:2, HTJ2K, lossless: OpenJPH | 0.252 | 1.15 | 0.244 | 0.898 | 14.9 |
| 1:4, HTJ2K, lossless: **this repo's** | 0.026 | 0.073 | 0.025 | 0.061 | 0.791 |
| 1:4, HTJ2K, lossless: OpenJPH | 0.086 | 0.311 | 0.080 | 0.262 | 3.80 |
| 1:8, HTJ2K, lossless: **this repo's** | 0.010 | 0.024 | 0.011 | 0.022 | 0.226 |
| 1:8, HTJ2K, lossless: OpenJPH | 0.031 | 0.092 | 0.030 | 0.082 | 0.971 |
| 1:2, JPEG: libjpeg-turbo | 0.108 | 0.833 | 0.077 | 0.627 | 10.9 |
| 1:4, JPEG: libjpeg-turbo | 0.094 | 0.765 | 0.066 | 0.575 | 10.0 |
| 1:8, JPEG: libjpeg-turbo | 0.081 | 0.683 | 0.060 | 0.533 | 8.91 |

## Module, memory and first picture

In fresh processes. *First picture*: from the module's bytes to the pixels of one 512 px tile. *Memory*: what holds data in WebAssembly memory afterwards,
and in brackets how much is reserved.

|  | module, KB | download with gzip, KB | with brotli, KB | first picture, ms | memory for the tile, MB | for 2268 x 1512, MB |
|---|--:|--:|--:|--:|--:|--:|
| JPEG XL: **this repo's** | 57.7 | 30.5 | 26.7 | 8.6 | 1.5 (5.1) | 12.1 (15.4) |
| JPEG XL: libjxl | 1093 | 391 | 288 | 25.1 | 3.9 (16.3) | 33.7 (40.3) |
| HTJ2K: **this repo's** | 53.9 | 30.2 | 26.6 | 5.1 | 0.9 (0.9) | 3.0 (3.3) |
| HTJ2K: OpenJPH | 300 | 112 | 91.3 | 16.7 | 2.5 (50.0) | 17.8 (50.0) |

Downloads include the JavaScript that belongs to the module.
