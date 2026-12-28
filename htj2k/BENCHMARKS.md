# Benchmarks

Written by `node bench/compare.mjs -m "what changed"`, which measures everything again and adds a line to the [history](#history). Do not edit.
Last run: 2026-12-28 04:04 UTC on Apple M2, node 26.8.2, Darwin 27.2.0. One thread everywhere.

Every decoder gets the same frames and gave the same pixels: identical for lossless frames, within 1 for lossy ones. Kakadu is missing because its licence
keeps it away from AI tools; `bench/kakadu.mjs` is there to compare it by hand.

## In the browser: WebAssembly in V8

Time and memory as multiples of this decoder's, so **2.00 is twice as slow, or twice as much memory**. Means over the frames below.

| decoder | language | lossless | lossy | quarter size | slow cores | download | memory |
|---|---|--:|--:|--:|--:|--:|--:|
| **this decoder** | Blood | **1.00** | **1.00** | **1.00** | **1.00** | **27 KB** | **1.00** |
| [OpenJPH](https://github.com/aous72/OpenJPH) 0.33.0 | C++ | 4.09 | 2.84 | 3.55 | 2.82 | 56 KB | 7.66 |
| OpenJPH 0.33.0, module in its repository | C++ | 5.70 | 3.99 | 4.85 | 4.11 | 41 KB | 3.41 |
| OpenJPH, npm package of [cornerstone.js](https://www.npmjs.com/package/@cornerstonejs/codec-openjph) 2.4.12 | C++ | 4.48 | 3.31 | 3.98 | 2.93 | 91 KB | 7.72 |
| [OpenHTJ2K](https://github.com/osamu620/OpenHTJ2K) `7a370ab8` | C++ | 3.25 | 1.85 | 2.98 | 2.34 | 101 KB | 7.95 |
| [PrimeJPEG](https://github.com/alam00000/PrimeJPEG) 0.1.5 | Rust | 3.63 | 5.44 | 3.70 | 3.36 | 880 KB | 11.45 |
| PrimeJPEG 0.1.5, decoder alone | Rust | 3.49 | 5.28 | 3.56 | 3.12 | 596 KB | 6.63 |
| [j2k](https://github.com/frames-sg/j2k) 0.15.1 | Rust | 2.35 | 8.35 | 3.69 | 3.90 | 529 KB | 7.10 |
| [nd-image-codecs](https://github.com/fideus-labs/nd-image-codecs) 0.4.0 | Rust | 3.29 | – | 2.94 | 2.50 | 34 KB | 15.86 |

- *Quarter size*: width and height divided by 4, from just the first bytes of the frame that this takes.
- *Slow cores*: the efficiency cores, as macOS gives them to background work, as a stand-in for a phone. Lossless, lossy and quarter size together.
  Their clock can double from one second to the next, so the decoders are compared round by round: trust the ratios, not the milliseconds.
- *Download*: module and JavaScript, brotli. *Memory*: what holds data in WebAssembly memory after one frame, with the coded frame.
- *PrimeJPEG 0.1.5* is its npm package, *OpenHTJ2K* its own WebAssembly build. The first OpenJPH was compiled here for speed. j2k and nd-image-codecs offer no
  WebAssembly build for plain frames, so their decoders were compiled here with a thin wrapper, like *PrimeJPEG, decoder alone*. A product might do better.
- The other decoders leave the whole image in WebAssembly memory, because that is how these builds hand it over. Only OpenJPH's own module gives out rows.
- OpenHTJ2K and PrimeJPEG also have builds with threads, for pages that are cross-origin isolated. Those were not measured.

## Native

Multiples of this decoder's native build. It is made from the same source as the WebAssembly module, which is the product.

| decoder | language | lossless | lossy | memory |
|---|---|--:|--:|--:|
| **this decoder** | Blood | **1.00** | **1.00** | **1.00** |
| [OpenJPH](https://github.com/aous72/OpenJPH) 0.33.0 | C++ | 4.56 | 2.96 | 3.33 |
| [OpenHTJ2K](https://github.com/osamu620/OpenHTJ2K) `7a370ab8` | C++ | 2.37 | 1.39 | 4.92 |
| PrimeJPEG 0.1.5, decoder alone | Rust | 2.02 | 1.55 | 2.75 |
| [j2k](https://github.com/frames-sg/j2k) 0.15.1 | Rust | 1.58 | 1.61 | 2.49 |
| [nd-image-codecs](https://github.com/fideus-labs/nd-image-codecs) 0.4.0 | Rust | 3.24 | – | 14.72 |

- *Memory*: how much one decode in a fresh process adds to its peak, without the coded frame and the image.
- OpenJPH has no vector code for ARM, only for x86. The other libraries do have it. On x86 the order may well be another.

## Details

nd-image-codecs refuses lossy frames.

### Milliseconds per frame, WebAssembly

|  | CT1 | XA1 | RG3 | MG1 | US1 | 4K | XA1 lossy | RG3 lossy | US1 lossy | 4K lossy |
|---|--:|--:|--:|--:|--:|--:|--:|--:|--:|--:|
| **this decoder** | **0.40** | **1.41** | **3.14** | **20.7** | **0.87** | **37.5** | **1.29** | **2.78** | **1.22** | **43.0** |
| OpenJPH | 1.58 | 5.99 | 13.3 | 93.4 | 3.05 | 155 | 3.31 | 7.76 | 3.66 | 130 |
| OpenJPH, own module | 2.10 | 8.15 | 19.5 | 122 | 4.71 | 213 | 4.82 | 12.1 | 5.11 | 160 |
| OpenJPH, npm | 1.72 | 6.50 | 15.4 | 101 | 3.59 | 156 | 3.91 | 9.63 | 4.26 | 141 |
| OpenHTJ2K | 1.26 | 5.56 | 13.0 | 73.4 | 2.00 | 104 | 2.32 | 5.51 | 2.44 | 70.9 |
| PrimeJPEG, npm | 2.40 | 4.66 | 11.5 | 70.1 | 2.25 | 134 | 9.10 | 21.4 | 2.79 | 304 |
| PrimeJPEG | 2.22 | 4.70 | 10.8 | 67.9 | 2.24 | 125 | 8.89 | 20.5 | 2.74 | 293 |
| j2k | 0.81 | 2.88 | 6.37 | 32.4 | 3.27 | 126 | 10.3 | 28.5 | 10.1 | 310 |
| nd-image-codecs | 1.06 | 4.50 | 11.0 | 72.5 | 2.72 | 144 | – | – | – | – |

Quarter of the width and height:

|  | RG3 /4 | MG1 /4 | US1 /4 | 4K /4 | RG3 lossy /4 |
|---|--:|--:|--:|--:|--:|
| **this decoder** | **0.26** | **1.51** | **0.08** | **2.34** | **0.37** |
| OpenJPH | 0.99 | 5.81 | 0.28 | 10.1 | 0.94 |
| OpenJPH, own module | 1.37 | 7.69 | 0.42 | 13.4 | 1.23 |
| OpenJPH, npm | 1.11 | 6.38 | 0.32 | 11.1 | 1.08 |
| OpenHTJ2K | 0.93 | 4.90 | 0.20 | 8.52 | 0.83 |
| PrimeJPEG, npm | 0.86 | 4.66 | 0.28 | 8.33 | 2.03 |
| PrimeJPEG | 0.82 | 4.47 | 0.27 | 8.10 | 1.96 |
| j2k | 0.79 | 3.36 | 0.36 | 9.00 | 2.12 |
| nd-image-codecs | 0.73 | 4.26 | 0.23 | 7.57 | – |

On the efficiency cores:

|  | CT1 | RG3 | US1 | RG3 lossy | US1 lossy | RG3 /4 | US1 /4 |
|---|--:|--:|--:|--:|--:|--:|--:|
| **this decoder** | **3.40** | **23.2** | **12.7** | **37.3** | **10.7** | **2.15** | **0.55** |
| OpenJPH | 9.87 | 92.1 | 35.7 | 72.3 | 27.5 | 6.48 | 1.60 |
| OpenJPH, own module | 13.7 | 135 | 44.4 | 107 | 39.3 | 9.07 | 2.97 |
| OpenJPH, npm | 10.9 | 101 | 25.8 | 64.7 | 30.5 | 7.31 | 2.13 |
| OpenHTJ2K | 9.44 | 78.0 | 20.9 | 58.2 | 20.3 | 6.54 | 1.49 |
| PrimeJPEG, npm | 17.6 | 72.3 | 24.7 | 232 | 21.2 | 9.16 | 1.61 |
| PrimeJPEG | 15.4 | 69.5 | 17.0 | 304 | 21.0 | 6.03 | 1.93 |
| j2k | 6.64 | 42.5 | 34.8 | 364 | 83.9 | 7.63 | 2.82 |
| nd-image-codecs | 7.76 | 74.1 | 28.2 | – | – | 5.26 | 1.35 |

### MB of WebAssembly memory

Used:

|  | CT1 | XA1 | RG3 | MG1 | US1 | 4K | XA1 lossy | RG3 lossy | US1 lossy | 4K lossy |
|---|--:|--:|--:|--:|--:|--:|--:|--:|--:|--:|
| **this decoder** | **0.6** | **0.9** | **1.1** | **1.1** | **0.8** | **4.9** | **0.7** | **0.9** | **0.9** | **5.3** |
| OpenJPH | 1.6 | 4.0 | 9.3 | 54.9 | 3.2 | 95.5 | 3.2 | 7.6 | 3.3 | 61.2 |
| OpenJPH, own module | 1.1 | 1.9 | 3.3 | 27.6 | 2.5 | 48.0 | 1.2 | 1.6 | 2.5 | 13.7 |
| OpenJPH, npm | 1.7 | 4.0 | 9.3 | 55.0 | 3.2 | 95.6 | 3.3 | 7.6 | 3.4 | 61.3 |
| OpenHTJ2K | 1.7 | 4.4 | 10.2 | 55.3 | 3.2 | 100.7 | 3.4 | 8.0 | 3.1 | 63.8 |
| PrimeJPEG, npm | 2.3 | 5.7 | 15.6 | 89.3 | 2.9 | 167.1 | 5.1 | 14.5 | 3.0 | 146.0 |
| PrimeJPEG | 1.5 | 3.8 | 9.0 | 42.3 | 2.2 | 78.0 | 3.2 | 7.7 | 2.3 | 56.5 |
| j2k | 1.3 | 3.5 | 8.5 | 41.4 | 3.5 | 76.2 | 3.1 | 7.4 | 3.9 | 59.1 |
| nd-image-codecs | 2.3 | 8.5 | 24.6 | 121.5 | 3.8 | 177.4 | – | – | – | – |

Reserved from the browser:

|  | CT1 | XA1 | RG3 | MG1 | US1 | 4K | XA1 lossy | RG3 lossy | US1 lossy | 4K lossy |
|---|--:|--:|--:|--:|--:|--:|--:|--:|--:|--:|
| **this decoder** | **0.6** | **0.9** | **1.2** | **1.8** | **1.1** | **5.0** | **0.8** | **1.1** | **1.2** | **5.3** |
| OpenJPH | 4.7 | 6.8 | 11.8 | 58.3 | 6.5 | 98.8 | 6.4 | 11.0 | 6.6 | 64.8 |
| OpenJPH, own module | 16.0 | 16.0 | 16.0 | 40.0 | 16.0 | 60.3 | 16.0 | 16.0 | 16.0 | 23.1 |
| OpenJPH, npm | 50.0 | 50.0 | 50.0 | 60.0 | 50.0 | 115.4 | 50.0 | 50.0 | 50.0 | 73.0 |
| OpenHTJ2K | 16.0 | 16.0 | 16.0 | 63.1 | 16.0 | 102.9 | 16.0 | 16.0 | 16.0 | 74.0 |
| PrimeJPEG, npm | 3.6 | 6.9 | 17.8 | 112.7 | 4.2 | 211.2 | 6.3 | 16.6 | 4.3 | 190.1 |
| PrimeJPEG | 2.5 | 4.8 | 10.1 | 44.8 | 3.3 | 79.0 | 4.1 | 8.8 | 3.4 | 57.4 |
| j2k | 2.4 | 4.5 | 9.5 | 44.2 | 6.6 | 77.3 | 4.1 | 8.8 | 6.4 | 60.2 |
| nd-image-codecs | 3.4 | 9.7 | 25.7 | 125.2 | 6.4 | 178.6 | – | – | – | – |

### Milliseconds per frame, native

|  | CT1 | XA1 | RG3 | MG1 | US1 | 4K | XA1 lossy | RG3 lossy | US1 lossy | 4K lossy |
|---|--:|--:|--:|--:|--:|--:|--:|--:|--:|--:|
| **this decoder** | **0.31** | **1.08** | **2.44** | **16.0** | **0.67** | **28.5** | **0.96** | **2.06** | **0.95** | **32.2** |
| OpenJPH | 1.37 | 4.85 | 11.1 | 80.2 | 2.70 | 141 | 2.45 | 5.68 | 3.30 | 100 |
| OpenHTJ2K | 0.73 | 2.73 | 6.47 | 42.1 | 1.27 | 64.0 | 1.27 | 3.12 | 1.42 | 40.3 |
| PrimeJPEG | 0.63 | 2.24 | 5.52 | 32.5 | 1.14 | 58.6 | 1.62 | 3.73 | 1.29 | 44.4 |
| j2k | 0.49 | 1.82 | 4.14 | 21.3 | 1.19 | 41.3 | 1.58 | 3.73 | 1.42 | 48.4 |
| nd-image-codecs | 0.84 | 3.32 | 8.52 | 58.1 | 2.05 | 102 | – | – | – | – |

### MB of memory, native

|  | CT1 | XA1 | RG3 | MG1 | US1 | 4K | XA1 lossy | RG3 lossy | US1 lossy | 4K lossy |
|---|--:|--:|--:|--:|--:|--:|--:|--:|--:|--:|
| **this decoder** | **0.3** | **0.5** | **0.8** | **1.4** | **0.8** | **4.6** | **0.6** | **0.9** | **0.9** | **5.0** |
| OpenJPH | 1.0 | 1.6 | 2.5 | 15.5 | 2.4 | 29.3 | 1.2 | 1.7 | 2.4 | 12.1 |
| OpenHTJ2K | 1.5 | 2.4 | 3.9 | 17.7 | 3.9 | 35.3 | 2.0 | 3.1 | 3.5 | 15.6 |
| PrimeJPEG | 1.1 | 1.7 | 2.8 | 4.4 | 2.0 | 12.9 | 1.5 | 2.3 | 2.1 | 8.5 |
| j2k | 0.6 | 1.1 | 1.7 | 3.1 | 4.3 | 9.9 | 1.1 | 1.7 | 4.4 | 10.1 |
| nd-image-codecs | 1.6 | 6.1 | 17.9 | 84.1 | 4.3 | 111.3 | – | – | – | – |

### The frames

|  | size | coded | bits per sample |
|---|--:|--:|--:|
| CT1 | 512x512, 16 bits, signed | 0.19 MB | 5.65 |
| XA1 | 1024x1024, 16 bits | 0.43 MB | 3.28 |
| RG3 | 1760x1760, 16 bits | 0.89 MB | 2.30 |
| MG1 | 3064x4774, 16 bits | 12.86 MB | 7.04 |
| US1 | 640x480 RGB, 8 bits | 0.17 MB | 1.45 |
| 4K | 3840x2160 RGB, 12 bits | 20.00 MB | 6.43 |
| XA1 lossy | 1024x1024, 16 bits | 0.03 MB | 0.23 |
| RG3 lossy | 1760x1760, 16 bits | 0.04 MB | 0.10 |
| US1 lossy | 640x480 RGB, 8 bits | 0.17 MB | 1.50 |
| 4K lossy | 3840x2160 RGB, 12 bits | 1.93 MB | 0.62 |

## History

Milliseconds and MB are geometric means over the frames, in WebAssembly. *Lead*: how many times as long the best other decoder takes, which hardly depends on what else
the computer is doing. Below 1 this one is behind.

| date | what changed | lossless ms | lead | lossy ms | lead | MB | download | native lossless lead | native lossy lead |
|---|---|--:|--:|--:|--:|--:|--:|--:|--:|
| 2026-12-24 | first comparison with all of these | 4.90 | 1.56 (j2k) | 5.69 | 1.19 (OpenHTJ2K) | 2.2 | 20 KB | 0.90 (j2k) | 0.79 (OpenHTJ2K) |
| 2026-12-24 | block reader, wavelets and pixel output reworked for V8 and for ARM, fewer bounds checks | 3.85 | 1.96 (j2k) | 4.49 | 1.50 (OpenHTJ2K) | 2.2 | 20 KB | 1.42 (j2k) | 1.22 (OpenHTJ2K) |
| 2026-12-25 | windowed staging, narrow-first scratch, compact workspace, sparse wavelets, and faster ARM/WASM kernels | 3.98 | 1.91 (j2k) | 4.10 | 1.66 (OpenHTJ2K) | 1.2 | 25 KB | 1.51 (j2k) | 1.38 (OpenHTJ2K) |
| 2026-12-26 | three bugs of that version fixed; bytes unstuffed 16 at a time, the four blocks written out, blocks grouped by width, tag trees read from the parent on, rare code kept apart | 3.26 | 2.37 (j2k) | 3.73 | 1.86 (OpenHTJ2K) | 1.2 | 26 KB | 1.58 (j2k) | 1.39 (OpenHTJ2K) |
| 2026-12-26 | Precincts of any size, down to one sample | 3.26 | 2.35 (j2k) | 3.74 | 1.87 (OpenHTJ2K) | 1.2 | 26 KB | 1.58 (j2k) | 1.39 (OpenHTJ2K) |
| 2026-12-26 | colour at half width or height, and YCbCr to RGB on request | 3.30 | 2.36 (j2k) | 3.82 | 1.83 (OpenHTJ2K) | 1.2 | 27 KB | 1.58 (j2k) | 1.39 (OpenHTJ2K) |
| 2026-12-28 | frames cut where a packet starts are called incomplete, not damaged | 3.26 | 2.35 (j2k) | 3.70 | 1.85 (OpenHTJ2K) | 1.2 | 27 KB | 1.58 (j2k) | 1.39 (OpenHTJ2K) |
