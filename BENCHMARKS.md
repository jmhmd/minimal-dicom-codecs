# Benchmarks

Written by `node bench/compare.mjs -m "what changed"`, which measures everything again and adds a line to the [history](#history). Do not edit.
Last run: 2026-12-24 21:28 UTC on Apple M2, node 26.8.2, Darwin 27.2.0. One thread everywhere.

Every decoder gets the same frames and gave the same pixels: identical for lossless frames, within 1 for lossy ones. Kakadu is missing because its licence
keeps it away from AI tools; `bench/kakadu.mjs` is there to compare it by hand.

## In the browser: WebAssembly in V8

Time and memory as multiples of this decoder's, so **2.00 is twice as slow, or twice as much memory**. Means over the frames below.

| decoder | language | lossless | lossy | quarter size | slow cores | download | memory |
|---|---|--:|--:|--:|--:|--:|--:|
| **this decoder** | Blood | **1.00** | **1.00** | **1.00** | **1.00** | **20 KB** | **1.00** |
| [OpenJPH](https://github.com/aous72/OpenJPH) 0.33.0 | C++ | 2.66 | 1.81 | 2.44 | 1.94 | 56 KB | 4.24 |
| OpenJPH 0.33.0, module in its repository | C++ | 3.67 | 2.51 | 3.29 | 2.85 | 41 KB | 1.89 |
| OpenJPH, npm package of [cornerstone.js](https://www.npmjs.com/package/@cornerstonejs/codec-openjph) 2.4.12 | C++ | 2.99 | 2.12 | 2.70 | 2.18 | 91 KB | 4.27 |
| [OpenHTJ2K](https://github.com/osamu620/OpenHTJ2K) `7a370ab8` | C++ | 2.17 | 1.19 | 2.03 | 1.67 | 101 KB | 4.40 |
| [PrimeJPEG](https://github.com/alam00000/PrimeJPEG) 0.1.5 | Rust | 2.43 | 3.50 | 2.52 | 2.35 | 880 KB | 6.34 |
| PrimeJPEG 0.1.5, decoder alone | Rust | 2.33 | 3.41 | 2.44 | 2.22 | 596 KB | 3.67 |
| [j2k](https://github.com/frames-sg/j2k) 0.15.1 | Rust | 1.56 | 5.41 | 2.51 | 2.69 | 529 KB | 3.93 |
| [nd-image-codecs](https://github.com/fideus-labs/nd-image-codecs) 0.4.0 | Rust | 2.14 | – | 1.95 | 1.87 | 34 KB | 6.61 |

- *Quarter size*: width and height divided by 4, from just the first bytes of the frame that this takes.
- *Slow cores*: the efficiency cores, as macOS gives them to background work, as a stand-in for a phone. Lossless, lossy and quarter size together.
  Their clock can double from one second to the next, so the decoders are compared round by round: trust the ratios, not the milliseconds.
- *Download*: module and JavaScript, brotli. *Memory*: what holds data in WebAssembly memory after one frame, with the coded frame.
- *PrimeJPEG 0.1.5* is its npm package, *OpenHTJ2K* its own WebAssembly build. The first OpenJPH was compiled here for speed. j2k and nd-image-codecs offer no
  WebAssembly build for plain frames, so their decoders were compiled here with a thin wrapper, like *PrimeJPEG, decoder alone*. A product might do better.
- The other decoders leave the whole image in WebAssembly memory, because that is how these builds hand it over. Only OpenJPH's own module gives out rows.
- OpenHTJ2K and PrimeJPEG also have builds with threads, for pages that are cross-origin isolated. Those were not measured.

## Native

Multiples of this decoder's native build, which is only a test vehicle: the product is the WebAssembly module.

| decoder | language | lossless | lossy | memory |
|---|---|--:|--:|--:|
| **this decoder** | Blood | 1.00 | 1.00 | **1.00** |
| [OpenJPH](https://github.com/aous72/OpenJPH) 0.33.0 | C++ | 2.60 | 1.67 | 2.84 |
| [OpenHTJ2K](https://github.com/osamu620/OpenHTJ2K) `7a370ab8` | C++ | 1.35 | **0.79** | 4.19 |
| PrimeJPEG 0.1.5, decoder alone | Rust | 1.15 | 0.87 | 2.32 |
| [j2k](https://github.com/frames-sg/j2k) 0.15.1 | Rust | **0.90** | 0.91 | 2.13 |
| [nd-image-codecs](https://github.com/fideus-labs/nd-image-codecs) 0.4.0 | Rust | 1.85 | – | 12.35 |

- *Memory*: how much one decode in a fresh process adds to its peak, without the coded frame and the image.
- OpenJPH has no vector code for ARM, only for x86. The other libraries do have it. On x86 the order may well be another.

## Details

nd-image-codecs refuses lossy frames.

### Milliseconds per frame, WebAssembly

|  | CT1 | XA1 | RG3 | MG1 | US1 | 4K | XA1 lossy | RG3 lossy | US1 lossy | 4K lossy |
|---|--:|--:|--:|--:|--:|--:|--:|--:|--:|--:|
| **this decoder** | **0.56** | **2.06** | **4.83** | **31.4** | **1.28** | **61.8** | **1.88** | **4.67** | **2.02** | **59.1** |
| OpenJPH | 1.57 | 5.83 | 13.3 | 91.5 | 3.00 | 145 | 3.35 | 7.76 | 3.67 | 119 |
| OpenJPH, own module | 2.07 | 7.75 | 18.5 | 118 | 4.72 | 202 | 4.66 | 11.4 | 5.15 | 152 |
| OpenJPH, npm | 1.72 | 6.34 | 15.2 | 97.9 | 3.55 | 173 | 3.95 | 9.57 | 4.25 | 132 |
| OpenHTJ2K | 1.27 | 5.41 | 12.8 | 71.7 | 1.96 | 117 | 2.32 | 5.48 | 2.45 | 68.0 |
| PrimeJPEG, npm | 2.40 | 4.55 | 11.3 | 73.8 | 2.29 | 137 | 9.16 | 21.2 | 2.80 | 289 |
| PrimeJPEG | 2.22 | 4.56 | 10.8 | 70.2 | 2.19 | 130 | 8.90 | 20.5 | 2.73 | 285 |
| j2k | 0.81 | 2.81 | 6.33 | 33.2 | 3.21 | 128 | 10.3 | 28.3 | 10.1 | 304 |
| nd-image-codecs | 1.07 | 4.39 | 11.0 | 72.4 | 2.65 | 132 | – | – | – | – |

Quarter of the width and height:

|  | RG3 /4 | MG1 /4 | US1 /4 | 4K /4 | RG3 lossy /4 |
|---|--:|--:|--:|--:|--:|
| **this decoder** | **0.40** | **2.20** | **0.12** | **3.62** | **0.52** |
| OpenJPH | 1.02 | 5.84 | 0.27 | 10.1 | 1.02 |
| OpenJPH, own module | 1.38 | 7.59 | 0.42 | 13.1 | 1.29 |
| OpenJPH, npm | 1.13 | 6.31 | 0.31 | 11.1 | 1.13 |
| OpenHTJ2K | 0.95 | 4.91 | 0.19 | 8.48 | 0.88 |
| PrimeJPEG, npm | 0.89 | 4.56 | 0.28 | 8.30 | 2.17 |
| PrimeJPEG | 0.84 | 4.49 | 0.26 | 8.07 | 2.13 |
| j2k | 0.80 | 3.35 | 0.36 | 8.94 | 2.28 |
| nd-image-codecs | 0.75 | 4.24 | 0.23 | 7.52 | – |

On the efficiency cores:

|  | CT1 | RG3 | US1 | RG3 lossy | US1 lossy | RG3 /4 | US1 /4 |
|---|--:|--:|--:|--:|--:|--:|--:|
| **this decoder** | **4.59** | **36.3** | **9.80** | **39.9** | **17.1** | **3.06** | **0.92** |
| OpenJPH | 10.8 | 95.2 | 20.4 | 56.8 | 25.9 | 6.07 | 1.72 |
| OpenJPH, own module | 13.4 | 135 | 37.9 | 79.1 | 36.9 | 8.92 | 2.67 |
| OpenJPH, npm | 11.8 | 104 | 24.1 | 60.0 | 28.5 | 7.11 | 2.07 |
| OpenHTJ2K | 9.37 | 82.2 | 16.0 | 47.9 | 20.6 | 6.08 | 1.56 |
| PrimeJPEG, npm | 19.5 | 82.1 | 17.6 | 203 | 18.7 | 5.83 | 2.01 |
| PrimeJPEG | 16.0 | 78.3 | 16.1 | 187 | 18.9 | 6.56 | 1.80 |
| j2k | 6.94 | 51.1 | 25.5 | 237 | 79.5 | 6.11 | 3.03 |
| nd-image-codecs | 8.25 | 74.3 | 21.4 | – | – | 5.35 | 1.51 |

### MB of WebAssembly memory

Used:

|  | CT1 | XA1 | RG3 | MG1 | US1 | 4K | XA1 lossy | RG3 lossy | US1 lossy | 4K lossy |
|---|--:|--:|--:|--:|--:|--:|--:|--:|--:|--:|
| **this decoder** | **0.7** | **1.2** | **1.9** | **13.2** | **0.9** | **23.9** | **0.8** | **1.0** | **1.0** | **7.0** |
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
| **this decoder** | **0.9** | **1.6** | **2.6** | **15.1** | **1.9** | **28.3** | **1.3** | **1.8** | **2.0** | **11.2** |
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
| **this decoder** | **0.50** | 1.88 | 4.46 | 28.9 | 1.20 | 50.9 | 1.64 | 4.07 | 1.75 | 51.6 |
| OpenJPH | 1.38 | 4.88 | 11.1 | 80.4 | 2.71 | 142 | 2.51 | 5.63 | 3.29 | 101 |
| OpenHTJ2K | 0.74 | 2.74 | 6.49 | 42.2 | 1.27 | 63.8 | **1.30** | **3.09** | 1.42 | **40.5** |
| PrimeJPEG | 0.63 | 2.26 | 5.48 | 32.6 | **1.14** | 59.3 | 1.65 | 3.68 | **1.29** | 44.4 |
| j2k | **0.50** | **1.82** | **4.15** | **21.7** | 1.20 | **39.9** | 1.62 | 3.70 | 1.42 | 48.4 |
| nd-image-codecs | 0.84 | 3.36 | 8.54 | 58.5 | 2.07 | 102 | – | – | – | – |

### MB of memory, native

|  | CT1 | XA1 | RG3 | MG1 | US1 | 4K | XA1 lossy | RG3 lossy | US1 lossy | 4K lossy |
|---|--:|--:|--:|--:|--:|--:|--:|--:|--:|--:|
| **this decoder** | **0.5** | **0.7** | **0.9** | **1.5** | **1.0** | **4.8** | **0.7** | **1.0** | **1.0** | **5.1** |
| OpenJPH | 1.0 | 1.6 | 2.5 | 15.5 | 2.4 | 29.3 | 1.2 | 1.7 | 2.4 | 12.1 |
| OpenHTJ2K | 1.5 | 2.4 | 3.9 | 17.6 | 3.9 | 35.3 | 2.0 | 3.1 | 3.5 | 15.5 |
| PrimeJPEG | 1.0 | 1.7 | 2.7 | 4.4 | 2.0 | 12.9 | 1.4 | 2.3 | 2.1 | 8.4 |
| j2k | 0.6 | 1.1 | 1.7 | 3.2 | 4.3 | 9.9 | 1.1 | 1.7 | 4.4 | 10.1 |
| nd-image-codecs | 1.6 | 6.1 | 17.9 | 84.1 | 4.3 | 111.2 | – | – | – | – |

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
