# Loading HTJ2K stacks faster: research notes

Measured on 2026-12-25 with [prototypes](bench/delivery/README.md), in Chrome on an Apple M2. None of it is built yet, neither here nor in the app.

**Question:** how can a Cornerstone3D viewer whose storage and delivery run on Cloudflare show medical images as fast as possible, with stacks of about
1,000 slices, on weak devices and slow networks? Whatever is shown must keep the full bit depth and work with the standard DICOM tools.

**Already in place in the app:** fetch priorities, a tuned load order and batch size, a fixed number of sub-resolutions per image with stored byte
offsets, and for some modalities a low-resolution start that is upgraded later.

*Quarter size* means a quarter of the width and of the height. KB is 1,024 bytes. Numbers marked "calculated" follow from size and link speed; all
others were measured.

## What to do

Delivery limits the speed, not decoding: a 512x512 CT slice decodes in 0.5 ms, but its 198 KB take 0.16 s at 10 Mbit/s and 1 s on slow 4G
(calculated).

1. **Check the [delivery settings](#settings-to-check).** Uncompressed metadata alone can cost 6.7 s on slow 4G (calculated).
2. **Store an [overview file](#overview-file-for-a-stack) per stack at ingest:** every slice at quarter size, lossy, with full bit depth. Start with
   slices coded one by one (5.4 MB per 1,000 CT slices), because that is ordinary HTJ2K. Fetch it for the top studies of the worklist, and every slice
   has a preview the moment a study opens.
3. **Fetch the wanted slice with [one streaming request](#one-slice-streaming-or-byte-ranges)** and decode each size as it completes, instead of a
   low-resolution range followed by an upgrade.
4. **Load no more of a [large image](#large-images) than the screen shows.**
5. **If slow links matter, code 8 neighbouring slices together** in the overview file. That brings it down to 2.1 MB.

Open decision: whether to write the ingest script for the overview file and the matching browser code, in a new folder of this repo.

## Overview file for a stack

Low-resolution starts of the lossless files are a poor filling, because most of their bytes store noise exactly. Coded lossy at the same size, a slice
needs 3 to 8 times less.

Chest CT, 1,000 slices, 10 Mbit/s, 50 ms round trip, priorities on. The reader starts dragging after 1 s, at 150 slices per second:

| What the file holds, at quarter size | Per slice | Whole file | Complete after | Right slice shown while dragging | Lossless slices after 5.9 s |
|---|--:|--:|--:|--:|--:|
| No overview file | – | – | – | 1% | 34 |
| Starts of the lossless files, joined | 16.6 KB | 17 MB | about 14 s (calculated) | 9–13% | 3 |
| Lossy, one by one | 5.3 KB | 5.4 MB | 4.9 s | 37% | 3–4 |
| Lossy, 8 neighbours coded together | 2.0 KB | 2.1 MB | 1.9 s | 84–85% | 22 |

- **The price** is in the last column: lossless prefetching starts later.
- **Distance:** averaged over the whole drag, the nearest slice with a picture was about 120 slices away without an overview file, 0.8 with "one by one" and
  0.4 with "together".
- **Jumps:** with either lossy file, a far slice had its preview within 22 ms and was lossless after 0.23 to 0.27 s.
- **About 50 Mbit/s:** complete after about 1.0 s (one by one) or 0.45 s (together), and the right slice was always there.
- **Slow 4G:** after 5.9 s, 98 (one by one) or 256 (together) of the 1,000 slices had a preview. The whole file takes about 27 or 10 s (calculated).
- **Look:** "one by one" could not be told from the lossless start of the same size. "Together" is slightly smoother, with all structures still there.
  Against the lossless quarter-size picture they are off by 11.7 and 20.6 HU (root mean square).
- **MR (384x384):** quarter size is only 96x96, so half size works better. With 8 slices together it also takes 2.0 KB per slice, looks close to the
  17.9 KB half-size start of the lossless file, and clearly better than its 5.3 KB quarter-size start.
- **One file or 1,000 small requests** made no difference in speed (4.90 against 4.95 s). The gain of one file is a single cache entry at Cloudflare
  instead of 1,000 that can each miss, and a single thing to prefetch.

### Using it

- Ask for the wanted slice at high priority and for the overview file at low priority at the same time. Start prefetching lossless slices only when the
  overview is complete.
- Window and level work, because the bit depth is kept. The values are approximate, so lock measuring tools until the lossless slice is there.
- Coding together needs 8 neighbours of the same size and orientation. Code any others one by one.

### The format that was tested

- **Pictures:** each lossless slice decoded with `{ reduce: 2 }`, as unsigned 13-bit values that start at -1024 HU.
- **One by one:** each picture as lossy HTJ2K in RPCL order with a quantiser step of 32 HU (OpenJPH: `-bit_depth 13 -reversible false -qstep 0.00390625`).
- **Together:** an orthonormal Haar transform over 8 neighbours gives one mean and 1 + 2 + 4 differences. Each is coded as a signed 16-bit picture with
  a step of 64 (`-bit_depth 16 -signed true -reversible false -qstep 0.0009765625`; for MR at half size the step was 16). The mean is √8 times as large as the
  pixels, so only values up to 11,584 fit into 16 bits. Scale larger ones first.
- **Header:** all pictures of a file have the same main header, about 130 bytes up to the first SOT marker (`FF90`). It is stored once and put in front
  of each picture before decoding.
- **Order:** every 32nd slice or group of 8 first, then the gaps at every 16th, 8th, 4th and 2nd, then the rest. So the whole stack is covered early.
- **Index:** a real file needs one with the size of each picture. The test sent the sizes separately.
- **Decoding** took 0.10 ms per slice one by one and 0.15 ms together.

This undoes the transform for one group (tested):

```js
// planes: the 8 decoded pictures of a group: the mean, then 1, 2 and 4 differences
function eightSlices(planes) {
  let slices = [planes[0]], next = 1;
  while (slices.length < 8) {
    slices = slices.flatMap((mean) => {
      const difference = planes[next++];
      return [1, -1].map((sign) => Float32Array.from(mean, (v, i) => (v + sign * difference[i]) * Math.SQRT1_2));
    });
  }
  return slices;
}
```

## One slice: streaming or byte ranges

Time until the wanted CT slice was shown at each size:

| Link | Request | Quarter size | Half size | Lossless |
|---|---|--:|--:|--:|
| 10 Mbit/s, 50 ms | range, then upgrade | 68–84 ms | 180–200 ms | 292–321 ms |
| | one streaming request | 75–94 ms | 108–126 ms | 220–248 ms |
| Slow 4G (1.6 Mbit/s, 150 ms) | range, then upgrade | 374–377 ms | 1,073–1,077 ms | 1,812–1,855 ms |
| | one streaming request | 404–411 ms | 816–824 ms | 1,602–1,608 ms |
| About 50 Mbit/s, 20 ms | one streaming request | 27–37 ms | 36–43 ms | 58–73 ms |

- **Why:** the upgrade costs another round trip. Sending both range requests at once should avoid that too (not tested).
- **How:** read the response in pieces, call `breakpoints` with what has arrived, and `decode` with `reduce` when another size is complete. Both are in
  `web/htj2k.mjs`; the [README](htj2k/README.md#using-it) has an example.
- **Stored byte offsets** are mostly redundant. If the encoder writes a tile-part for each size and their lengths into the header (the TLM marker), the
  decoder knows all offsets after 168 bytes. Stored ones only help to ask for an exact range when stopping at a low resolution on purpose, as for
  thumbnails.
- **The fixed number of sub-resolutions** is fine. The CT slice needs 16.8 KB for 128x128, 58.5 KB for 256x256 and 193.5 KB in full.
- **Choosing a size by network speed** is not needed when streaming, because each size appears as soon as the link has delivered it. For CT slices it
  only matters below about 10 Mbit/s.
- **Cornerstone's own `streaming` option** (5.29.8) guesses the size from the percentage received: half size from 8%, full size from 27%. The CT slice
  needs 30% for half size.

## Large images

A mammogram of 3064x4774 pixels has 12.9 MB. Its quarter size, 766x1194, already fills a screen:

| Quarter size as | Size | At 10 Mbit/s (calculated) | Look at 1:1 |
|---|--:|--:|---|
| Start of the lossless file | 801 KB | 0.66 s | exact |
| Lossy | 141 KB | 0.12 s | the same |
| Lossy | 62 KB | 0.05 s | close |

Check the rules on lossy mammograms first, even for a short preview. A search did not turn up a text that settles it.

## Settings to check

- **Metadata compression:** `application/dicom+json` is not among the types that Cloudflare compresses by default. The metadata of 239 slices has 1.34 MB
  plain and 18 KB with gzip. Use a Compression Rule, or compress it at the origin.
- **Caching of frames:** on Free, Pro and Business plans, Cloudflare by default does not cache the answer to a request with an `Authorization` header,
  unless its `Cache-Control` has `public`, `s-maxage` or `must-revalidate`. `cf-cache-status: HIT` shows that caching works.
  **Patient data:** a cached copy goes to anyone who asks for that URL, whatever their `Authorization` header says. Make frames cacheable only if a Worker
  checks access before the cache is asked.
- **Byte ranges from a Worker:** Workers Caching does not store a `206` that the Worker makes itself. Return the whole file with `200`, and Cloudflare cuts
  the range.
- **HTTP/3:** the zone's setting does not enable it for R2 custom domains.
- **Same origin:** frames from another origin can cost an extra round trip per new URL for the CORS check.
- **Cornerstone's defaults** (5.29.8), wherever its own loader is still used: 200 downloads at once, no fetch priority, no timeout or retry, and a running
  download is never aborted. A jump in the 239-slice CT at 10 Mbit/s took 36 to 37 s that way, and 0.8 to 0.9 s with 4 at once.
- **Memory:** keep the compressed frames and decode the slice being shown. That is about 200 MB for 1,000 CT slices instead of 520 MB
  (calculated).
- **Loader:** from a response in memory to a drawable image took 0.24 ms per slice with this decoder and 0.85 ms with Cornerstone's loader, eight slices at
  a time with four workers each. One at a time it was 0.95 and 2.9 ms.

## Ruled out

- **Video previews.** They have 8 bits, so narrow windows would show bands and HU values would be off.
- **A custom protocol over WebSocket.** With the same scheduler, the first picture came at most 0.08 s sooner than over HTTP, and lossless was no faster
  overall. It would need its own flow control, one lost packet holds up everything behind it, and a Worker has to pump every frame. WebTransport would
  avoid the lost-packet problem, but Cloudflare does not list it for Workers.
- **Full-size lossy slices.** At about 9 KB they worked, but the overview file does the same with less. At 2 KB they look smeared, although their error
  in dB equals that of the quarter-size start. Compare pictures, not only dB.
- **GPU decoding for stacks.** Sending a CT frame to the GPU and running a trivial step already takes 0.3 ms in Chrome, and the whole decode 0.5 ms. Only
  single frames above about one megapixel would gain.

Why priorities matter, on Cloudflare's real edge: with 38 downloads running at 10 Mbit/s, a wanted 118 KB file took 3.2 s without them, 0.22 s with
`priority: "high"` over HTTP/3, and 0.28 s over HTTP/2.

## How it was measured

- **Images:** three public series from the NCI Imaging Data Commons (bucket `idc-open-data`). The 1,000-slice stack repeats the chest CT back and forth.
  - Chest CT: 239 slices of 512x512, 1.25 mm, 198 KB each lossless (`7f031cc8-5959-433b-b6ef-c1baebe1839f`)
  - Body CT: 101 slices of 512x512, 3 mm, 173 KB (`3c011607-023f-41af-80c0-82abd975b6fd`)
  - MR: 208 slices of 384x384, 1 mm, 51 KB (`7f032768-6d05-4879-b963-e22e4e932005`)
  - Mammogram: `MG1.j2c` from the test files of openjphjs
- **Link:** simulated in an HTTP/2 server that follows the browser's priorities, with a set bandwidth and round trip and a window that grows as in TCP.
  1 MB at 10 Mbit/s took 0.93 s; the ideal is 0.85 s. The fast link was set to 100 Mbit/s, but the machine only reached about 50.
- **Reader:** opens slice 600, drags to 900 between seconds 1 and 3, jumps to 150 at 3.7 s; the run ends at 5.9 s.
- **Repeats:** every variant in the tables ran at least twice per link. Where the runs differ, the tables show the range.
- **Versions:** Chrome 156, Cornerstone3D 5.29.8, and this decoder at commit `2f5be6e`.
- **Scripts:** [bench/delivery](bench/delivery/README.md) has them, with the command for each result.

## Not tested

- The real app, its Cloudflare zone, a phone, Safari and Firefox, and networks that lose packets.
- The look on more than one slice each of the two CTs, the MR and the mammogram. It was judged by eye, so try it on your own studies.
- The app's own files. They have a tile-part per size, but whether the TLM marker is there is not known, and the decoder needs it to find all offsets at
  once. Their low-resolution start was assumed to be quarter size.
- Keeping files on the device for flaky networks. That puts patient data there, so it needs a policy decision first.

## Sources

- Cloudflare: [content compression](https://developers.cloudflare.com/speed/optimization/content/compression/),
  [Compression Rules](https://developers.cloudflare.com/rules/compression-rules/settings/),
  [when responses are cached](https://developers.cloudflare.com/cache/concepts/cache-responses/#bypass),
  [what the cache key contains](https://developers.cloudflare.com/workers/cache/cache-keys/),
  [ranges and Workers Caching](https://developers.cloudflare.com/workers/cache/configuration/#range-requests),
  [HTTP/3](https://developers.cloudflare.com/speed/optimization/protocol/http3/),
  [HTTP/3 priorities](https://blog.cloudflare.com/better-http-3-prioritization-for-a-faster-web/),
  [HTTP/2 priorities](https://developers.cloudflare.com/speed/optimization/protocol/enhanced-http2-prioritization/),
  [protocols in Workers](https://developers.cloudflare.com/workers/reference/protocols/)
- [Fetch standard](https://fetch.spec.whatwg.org/) (CORS checks per URL)
- [Browser support for fetch priority](https://raw.githubusercontent.com/mdn/browser-compat-data/main/api/Request.json) (Chrome 101, Firefox 132, Safari 17.2)
- [DICOM's HTJ2K syntax in RPCL order](https://dicom.nema.org/medical/dicom/current/output/chtml/part05/sect_10.18.html)
