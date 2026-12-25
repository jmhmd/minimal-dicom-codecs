# Benchmarks

Written by `node bench/compare.mjs -m "what changed"`, which measures everything again and adds a line to the [history](#history). Do not edit.
Last run: 2026-12-24 23:39 UTC on Apple M2, node 26.8.2, Darwin 27.2.0. One thread everywhere.

Every decoder gets the same frames and gave the same pixels: identical for lossless frames, within 1 for lossy ones. Kakadu is missing because its licence
keeps it away from AI tools; `bench/kakadu.mjs` is there to compare it by hand.

## In the browser: WebAssembly in V8

Time and memory as multiples of this decoder's, so **2.00 is twice as slow, or twice as much memory**. Means over the frames below.

| decoder | language | lossless | lossy | quarter size | slow cores | download | memory |
|---|---|--:|--:|--:|--:|--:|--:|
| **this decoder** | Blood | **1.00** | **1.00** | **1.00** | **1.00** | **20 KB** | **1.00** |
| [OpenJPH](https://github.com/aous72/OpenJPH) 0.33.0 | C++ | 3.37 | 2.28 | 2.94 | 2.43 | 56 KB | 4.26 |
| OpenJPH 0.33.0, module in its repository | C++ | 4.63 | 3.17 | 3.96 | 3.58 | 41 KB | 1.90 |
| OpenJPH, npm package of [cornerstone.js](https://www.npmjs.com/package/@cornerstonejs/codec-openjph) 2.4.12 | C++ | 3.74 | 2.67 | 3.27 | 2.66 | 91 KB | 4.29 |
| [OpenHTJ2K](https://github.com/osamu620/OpenHTJ2K) `7a370ab8` | C++ | 2.70 | 1.50 | 2.44 | 2.04 | 101 KB | 4.42 |
| [PrimeJPEG](https://github.com/alam00000/PrimeJPEG) 0.1.5 | Rust | 3.04 | 4.37 | 3.04 | 2.87 | 880 KB | 6.37 |
| PrimeJPEG 0.1.5, decoder alone | Rust | 2.94 | 4.31 | 2.94 | 2.81 | 596 KB | 3.69 |
| [j2k](https://github.com/frames-sg/j2k) 0.15.1 | Rust | 1.96 | 6.84 | 3.04 | 3.30 | 529 KB | 3.95 |
| [nd-image-codecs](https://github.com/fideus-labs/nd-image-codecs) 0.4.0 | Rust | 2.71 | – | 2.35 | 2.28 | 34 KB | 6.67 |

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
| [OpenJPH](https://github.com/aous72/OpenJPH) 0.33.0 | C++ | 4.13 | 2.59 | 2.84 |
| [OpenHTJ2K](https://github.com/osamu620/OpenHTJ2K) `7a370ab8` | C++ | 2.15 | 1.22 | 4.18 |
| PrimeJPEG 0.1.5, decoder alone | Rust | 1.83 | 1.36 | 2.33 |
| [j2k](https://github.com/frames-sg/j2k) 0.15.1 | Rust | 1.42 | 1.42 | 2.13 |
| [nd-image-codecs](https://github.com/fideus-labs/nd-image-codecs) 0.4.0 | Rust | 2.93 | – | 12.36 |

- *Memory*: how much one decode in a fresh process adds to its peak, without the coded frame and the image.
- OpenJPH has no vector code for ARM, only for x86. The other libraries do have it. On x86 the order may well be another.

## Details

nd-image-codecs refuses lossy frames.

### Milliseconds per frame, WebAssembly

|  | CT1 | XA1 | RG3 | MG1 | US1 | 4K | XA1 lossy | RG3 lossy | US1 lossy | 4K lossy |
|---|--:|--:|--:|--:|--:|--:|--:|--:|--:|--:|
| **this decoder** | **0.45** | **1.57** | **3.57** | **24.4** | **1.15** | **46.1** | **1.40** | **3.45** | **1.67** | **50.2** |
| OpenJPH | 1.58 | 5.85 | 13.3 | 91.4 | 2.99 | 142 | 3.30 | 7.77 | 3.64 | 118 |
| OpenJPH, own module | 2.08 | 7.76 | 18.7 | 118 | 4.72 | 191 | 4.62 | 11.3 | 5.12 | 153 |
| OpenJPH, npm | 1.72 | 6.36 | 15.1 | 99.5 | 3.52 | 154 | 3.89 | 9.57 | 4.18 | 134 |
| OpenHTJ2K | 1.27 | 5.41 | 12.8 | 72.7 | 1.96 | 102 | 2.29 | 5.47 | 2.37 | 68.9 |
| PrimeJPEG, npm | 2.40 | 4.57 | 11.3 | 71.2 | 2.21 | 131 | 8.94 | 21.2 | 2.73 | 287 |
| PrimeJPEG | 2.23 | 4.56 | 10.8 | 69.2 | 2.20 | 125 | 8.82 | 20.5 | 2.72 | 285 |
| j2k | 0.81 | 2.80 | 6.33 | 32.6 | 3.20 | 125 | 10.3 | 28.4 | 10.0 | 305 |
| nd-image-codecs | 1.07 | 4.40 | 11.0 | 72.6 | 2.66 | 128 | – | – | – | – |

Quarter of the width and height:

|  | RG3 /4 | MG1 /4 | US1 /4 | 4K /4 | RG3 lossy /4 |
|---|--:|--:|--:|--:|--:|
| **this decoder** | **0.31** | **1.75** | **0.11** | **3.07** | **0.40** |
| OpenJPH | 0.99 | 5.82 | 0.27 | 10.3 | 0.94 |
| OpenJPH, own module | 1.34 | 7.53 | 0.43 | 13.4 | 1.20 |
| OpenJPH, npm | 1.12 | 6.33 | 0.32 | 11.4 | 1.04 |
| OpenHTJ2K | 0.93 | 4.87 | 0.19 | 8.64 | 0.81 |
| PrimeJPEG, npm | 0.87 | 4.58 | 0.27 | 8.43 | 1.98 |
| PrimeJPEG | 0.82 | 4.47 | 0.27 | 8.17 | 1.96 |
| j2k | 0.79 | 3.33 | 0.36 | 9.15 | 2.11 |
| nd-image-codecs | 0.72 | 4.25 | 0.23 | 7.67 | – |

On the efficiency cores:

|  | CT1 | RG3 | US1 | RG3 lossy | US1 lossy | RG3 /4 | US1 /4 |
|---|--:|--:|--:|--:|--:|--:|--:|
| **this decoder** | **3.83** | **29.9** | **8.72** | **27.9** | **14.2** | **2.39** | **0.83** |
| OpenJPH | 11.5 | 87.8 | 20.7 | 56.1 | 28.1 | 6.89 | 1.75 |
| OpenJPH, own module | 14.8 | 146 | 33.9 | 87.5 | 36.0 | 9.67 | 2.64 |
| OpenJPH, npm | 12.0 | 92.6 | 24.4 | 63.4 | 28.3 | 7.45 | 2.07 |
| OpenHTJ2K | 9.65 | 82.7 | 17.7 | 44.7 | 19.4 | 6.33 | 1.51 |
| PrimeJPEG, npm | 17.6 | 81.6 | 15.8 | 208 | 20.9 | 6.99 | 1.86 |
| PrimeJPEG | 17.0 | 77.1 | 16.0 | 209 | 19.2 | 6.57 | 1.99 |
| j2k | 7.23 | 50.0 | 27.1 | 224 | 82.2 | 6.89 | 2.72 |
| nd-image-codecs | 9.73 | 76.4 | 20.4 | – | – | 5.32 | 1.52 |

### MB of WebAssembly memory

Used:

|  | CT1 | XA1 | RG3 | MG1 | US1 | 4K | XA1 lossy | RG3 lossy | US1 lossy | 4K lossy |
|---|--:|--:|--:|--:|--:|--:|--:|--:|--:|--:|
| **this decoder** | **0.7** | **1.1** | **1.9** | **13.3** | **0.9** | **23.9** | **0.8** | **1.0** | **1.0** | **7.0** |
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
| **this decoder** | **0.9** | **1.6** | **2.6** | **15.0** | **1.9** | **28.3** | **1.3** | **1.8** | **2.0** | **11.2** |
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
| **this decoder** | **0.35** | **1.16** | **2.57** | **17.4** | **0.80** | **30.4** | **1.01** | **2.46** | **1.17** | **34.7** |
| OpenJPH | 1.37 | 4.84 | 11.0 | 80.2 | 2.69 | 141 | 2.44 | 5.62 | 3.29 | 100 |
| OpenHTJ2K | 0.73 | 2.73 | 6.44 | 42.1 | 1.28 | 63.7 | 1.27 | 3.09 | 1.43 | 40.6 |
| PrimeJPEG | 0.63 | 2.24 | 5.47 | 32.7 | 1.15 | 58.4 | 1.61 | 3.68 | 1.29 | 45.4 |
| j2k | 0.49 | 1.81 | 4.12 | 21.3 | 1.20 | 40.0 | 1.58 | 3.71 | 1.43 | 49.4 |
| nd-image-codecs | 0.83 | 3.32 | 8.39 | 58.1 | 2.05 | 102 | – | – | – | – |

### MB of memory, native

|  | CT1 | XA1 | RG3 | MG1 | US1 | 4K | XA1 lossy | RG3 lossy | US1 lossy | 4K lossy |
|---|--:|--:|--:|--:|--:|--:|--:|--:|--:|--:|
| **this decoder** | **0.5** | **0.7** | **0.9** | **1.5** | **1.0** | **4.8** | **0.7** | **1.0** | **1.0** | **5.1** |
| OpenJPH | 1.0 | 1.6 | 2.5 | 15.5 | 2.4 | 29.3 | 1.2 | 1.7 | 2.4 | 12.1 |
| OpenHTJ2K | 1.5 | 2.3 | 3.9 | 17.6 | 3.9 | 35.2 | 2.0 | 3.1 | 3.5 | 15.5 |
| PrimeJPEG | 1.0 | 1.7 | 2.7 | 4.4 | 2.0 | 12.9 | 1.5 | 2.3 | 2.1 | 8.4 |
| j2k | 0.6 | 1.1 | 1.7 | 3.2 | 4.3 | 9.9 | 1.1 | 1.7 | 4.4 | 10.1 |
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
