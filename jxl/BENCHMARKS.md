# Benchmarks of the JPEG XL decoder

Written by `node bench/jxl/compare.mjs`, which measures everything again. Do not edit. [README.md](README.md#results) says what follows from it.
Last runs, UTC: native 2026-12-28 05:02, wasm 2026-12-28 05:03, chrome 2026-12-29 14:48, safari 2026-12-28 05:06, modules 2026-12-29 14:49. On Apple M2, node 26.8.2, Darwin 27.2.0. One thread each, except for Chrome's own decoders.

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
| WebP, lossless | 29.3 | 407 | 19.8 | 157 | 5182 |
| JPEG 2000, lossless | 35.7 | 405 | 22.8 | 177 | 5106 |
| PNG | 36.7 | 504 | 34.7 | 206 | 6509 |
| HTJ2K, same size: difference from the JPEG | 42.2 dB | 35.4 dB | 44.6 dB | 38.5 dB | 36.6 dB |

- *JPEG XL* files are made from the JPEG files with `cjxl --lossless_jpeg=1`, and give them back byte for byte. *With steps*: `--progressive_ac`.
  *Gradient*: also `--faster_decoding=1`.
- *HTJ2K* files are made by OpenJPH from the pixels of the JPEG files. *Same size* means as large as JPEG XL with steps. These lose quality a second time.
- *WebP*, *JPEG 2000* and *PNG* files hold the same pixels without loss, made by Pillow at its strongest settings.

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

In node, whose engine is Chrome's. *libjxl* and *OpenJPH* are Cornerstone's npm packages, `codec-libjxl` 1.2.1 and `codec-openjph` 2.4.12, both with SIMD. *jSquash* is
libjxl as well, from the npm package `@jsquash/jxl` 1.3.0, without SIMD. *jxl-rs* 0.8.0, the project behind Chrome's and Firefox's decoders, and *jxl-oxide*
0.12.6 are compiled here with SIMD, because their npm packages only hand out PNG files. All give the same pictures as libjxl, with no value more than 1 off.
jxl-oxide works out its tables anew for every picture, which takes it about 15 ms.

| full size, ms | slide tiles, 240 and 256 px | tissue tiles, 512 px | ultrasound, 320 x 240 | ultrasound, 640 x 480 | tissue, 2268 x 1512 |
|---|--:|--:|--:|--:|--:|
| JPEG XL with steps: **this repo's** | 0.352 | 1.90 | 0.333 | 1.61 | 23.6 |
| JPEG XL with steps: libjxl | 0.827 | 4.45 | 0.844 | 4.22 | 59.3 |
| JPEG XL with steps: jxl-rs | 0.876 | 5.05 | 0.903 | 4.27 | 66.1 |
| JPEG XL with steps: jxl-oxide | 17.5 | 26.1 | 18.1 | 26.5 | 152.4 |
| JPEG XL with steps: jSquash | 4.14 | 18.7 | 5.03 | 20.9 | 246.0 |
| JPEG XL, plain: **this repo's** | 0.293 | 1.55 | 0.264 | 1.38 | 20.7 |
| JPEG XL, plain: libjxl | 0.708 | 4.03 | 0.729 | 3.83 | 54.0 |
| JPEG XL, plain: jxl-rs | 0.715 | 4.52 | 0.744 | 3.77 | 60.1 |
| JPEG XL, plain: jxl-oxide | 17.5 | 25.6 | 17.9 | 26.0 | 148.4 |
| JPEG XL, plain: jSquash | 4.00 | 18.2 | 4.91 | 20.5 | 241.0 |
| JPEG XL with steps, gradient: **this repo's** | 0.321 | 1.77 | 0.313 | 1.48 | 21.9 |
| JPEG XL with steps, gradient: libjxl | 0.791 | 4.21 | 0.818 | 4.00 | 53.8 |
| HTJ2K, same size: **this repo's** | 0.252 | 1.51 | 0.252 | 1.15 | 19.1 |
| HTJ2K, same size: OpenJPH | 0.738 | 4.09 | 0.799 | 3.77 | 51.9 |
| HTJ2K, lossless: **this repo's** | 0.323 | 1.14 | 0.278 | 0.855 | 14.2 |
| HTJ2K, lossless: OpenJPH | 1.03 | 4.52 | 1.10 | 3.64 | 58.5 |

| subresolutions, ms | slide tiles, 240 and 256 px | tissue tiles, 512 px | ultrasound, 320 x 240 | ultrasound, 640 x 480 | tissue, 2268 x 1512 |
|---|--:|--:|--:|--:|--:|
| 1:2, JPEG XL with steps: **this repo's** | 0.264 | 1.45 | 0.210 | 0.879 | 18.2 |
| 1:4, JPEG XL with steps: **this repo's** | 0.190 | 0.852 | 0.142 | 0.556 | 10.7 |
| 1:8, JPEG XL with steps: **this repo's** | 0.066 | 0.270 | 0.047 | 0.221 | 3.25 |
| 1:2, JPEG XL, plain: **this repo's** | 0.286 | 1.57 | 0.209 | 1.24 | 21.0 |
| 1:4, JPEG XL, plain: **this repo's** | 0.269 | 1.40 | 0.192 | 1.15 | 18.6 |
| 1:8, JPEG XL, plain: **this repo's** | 0.064 | 0.269 | 0.046 | 0.221 | 3.24 |
| 1:2, JPEG XL with steps, gradient: **this repo's** | 0.235 | 1.34 | 0.189 | 0.788 | 16.5 |
| 1:4, JPEG XL with steps, gradient: **this repo's** | 0.161 | 0.757 | 0.121 | 0.472 | 9.37 |
| 1:8, JPEG XL with steps, gradient: **this repo's** | 0.041 | 0.183 | 0.030 | 0.137 | 2.06 |
| 1:2, HTJ2K, same size: **this repo's** | 0.112 | 0.504 | 0.089 | 0.348 | 6.30 |
| 1:4, HTJ2K, same size: **this repo's** | 0.044 | 0.130 | 0.033 | 0.103 | 1.44 |
| 1:8, HTJ2K, same size: **this repo's** | 0.018 | 0.042 | 0.015 | 0.036 | 0.355 |
| 1:2, HTJ2K, same size: OpenJPH | 0.280 | 1.29 | 0.269 | 1.18 | 16.3 |
| 1:4, HTJ2K, same size: OpenJPH | 0.104 | 0.350 | 0.105 | 0.351 | 4.14 |
| 1:8, HTJ2K, same size: OpenJPH | 0.043 | 0.111 | 0.045 | 0.108 | 1.08 |
| 1:2, HTJ2K, lossless: **this repo's** | 0.096 | 0.301 | 0.088 | 0.254 | 3.67 |
| 1:4, HTJ2K, lossless: **this repo's** | 0.033 | 0.091 | 0.032 | 0.079 | 0.997 |
| 1:8, HTJ2K, lossless: **this repo's** | 0.014 | 0.032 | 0.015 | 0.029 | 0.285 |
| 1:2, HTJ2K, lossless: OpenJPH | 0.295 | 1.19 | 0.322 | 1.12 | 15.0 |
| 1:4, HTJ2K, lossless: OpenJPH | 0.099 | 0.328 | 0.105 | 0.320 | 3.95 |
| 1:8, HTJ2K, lossless: OpenJPH | 0.040 | 0.106 | 0.043 | 0.099 | 1.11 |

## In Chrome

WebAssembly again, and Chrome's own decoders behind `createImageBitmap`. These work outside the page's thread, and seem to share large pictures among several:
the largest takes them less time than libjxl needs natively.

| full size, ms | slide tiles, 240 and 256 px | tissue tiles, 512 px | ultrasound, 320 x 240 | ultrasound, 640 x 480 | tissue, 2268 x 1512 |
|---|--:|--:|--:|--:|--:|
| JPEG XL with steps: **this repo's** | 0.344 | 1.86 | 0.323 | 1.57 | 23.2 |
| JPEG XL with steps: libjxl | 0.823 | 4.39 | 0.830 | 4.20 | 58.7 |
| JPEG XL with steps: jxl-rs | 0.869 | 5.00 | 0.873 | 4.20 | 65.6 |
| JPEG XL with steps: jxl-oxide | 17.5 | 26.0 | 18.1 | 26.4 | 153.1 |
| JPEG XL with steps: jSquash | 4.26 | 19.3 | 5.20 | 21.5 | 250.5 |
| JPEG XL with steps: Chrome's own | 0.773 | 2.72 | 0.823 | 2.10 | 20.4 |
| JPEG XL, plain: **this repo's** | 0.287 | 1.52 | 0.257 | 1.34 | 20.4 |
| JPEG XL, plain: libjxl | 0.704 | 3.97 | 0.703 | 3.77 | 53.7 |
| JPEG XL, plain: Chrome's own | 0.658 | 2.34 | 0.657 | 1.80 | 18.9 |
| JPEG XL with steps, gradient: **this repo's** | 0.317 | 1.73 | 0.302 | 1.43 | 21.3 |
| JPEG XL with steps, gradient: libjxl | 0.785 | 4.15 | 0.797 | 3.90 | 52.3 |
| JPEG XL with steps, gradient: Chrome's own | 0.712 | 2.41 | 0.743 | 1.82 | 16.4 |
| HTJ2K, same size: **this repo's** | 0.250 | 1.50 | 0.248 | 1.13 | 19.0 |
| HTJ2K, same size: OpenJPH | 0.731 | 4.02 | 0.790 | 3.77 | 52.6 |
| HTJ2K, lossless: **this repo's** | 0.317 | 1.12 | 0.270 | 0.833 | 14.3 |
| HTJ2K, lossless: OpenJPH | 1.02 | 4.49 | 1.10 | 3.63 | 59.4 |
| JPEG: Chrome's own | 0.283 | 1.38 | 0.230 | 1.19 | 16.5 |

| subresolutions, ms | slide tiles, 240 and 256 px | tissue tiles, 512 px | ultrasound, 320 x 240 | ultrasound, 640 x 480 | tissue, 2268 x 1512 |
|---|--:|--:|--:|--:|--:|
| 1:2, JPEG XL with steps: **this repo's** | 0.258 | 1.41 | 0.205 | 0.850 | 17.4 |
| 1:4, JPEG XL with steps: **this repo's** | 0.183 | 0.833 | 0.138 | 0.533 | 10.3 |
| 1:8, JPEG XL with steps: **this repo's** | 0.065 | 0.265 | 0.047 | 0.217 | 3.20 |
| 1:2, HTJ2K, same size: **this repo's** | 0.113 | 0.508 | 0.089 | 0.350 | 6.30 |
| 1:4, HTJ2K, same size: **this repo's** | 0.044 | 0.130 | 0.033 | 0.102 | 1.43 |
| 1:8, HTJ2K, same size: **this repo's** | 0.018 | 0.041 | 0.015 | 0.036 | 0.355 |
| 1:2, HTJ2K, lossless: **this repo's** | 0.095 | 0.297 | 0.087 | 0.248 | 3.60 |
| 1:4, HTJ2K, lossless: **this repo's** | 0.033 | 0.090 | 0.032 | 0.078 | 0.973 |
| 1:8, HTJ2K, lossless: **this repo's** | 0.014 | 0.032 | 0.014 | 0.029 | 0.283 |

## In Safari's engine

The same modules in JavaScriptCore on the same machine, without a browser. iPhones have this engine too, but none was measured.

| full size, ms | slide tiles, 240 and 256 px | tissue tiles, 512 px | ultrasound, 320 x 240 | ultrasound, 640 x 480 | tissue, 2268 x 1512 |
|---|--:|--:|--:|--:|--:|
| JPEG XL with steps: **this repo's** | 0.359 | 1.95 | 0.331 | 1.61 | 24.1 |
| JPEG XL, plain: **this repo's** | 0.302 | 1.59 | 0.257 | 1.37 | 21.0 |
| JPEG XL with steps, gradient: **this repo's** | 0.325 | 1.80 | 0.306 | 1.45 | 22.0 |
| HTJ2K, same size: **this repo's** | 0.245 | 1.46 | 0.245 | 1.12 | 18.6 |
| HTJ2K, lossless: **this repo's** | 0.321 | 1.15 | 0.275 | 0.857 | 14.5 |

| subresolutions, ms | slide tiles, 240 and 256 px | tissue tiles, 512 px | ultrasound, 320 x 240 | ultrasound, 640 x 480 | tissue, 2268 x 1512 |
|---|--:|--:|--:|--:|--:|
| 1:2, JPEG XL with steps: **this repo's** | 0.265 | 1.41 | 0.211 | 0.867 | 17.4 |
| 1:4, JPEG XL with steps: **this repo's** | 0.198 | 0.873 | 0.148 | 0.573 | 10.9 |
| 1:8, JPEG XL with steps: **this repo's** | 0.072 | 0.289 | 0.051 | 0.238 | 3.47 |
| 1:2, JPEG XL, plain: **this repo's** | 0.289 | 1.53 | 0.211 | 1.23 | 20.4 |
| 1:4, JPEG XL, plain: **this repo's** | 0.280 | 1.43 | 0.199 | 1.18 | 19.0 |
| 1:8, JPEG XL, plain: **this repo's** | 0.069 | 0.288 | 0.049 | 0.238 | 3.47 |
| 1:2, JPEG XL with steps, gradient: **this repo's** | 0.230 | 1.28 | 0.187 | 0.760 | 15.5 |
| 1:4, JPEG XL with steps, gradient: **this repo's** | 0.165 | 0.765 | 0.124 | 0.472 | 9.42 |
| 1:8, JPEG XL with steps, gradient: **this repo's** | 0.043 | 0.192 | 0.031 | 0.143 | 2.15 |
| 1:2, HTJ2K, same size: **this repo's** | 0.108 | 0.487 | 0.087 | 0.340 | 6.12 |
| 1:4, HTJ2K, same size: **this repo's** | 0.043 | 0.127 | 0.032 | 0.101 | 1.40 |
| 1:8, HTJ2K, same size: **this repo's** | 0.017 | 0.041 | 0.015 | 0.035 | 0.348 |
| 1:2, HTJ2K, lossless: **this repo's** | 0.095 | 0.302 | 0.087 | 0.255 | 3.72 |
| 1:4, HTJ2K, lossless: **this repo's** | 0.033 | 0.093 | 0.032 | 0.079 | 1.02 |
| 1:8, HTJ2K, lossless: **this repo's** | 0.014 | 0.033 | 0.014 | 0.029 | 0.291 |

## Native

libjxl `191cf7e1`, jxl-rs 0.8.0, jxl-oxide 0.12.6, OpenJPH 0.33.0 and libjpeg-turbo 3.2.1, compiled for this machine. libjxl has no subresolutions: the time at 1:8 is that of
its first preview, at full size. libjpeg-turbo has them, but needs the whole file for each.

| full size, ms | slide tiles, 240 and 256 px | tissue tiles, 512 px | ultrasound, 320 x 240 | ultrasound, 640 x 480 | tissue, 2268 x 1512 |
|---|--:|--:|--:|--:|--:|
| JPEG XL with steps: **this repo's** | 0.264 | 1.50 | 0.237 | 1.22 | 18.8 |
| JPEG XL with steps: libjxl | 0.656 | 3.54 | 0.641 | 3.27 | 47.6 |
| JPEG XL with steps: jxl-rs | 0.610 | 3.66 | 0.589 | 2.86 | 49.4 |
| JPEG XL with steps: jxl-oxide | 4.71 | 10.8 | 4.87 | 10.7 | 100.9 |
| JPEG XL, plain: **this repo's** | 0.223 | 1.22 | 0.185 | 1.04 | 16.5 |
| JPEG XL, plain: libjxl | 0.551 | 3.21 | 0.547 | 2.92 | 43.5 |
| JPEG XL, plain: jxl-rs | 0.480 | 3.19 | 0.469 | 2.51 | 43.5 |
| JPEG XL, plain: jxl-oxide | 4.68 | 10.3 | 4.75 | 10.3 | 98.1 |
| JPEG XL with steps, gradient: **this repo's** | 0.238 | 1.39 | 0.218 | 1.10 | 17.1 |
| JPEG XL with steps, gradient: libjxl | 0.620 | 3.33 | 0.619 | 3.04 | 41.4 |
| HTJ2K, same size: **this repo's** | 0.195 | 1.18 | 0.189 | 0.908 | 15.3 |
| HTJ2K, same size: OpenJPH | 0.513 | 3.07 | 0.543 | 2.78 | 39.1 |
| HTJ2K, lossless: **this repo's** | 0.267 | 0.916 | 0.219 | 0.691 | 11.6 |
| HTJ2K, lossless: OpenJPH | 0.828 | 4.46 | 0.827 | 2.87 | 59.0 |
| JPEG: libjpeg-turbo | 0.149 | 0.961 | 0.105 | 0.748 | 12.5 |

| subresolutions, ms | slide tiles, 240 and 256 px | tissue tiles, 512 px | ultrasound, 320 x 240 | ultrasound, 640 x 480 | tissue, 2268 x 1512 |
|---|--:|--:|--:|--:|--:|
| 1:2, JPEG XL with steps: **this repo's** | 0.193 | 1.05 | 0.149 | 0.647 | 13.2 |
| 1:4, JPEG XL with steps: **this repo's** | 0.142 | 0.653 | 0.102 | 0.418 | 8.24 |
| 1:8, JPEG XL with steps: **this repo's** | 0.051 | 0.224 | 0.036 | 0.183 | 2.75 |
| 1:8, JPEG XL with steps: libjxl | 0.425 | 1.75 | 0.397 | 1.64 | 22.5 |
| 1:8, JPEG XL, plain: **this repo's** | 0.050 | 0.223 | 0.035 | 0.183 | 2.75 |
| 1:8, JPEG XL, plain: libjxl | 0.549 | 1.75 | 0.397 | 1.65 | 22.4 |
| 1:8, JPEG XL with steps, gradient: **this repo's** | 0.029 | 0.144 | 0.020 | 0.108 | 1.65 |
| 1:8, JPEG XL with steps, gradient: libjxl | 0.394 | 1.63 | 0.377 | 1.54 | 20.9 |
| 1:2, HTJ2K, same size: **this repo's** | 0.088 | 0.396 | 0.068 | 0.272 | 5.06 |
| 1:2, HTJ2K, same size: OpenJPH | 0.213 | 1.13 | 0.196 | 0.955 | 14.2 |
| 1:4, HTJ2K, same size: **this repo's** | 0.035 | 0.099 | 0.025 | 0.077 | 1.13 |
| 1:4, HTJ2K, same size: OpenJPH | 0.083 | 0.344 | 0.079 | 0.286 | 4.19 |
| 1:8, HTJ2K, same size: **this repo's** | 0.013 | 0.030 | 0.011 | 0.025 | 0.274 |
| 1:8, HTJ2K, same size: OpenJPH | 0.033 | 0.101 | 0.032 | 0.088 | 1.06 |
| 1:2, HTJ2K, lossless: **this repo's** | 0.077 | 0.243 | 0.071 | 0.204 | 2.94 |
| 1:2, HTJ2K, lossless: OpenJPH | 0.252 | 1.15 | 0.244 | 0.886 | 14.9 |
| 1:4, HTJ2K, lossless: **this repo's** | 0.026 | 0.072 | 0.025 | 0.061 | 0.793 |
| 1:4, HTJ2K, lossless: OpenJPH | 0.086 | 0.310 | 0.080 | 0.258 | 3.77 |
| 1:8, HTJ2K, lossless: **this repo's** | 0.010 | 0.024 | 0.011 | 0.021 | 0.222 |
| 1:8, HTJ2K, lossless: OpenJPH | 0.031 | 0.092 | 0.029 | 0.076 | 0.966 |
| 1:2, JPEG: libjpeg-turbo | 0.108 | 0.832 | 0.077 | 0.609 | 10.8 |
| 1:4, JPEG: libjpeg-turbo | 0.094 | 0.766 | 0.066 | 0.567 | 9.94 |
| 1:8, JPEG: libjpeg-turbo | 0.081 | 0.683 | 0.060 | 0.503 | 8.88 |

## Module, memory and first picture

In fresh processes. *First picture*: from the module's bytes to the pixels of one 512 px tile. *Memory*: the file and the
picture in JavaScript, which every decoder here needs, and what holds data in WebAssembly memory afterwards. *Of that in WebAssembly*: only the latter, and in
brackets how much is reserved. All decoders for JPEG XL here hold the file and the picture there a second time.

|  | module, KB | download with gzip, KB | with brotli, KB | first picture, ms | memory for the tile, MB | of that in WebAssembly | for 2268 x 1512, MB | of that in WebAssembly |
|---|--:|--:|--:|--:|--:|--:|--:|--:|
| JPEG XL: **this repo's** | 80.2 | 36.7 | 31.3 | 6.0 | 2.2 | 1.4 (5.5) | 22.7 | 12.0 (15.9) |
| JPEG XL: libjxl | 1093 | 391 | 288 | 25.1 | 4.7 | 3.9 (16.3) | 44.4 | 33.7 (40.3) |
| JPEG XL: jSquash | 849 | 328 | 241 | 52.8 | 19.1 | 18.0 (23.2) | 138.7 | 124.8 (147.9) |
| JPEG XL: jxl-rs | 1409 | 470 | 358 | 52.8 | 4.9 | 4.1 (5.3) | 26.5 | 15.8 (17.6) |
| JPEG XL: jxl-oxide | 1324 | 521 | 345 | 83.0 | 9.3 | 8.4 (10.0) | 106.0 | 95.3 (100.8) |
| HTJ2K: **this repo's** | 55.1 | 30.8 | 27.1 | 5.2 | 1.7 | 0.9 (0.9) | 13.7 | 3.0 (3.3) |
| HTJ2K: OpenJPH | 300 | 112 | 91.3 | 16.6 | 3.3 | 2.5 (50.0) | 28.5 | 17.8 (50.0) |

Downloads include the JavaScript that belongs to the module.
