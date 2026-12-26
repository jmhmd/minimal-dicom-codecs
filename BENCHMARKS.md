# Benchmarks

Written by `node bench/compare.mjs -m "what changed"`, which measures everything again and adds a line to the [history](#history). Do not edit.
Last run: 2026-12-26 01:49 UTC on Apple M2, node 26.8.2, Darwin 27.2.0. One thread everywhere.

Every decoder gets the same frames and gave the same pixels: identical for lossless frames, within 1 for lossy ones. Kakadu is missing because its licence
keeps it away from AI tools; `bench/kakadu.mjs` is there to compare it by hand.

## In the browser: WebAssembly in V8

Time and memory as multiples of this decoder's, so **2.00 is twice as slow, or twice as much memory**. Means over the frames below.

| decoder | language | lossless | lossy | quarter size | slow cores | download | memory |
|---|---|--:|--:|--:|--:|--:|--:|
| **this decoder** | Blood | **1.00** | **1.00** | **1.00** | **1.00** | **26 KB** | **1.00** |
| [OpenJPH](https://github.com/aous72/OpenJPH) 0.33.0 | C++ | 4.08 | 2.82 | 3.56 | 2.96 | 56 KB | 7.61 |
| OpenJPH 0.33.0, module in its repository | C++ | 5.61 | 3.87 | 4.81 | 4.38 | 41 KB | 3.39 |
| OpenJPH, npm package of [cornerstone.js](https://www.npmjs.com/package/@cornerstonejs/codec-openjph) 2.4.12 | C++ | 4.56 | 3.31 | 3.97 | 3.41 | 91 KB | 7.68 |
| [OpenHTJ2K](https://github.com/osamu620/OpenHTJ2K) `7a370ab8` | C++ | 3.26 | 1.87 | 2.98 | 2.53 | 101 KB | 7.90 |
| [PrimeJPEG](https://github.com/alam00000/PrimeJPEG) 0.1.5 | Rust | 3.65 | 5.34 | 3.70 | 3.92 | 880 KB | 11.39 |
| PrimeJPEG 0.1.5, decoder alone | Rust | 3.52 | 5.24 | 3.55 | 3.43 | 596 KB | 6.59 |
| [j2k](https://github.com/frames-sg/j2k) 0.15.1 | Rust | 2.35 | 8.30 | 3.69 | 4.22 | 529 KB | 7.05 |
| [nd-image-codecs](https://github.com/fideus-labs/nd-image-codecs) 0.4.0 | Rust | 3.25 | – | 2.93 | 2.66 | 34 KB | 15.75 |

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
| [OpenJPH](https://github.com/aous72/OpenJPH) 0.33.0 | C++ | 4.55 | 2.94 | 3.33 |
| [OpenHTJ2K](https://github.com/osamu620/OpenHTJ2K) `7a370ab8` | C++ | 2.38 | 1.39 | 4.92 |
| PrimeJPEG 0.1.5, decoder alone | Rust | 2.03 | 1.55 | 2.76 |
| [j2k](https://github.com/frames-sg/j2k) 0.15.1 | Rust | 1.58 | 1.61 | 2.49 |
| [nd-image-codecs](https://github.com/fideus-labs/nd-image-codecs) 0.4.0 | Rust | 3.24 | – | 14.75 |

- *Memory*: how much one decode in a fresh process adds to its peak, without the coded frame and the image.
- OpenJPH has no vector code for ARM, only for x86. The other libraries do have it. On x86 the order may well be another.

## Details

nd-image-codecs refuses lossy frames.

### Milliseconds per frame, WebAssembly

|  | CT1 | XA1 | RG3 | MG1 | US1 | 4K | XA1 lossy | RG3 lossy | US1 lossy | 4K lossy |
|---|--:|--:|--:|--:|--:|--:|--:|--:|--:|--:|
| **this decoder** | **0.41** | **1.41** | **3.22** | **21.2** | **0.87** | **35.3** | **1.30** | **2.82** | **1.23** | **43.5** |
| OpenJPH | 1.63 | 6.00 | 13.6 | 93.6 | 3.05 | 147 | 3.33 | 7.89 | 3.66 | 127 |
| OpenJPH, own module | 2.12 | 7.96 | 19.1 | 122 | 4.83 | 198 | 4.69 | 11.6 | 5.12 | 157 |
| OpenJPH, npm | 1.79 | 6.51 | 15.2 | 102 | 3.61 | 168 | 4.01 | 9.83 | 4.15 | 143 |
| OpenHTJ2K | 1.31 | 5.56 | 13.2 | 73.4 | 2.01 | 103 | 2.40 | 5.60 | 2.40 | 73.5 |
| PrimeJPEG, npm | 2.49 | 4.68 | 11.5 | 70.5 | 2.29 | 131 | 9.13 | 21.5 | 2.73 | 296 |
| PrimeJPEG | 2.26 | 4.67 | 11.1 | 68.5 | 2.27 | 127 | 8.94 | 20.7 | 2.69 | 294 |
| j2k | 0.82 | 2.87 | 6.52 | 32.7 | 3.26 | 123 | 10.3 | 28.7 | 10.1 | 309 |
| nd-image-codecs | 1.09 | 4.48 | 11.3 | 72.8 | 2.71 | 129 | – | – | – | – |

Quarter of the width and height:

|  | RG3 /4 | MG1 /4 | US1 /4 | 4K /4 | RG3 lossy /4 |
|---|--:|--:|--:|--:|--:|
| **this decoder** | **0.27** | **1.57** | **0.08** | **2.33** | **0.37** |
| OpenJPH | 1.02 | 6.04 | 0.27 | 10.2 | 0.95 |
| OpenJPH, own module | 1.38 | 7.78 | 0.43 | 13.3 | 1.20 |
| OpenJPH, npm | 1.13 | 6.56 | 0.32 | 11.1 | 1.07 |
| OpenHTJ2K | 0.96 | 5.05 | 0.19 | 8.71 | 0.82 |
| PrimeJPEG, npm | 0.87 | 4.78 | 0.27 | 8.47 | 2.04 |
| PrimeJPEG | 0.84 | 4.62 | 0.26 | 8.06 | 1.96 |
| j2k | 0.81 | 3.49 | 0.36 | 9.03 | 2.12 |
| nd-image-codecs | 0.75 | 4.37 | 0.23 | 7.56 | – |

On the efficiency cores:

|  | CT1 | RG3 | US1 | RG3 lossy | US1 lossy | RG3 /4 | US1 /4 |
|---|--:|--:|--:|--:|--:|--:|--:|
| **this decoder** | **3.32** | **24.8** | **6.40** | **20.9** | **10.8** | **1.82** | **0.61** |
| OpenJPH | 10.9 | 89.2 | 20.1 | 51.0 | 26.8 | 6.35 | 1.58 |
| OpenJPH, own module | 14.2 | 133 | 34.8 | 75.1 | 38.4 | 7.87 | 2.75 |
| OpenJPH, npm | 11.7 | 107 | 23.0 | 62.6 | 28.3 | 6.89 | 2.04 |
| OpenHTJ2K | 8.65 | 83.4 | 15.0 | 44.6 | 20.6 | 5.48 | 1.62 |
| PrimeJPEG, npm | 17.9 | 77.5 | 16.7 | 196 | 20.7 | 9.49 | 2.12 |
| PrimeJPEG | 17.2 | 70.3 | 15.6 | 193 | 20.4 | 5.13 | 1.97 |
| j2k | 7.17 | 43.3 | 26.1 | 238 | 81.5 | 6.76 | 2.96 |
| nd-image-codecs | 8.24 | 68.3 | 20.0 | – | – | 4.73 | 1.47 |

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
| **this decoder** | **0.32** | **1.11** | **2.43** | **16.0** | **0.66** | **29.0** | **0.96** | **2.10** | **0.95** | **32.8** |
| OpenJPH | 1.41 | 4.98 | 11.0 | 80.3 | 2.67 | 142 | 2.45 | 5.79 | 3.29 | 100 |
| OpenHTJ2K | 0.75 | 2.80 | 6.47 | 42.3 | 1.28 | 65.1 | 1.27 | 3.16 | 1.43 | 40.6 |
| PrimeJPEG | 0.66 | 2.29 | 5.47 | 33.0 | 1.15 | 60.0 | 1.62 | 3.80 | 1.29 | 45.4 |
| j2k | 0.51 | 1.86 | 4.14 | 21.5 | 1.20 | 41.0 | 1.58 | 3.81 | 1.43 | 49.5 |
| nd-image-codecs | 0.86 | 3.41 | 8.44 | 58.2 | 2.04 | 104 | – | – | – | – |

### MB of memory, native

|  | CT1 | XA1 | RG3 | MG1 | US1 | 4K | XA1 lossy | RG3 lossy | US1 lossy | 4K lossy |
|---|--:|--:|--:|--:|--:|--:|--:|--:|--:|--:|
| **this decoder** | **0.3** | **0.5** | **0.8** | **1.4** | **0.8** | **4.6** | **0.6** | **0.9** | **0.9** | **5.0** |
| OpenJPH | 1.0 | 1.6 | 2.5 | 15.5 | 2.4 | 29.3 | 1.2 | 1.7 | 2.4 | 12.1 |
| OpenHTJ2K | 1.5 | 2.4 | 3.9 | 17.6 | 3.9 | 35.3 | 2.0 | 3.1 | 3.5 | 15.6 |
| PrimeJPEG | 1.1 | 1.7 | 2.8 | 4.5 | 2.0 | 13.0 | 1.4 | 2.4 | 2.0 | 8.5 |
| j2k | 0.6 | 1.1 | 1.7 | 3.1 | 4.3 | 9.9 | 1.1 | 1.7 | 4.4 | 10.0 |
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
