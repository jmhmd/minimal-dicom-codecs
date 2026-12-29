# Benchmarks

Written by `node bench/compare.mjs -m "what changed"`, which measures everything again and adds a line to the [history](#history). Do not edit.
Last run: 2026-12-28 16:43 UTC on Apple M2, node 26.8.2, Darwin 27.2.0. One thread everywhere.

Every decoder gets the same frames and gave the same pixels: identical for lossless frames, within 1 for lossy ones. Kakadu is missing because its licence
keeps it away from AI tools; `bench/kakadu.mjs` is there to compare it by hand.

## In the browser: WebAssembly in V8

Time and memory as multiples of this decoder's, so **2.00 is twice as slow, or twice as much memory**. Means over the frames below.

| decoder | language | lossless | lossy | quarter size | slow cores | download | memory |
|---|---|--:|--:|--:|--:|--:|--:|
| **this decoder** | Blood | **1.00** | **1.00** | **1.00** | **1.00** | **27 KB** | **1.00** |
| [OpenJPH](https://github.com/aous72/OpenJPH) 0.33.0 | C++ | 4.06 | 2.75 | 3.53 | 2.96 | 57 KB | 2.08 |
| OpenJPH 0.33.0, module in its repository | C++ | 5.65 | 3.92 | 4.84 | 4.30 | 41 KB | 1.42 |
| OpenJPH, npm package of [cornerstone.js](https://www.npmjs.com/package/@cornerstonejs/codec-openjph) 2.4.12 | C++ | 4.53 | 3.25 | 3.97 | 3.30 | 91 KB | 2.09 |
| [OpenHTJ2K](https://github.com/osamu620/OpenHTJ2K) `7a370ab8` | C++ | 3.26 | 1.81 | 2.95 | 2.49 | 101 KB | 2.12 |
| [PrimeJPEG](https://github.com/alam00000/PrimeJPEG) 0.1.5 | Rust | 3.60 | 5.33 | 3.70 | 3.62 | 880 KB | 2.70 |
| PrimeJPEG 0.1.5, decoder alone | Rust | 3.52 | 5.24 | 3.54 | 3.47 | 596 KB | 1.89 |
| [j2k](https://github.com/frames-sg/j2k) 0.15.1 | Rust | 2.36 | 8.26 | 3.68 | 4.18 | 529 KB | 2.00 |
| [nd-image-codecs](https://github.com/fideus-labs/nd-image-codecs) 0.4.0 | Rust | 3.26 | – | 2.92 | 2.70 | 34 KB | 3.20 |

- *Quarter size*: width and height divided by 4, from just the first bytes of the frame that this takes.
- *Slow cores*: the efficiency cores, as macOS gives them to background work, as a stand-in for a phone. Lossless, lossy and quarter size together.
  Their clock can double from one second to the next, so the decoders are compared round by round: trust the ratios, not the milliseconds.
- *Download*: module and JavaScript, brotli.
- *Memory*: the coded frame and the image in JavaScript, and what holds data in WebAssembly memory after one frame. The first two are the same for every decoder.
  An application that draws the image straight from WebAssembly memory, or drops the coded frame early, needs less with the others.
- *PrimeJPEG 0.1.5* is its npm package, *OpenHTJ2K* its own WebAssembly build. The first OpenJPH was compiled here for speed. j2k and nd-image-codecs offer no
  WebAssembly build for plain frames, so their decoders were compiled here with a thin wrapper, like *PrimeJPEG, decoder alone*. A product might do better.
- The other decoders also hold the coded frame in WebAssembly memory, and leave the whole image there, because that is how these builds hand it over. Only
  OpenJPH's own module gives out rows.
- OpenHTJ2K and PrimeJPEG also have builds with threads, for pages that are cross-origin isolated. Those were not measured.

## Native

Multiples of this decoder's native build. It is made from the same source as the WebAssembly module, which is the product.

| decoder | language | lossless | lossy | memory |
|---|---|--:|--:|--:|
| **this decoder** | Blood | **1.00** | **1.00** | **1.00** |
| [OpenJPH](https://github.com/aous72/OpenJPH) 0.33.0 | C++ | 4.56 | 2.95 | 1.38 |
| [OpenHTJ2K](https://github.com/osamu620/OpenHTJ2K) `7a370ab8` | C++ | 2.38 | 1.39 | 1.66 |
| PrimeJPEG 0.1.5, decoder alone | Rust | 2.02 | 1.54 | 1.33 |
| [j2k](https://github.com/frames-sg/j2k) 0.15.1 | Rust | 1.58 | 1.61 | 1.37 |
| [nd-image-codecs](https://github.com/fideus-labs/nd-image-codecs) 0.4.0 | Rust | 3.23 | – | 2.79 |

- *Memory*: the coded frame, the image, and how much more one decode in a fresh process adds to its peak.
- OpenJPH has no vector code for ARM, only for x86. The other libraries do have it. On x86 the order may well be another.

## Details

nd-image-codecs refuses lossy frames.

### Milliseconds per frame, WebAssembly

|  | CT1 | XA1 | RG3 | MG1 | US1 | 4K | XA1 lossy | RG3 lossy | US1 lossy | 4K lossy |
|---|--:|--:|--:|--:|--:|--:|--:|--:|--:|--:|
| **this decoder** | **0.40** | **1.38** | **3.14** | **20.8** | **0.85** | **35.1** | **1.28** | **2.88** | **1.23** | **43.2** |
| OpenJPH | 1.57 | 5.81 | 13.2 | 91.2 | 2.96 | 146 | 3.29 | 7.76 | 3.63 | 122 |
| OpenJPH, own module | 2.10 | 7.90 | 19.0 | 121 | 4.57 | 198 | 4.79 | 12.3 | 4.96 | 158 |
| OpenJPH, npm | 1.72 | 6.33 | 14.8 | 98.6 | 3.50 | 165 | 3.87 | 9.68 | 4.16 | 140 |
| OpenHTJ2K | 1.27 | 5.42 | 12.8 | 71.5 | 1.96 | 104 | 2.29 | 5.54 | 2.38 | 70.6 |
| PrimeJPEG, npm | 2.39 | 4.56 | 11.1 | 68.1 | 2.19 | 127 | 9.01 | 21.8 | 2.77 | 291 |
| PrimeJPEG | 2.22 | 4.56 | 10.8 | 67.8 | 2.18 | 125 | 8.81 | 21.8 | 2.69 | 285 |
| j2k | 0.80 | 2.80 | 6.36 | 32.3 | 3.19 | 123 | 10.2 | 29.3 | 10.1 | 303 |
| nd-image-codecs | 1.06 | 4.35 | 11.0 | 72.1 | 2.65 | 131 | – | – | – | – |

Quarter of the width and height:

|  | RG3 /4 | MG1 /4 | US1 /4 | 4K /4 | RG3 lossy /4 |
|---|--:|--:|--:|--:|--:|
| **this decoder** | **0.26** | **1.53** | **0.08** | **2.31** | **0.37** |
| OpenJPH | 0.99 | 5.84 | 0.27 | 10.0 | 0.94 |
| OpenJPH, own module | 1.37 | 7.69 | 0.41 | 13.4 | 1.22 |
| OpenJPH, npm | 1.11 | 6.41 | 0.31 | 11.2 | 1.07 |
| OpenHTJ2K | 0.93 | 4.91 | 0.19 | 8.50 | 0.81 |
| PrimeJPEG, npm | 0.87 | 4.65 | 0.27 | 8.35 | 2.03 |
| PrimeJPEG | 0.82 | 4.47 | 0.26 | 8.00 | 1.95 |
| j2k | 0.79 | 3.37 | 0.35 | 9.01 | 2.12 |
| nd-image-codecs | 0.73 | 4.26 | 0.22 | 7.54 | – |

On the efficiency cores:

|  | CT1 | RG3 | US1 | RG3 lossy | US1 lossy | RG3 /4 | US1 /4 |
|---|--:|--:|--:|--:|--:|--:|--:|
| **this decoder** | **3.34** | **26.0** | **6.53** | **19.9** | **10.0** | **2.06** | **0.64** |
| OpenJPH | 10.9 | 91.7 | 22.1 | 43.4 | 26.8 | 6.35 | 1.83 |
| OpenJPH, own module | 14.7 | 133 | 35.4 | 73.5 | 36.1 | 7.83 | 2.82 |
| OpenJPH, npm | 11.3 | 106 | 25.2 | 50.2 | 28.2 | 7.15 | 2.07 |
| OpenHTJ2K | 9.20 | 75.1 | 16.7 | 37.5 | 21.4 | 6.13 | 1.54 |
| PrimeJPEG, npm | 17.9 | 76.4 | 16.6 | 205 | 23.0 | 6.03 | 1.86 |
| PrimeJPEG | 16.8 | 75.7 | 16.3 | 198 | 19.6 | 5.95 | 1.86 |
| j2k | 7.10 | 48.7 | 26.1 | 221 | 80.7 | 7.41 | 2.79 |
| nd-image-codecs | 7.84 | 77.4 | 20.5 | – | – | 5.57 | 1.56 |

### MB of memory, WebAssembly

In all, with the coded frame and the image in JavaScript:

|  | CT1 | XA1 | RG3 | MG1 | US1 | 4K | XA1 lossy | RG3 lossy | US1 lossy | 4K lossy |
|---|--:|--:|--:|--:|--:|--:|--:|--:|--:|--:|
| **this decoder** | **1.3** | **3.3** | **7.9** | **41.2** | **1.9** | **71.5** | **2.7** | **6.9** | **1.9** | **54.6** |
| OpenJPH | 2.3 | 6.4 | 16.0 | 95.1 | 4.2 | 162.1 | 5.2 | 13.5 | 4.4 | 110.5 |
| OpenJPH, own module | 1.8 | 4.3 | 10.1 | 67.7 | 3.5 | 114.5 | 3.2 | 7.6 | 3.6 | 63.0 |
| OpenJPH, npm | 2.3 | 6.4 | 16.1 | 95.1 | 4.3 | 162.1 | 5.3 | 13.6 | 4.4 | 110.6 |
| OpenHTJ2K | 2.4 | 6.8 | 16.9 | 95.5 | 4.2 | 167.2 | 5.4 | 13.9 | 4.2 | 113.1 |
| PrimeJPEG, npm | 3.0 | 8.1 | 22.4 | 129.5 | 3.9 | 233.6 | 7.1 | 20.4 | 4.0 | 195.3 |
| PrimeJPEG | 2.2 | 6.2 | 15.8 | 82.4 | 3.2 | 144.5 | 5.2 | 13.7 | 3.3 | 105.8 |
| j2k | 2.0 | 5.9 | 15.2 | 81.6 | 4.5 | 142.7 | 5.1 | 13.4 | 4.9 | 108.4 |
| nd-image-codecs | 2.9 | 10.9 | 31.3 | 161.6 | 4.9 | 243.9 | – | – | – | – |

Used of WebAssembly memory:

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
| **this decoder** | **0.31** | **1.09** | **2.43** | **16.0** | **0.67** | **28.4** | **0.96** | **2.06** | **0.94** | **32.2** |
| OpenJPH | 1.37 | 4.86 | 11.0 | 80.3 | 2.67 | 142 | 2.44 | 5.62 | 3.28 | 101 |
| OpenHTJ2K | 0.74 | 2.73 | 6.47 | 42.3 | 1.27 | 64.2 | 1.27 | 3.08 | 1.43 | 40.3 |
| PrimeJPEG | 0.64 | 2.24 | 5.48 | 32.5 | 1.14 | 58.5 | 1.61 | 3.68 | 1.29 | 44.5 |
| j2k | 0.49 | 1.82 | 4.12 | 21.3 | 1.19 | 40.4 | 1.58 | 3.70 | 1.42 | 48.3 |
| nd-image-codecs | 0.84 | 3.31 | 8.42 | 58.0 | 2.03 | 102 | – | – | – | – |

### MB of memory, native

In all, with the coded frame and the image:

|  | CT1 | XA1 | RG3 | MG1 | US1 | 4K | XA1 lossy | RG3 lossy | US1 lossy | 4K lossy |
|---|--:|--:|--:|--:|--:|--:|--:|--:|--:|--:|
| **this decoder** | **1.0** | **2.9** | **7.6** | **41.5** | **1.9** | **71.2** | **2.6** | **6.8** | **1.9** | **54.3** |
| OpenJPH | 1.6 | 4.0 | 9.3 | 55.7 | 3.4 | 95.9 | 3.2 | 7.6 | 3.5 | 61.4 |
| OpenHTJ2K | 2.2 | 4.8 | 10.7 | 57.8 | 4.9 | 101.8 | 4.1 | 9.1 | 4.5 | 64.9 |
| PrimeJPEG | 1.8 | 4.1 | 9.4 | 44.6 | 3.1 | 79.5 | 3.5 | 8.3 | 3.1 | 57.7 |
| j2k | 1.3 | 3.5 | 8.5 | 43.3 | 5.3 | 76.4 | 3.1 | 7.7 | 5.4 | 59.3 |
| nd-image-codecs | 2.3 | 8.5 | 24.7 | 124.3 | 5.4 | 177.8 | – | – | – | – |

Without these two:

|  | CT1 | XA1 | RG3 | MG1 | US1 | 4K | XA1 lossy | RG3 lossy | US1 lossy | 4K lossy |
|---|--:|--:|--:|--:|--:|--:|--:|--:|--:|--:|
| **this decoder** | **0.3** | **0.5** | **0.8** | **1.4** | **0.8** | **4.6** | **0.6** | **0.9** | **0.9** | **5.0** |
| OpenJPH | 1.0 | 1.6 | 2.5 | 15.5 | 2.4 | 29.3 | 1.2 | 1.7 | 2.4 | 12.1 |
| OpenHTJ2K | 1.5 | 2.4 | 3.9 | 17.7 | 3.9 | 35.3 | 2.0 | 3.2 | 3.5 | 15.6 |
| PrimeJPEG | 1.2 | 1.7 | 2.7 | 4.4 | 2.0 | 13.0 | 1.5 | 2.4 | 2.0 | 8.4 |
| j2k | 0.6 | 1.1 | 1.7 | 3.1 | 4.3 | 9.9 | 1.1 | 1.8 | 4.4 | 10.0 |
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

Milliseconds and MB are geometric means over the frames, in WebAssembly, and *MB* is what is used of its memory. *Lead*: how many times as long the best other decoder takes, which hardly depends on what else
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
| 2026-12-28 | takes grey frames of up to 32 bits | 3.19 | 2.36 (j2k) | 3.74 | 1.81 (OpenHTJ2K) | 1.2 | 27 KB | 1.58 (j2k) | 1.39 (OpenHTJ2K) |
