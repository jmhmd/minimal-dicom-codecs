// Turns the runs in bench/results.json into htj2k/BENCHMARKS.md. See compare.mjs.
// `head` and `row` make lines of a table, `bold` marks the smallest value of each column.
const LABELS = {
  blood: ["**this decoder**", "Blood"], openjph: ["[OpenJPH](https://github.com/aous72/OpenJPH) 0.33.0", "C++"], "openjph-own": ["OpenJPH 0.33.0, module in its repository", "C++"],
  cornerstone: ["OpenJPH, npm package of [cornerstone.js](https://www.npmjs.com/package/@cornerstonejs/codec-openjph) 2.4.12", "C++"],
  openhtj2k: ["[OpenHTJ2K](https://github.com/osamu620/OpenHTJ2K) `7a370ab8`", "C++"], primejpeg: ["[PrimeJPEG](https://github.com/alam00000/PrimeJPEG) 0.1.5", "Rust"], prime: ["PrimeJPEG 0.1.5, decoder alone", "Rust"],
  j2k: ["[j2k](https://github.com/frames-sg/j2k) 0.15.1", "Rust"], ndic: ["[nd-image-codecs](https://github.com/fideus-labs/nd-image-codecs) 0.4.0", "Rust"],
};
const SHORT = { blood: "**this decoder**", openjph: "OpenJPH", "openjph-own": "OpenJPH, own module", cornerstone: "OpenJPH, npm", openhtj2k: "OpenHTJ2K", primejpeg: "PrimeJPEG, npm", prime: "PrimeJPEG", j2k: "j2k", ndic: "nd-image-codecs" };
const mean = (l) => (l.length ? Math.exp(l.reduce((s, v) => s + Math.log(v), 0) / l.length) : undefined);  // geometric
const row = (cells) => `| ${cells.join(" | ")} |`, head = (cells, left) => `${row(cells)}\n|${cells.map((_, i) => (i < left ? "---" : "--:")).join("|")}|`;
const ms = (v) => (v === undefined ? "–" : v >= 100 ? v.toFixed(0) : v >= 10 ? v.toFixed(1) : v.toFixed(2)), mb = (v) => (v === undefined ? "–" : (v / 1048576).toFixed(1)), times = (v) => (v === undefined ? "–" : v.toFixed(2)), kb = (v) => (v >= 1e6 ? `${(v / 1e6).toFixed(1)} MB` : `${Math.round(v / 1000)} KB`);

/** How many times as much `other` takes as `mine`: the geometric mean over the frames that both have. */
const ratio = (mine, other, ids) => mean(ids.filter((i) => mine[i] !== undefined && other[i] !== undefined).map((i) => other[i] / mine[i]));
const best = (values) => Math.min(...values.filter((v) => v !== undefined));

export function table(runs, frames) {
  const { date, machine, wasm, native, held } = runs.at(-1), all = frames.map((f) => f.id), full = frames.filter((f) => !f.reduce).map((f) => f.id), small = frames.filter((f) => f.reduce).map((f) => f.id);
  const lossy = full.filter((i) => /lossy/.test(i)), lossless = full.filter((i) => !lossy.includes(i));
  for (const [part, key] of [[wasm, "used"], [native, "peak"]]) for (const its of Object.values(part)) its.total = Object.fromEntries(Object.entries(its[key]).map(([i, v]) => [i, v + held[i]]));
  // The smallest value of each column is bold.
  const bold = (rows, columns, show) => { const least = columns.map((c) => best(rows.map((r) => c(r)))); return rows.map((r) => columns.map((c, i) => { const v = c(r), s = (show[i] ?? show)(v); return v !== undefined && s === (show[i] ?? show)(least[i]) ? `**${s}**` : s; })); };
  const summary = (part, more, shows) => {
    const names = Object.keys(part), to = (key, ids) => (n) => ratio(part.blood[key], part[n][key], ids);
    const cells = bold(names, [to("ms", lossless), to("ms", lossy), ...more.map((f) => f(part)), to("total", full)], [times, times, ...shows, times]);
    return names.map((n, i) => row([LABELS[n][0], LABELS[n][1], ...cells[i]])).join("\n");
  };
  const grid = (part, key, ids, show) => { const names = Object.keys(part).filter((n) => ids.some((i) => part[n][key][i] !== undefined)), cells = bold(names, ids.map((i) => (n) => part[n][key][i]), show); return `${head(["", ...ids], 1)}\n${names.map((n, i) => row([SHORT[n], ...cells[i]])).join("\n")}`; };
  // How far this decoder is ahead of the best other one. Below 1 it is behind.
  const lead = (part, key, ids) => { const [v, n] = Object.keys(part).filter((n) => n !== "blood").map((n) => [ids.every((i) => part[n][key][i] !== undefined) ? ratio(part.blood[key], part[n][key], ids) : Infinity, n]).sort((a, b) => a[0] - b[0])[0]; return `${times(v)} (${SHORT[n]})`; };
  const history = runs.map((r) => row([r.date.slice(0, 10), r.note || "–", ms(mean(lossless.map((i) => r.wasm.blood.ms[i]))), lead(r.wasm, "ms", lossless), ms(mean(lossy.map((i) => r.wasm.blood.ms[i]))), lead(r.wasm, "ms", lossy), mb(mean(full.map((i) => r.wasm.blood.used[i]))), kb(r.wasm.blood.size.brotli), lead(r.native, "ms", lossless), lead(r.native, "ms", lossy)]));
  return `# Benchmarks

Written by \`node bench/compare.mjs -m "what changed"\`, which measures everything again and adds a line to the [history](#history). Do not edit.
Last run: ${date} UTC on ${machine}. One thread everywhere.

Every decoder gets the same frames and gave the same pixels: identical for lossless frames, within 1 for lossy ones. Kakadu is missing because its licence
keeps it away from AI tools; \`bench/kakadu.mjs\` is there to compare it by hand.

## In the browser: WebAssembly in V8

Time and memory as multiples of this decoder's, so **2.00 is twice as slow, or twice as much memory**. Means over the frames below.

${head(["decoder", "language", "lossless", "lossy", "quarter size", "slow cores", "download", "memory"], 2)}
${summary(wasm, [(p) => (n) => ratio(p.blood.ms, p[n].ms, small), (p) => (n) => ratio(p.blood.slow, p[n].slow, all), (p) => (n) => p[n].size.brotli], [times, times, kb])}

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

${head(["decoder", "language", "lossless", "lossy", "memory"], 2)}
${summary(native, [], [])}

- *Memory*: the coded frame, the image, and how much more one decode in a fresh process adds to its peak.
- OpenJPH has no vector code for ARM, only for x86. The other libraries do have it. On x86 the order may well be another.

## Details

nd-image-codecs refuses lossy frames.

### Milliseconds per frame, WebAssembly

${grid(wasm, "ms", full, ms)}

Quarter of the width and height:

${grid(wasm, "ms", small, ms)}

On the efficiency cores:

${grid(wasm, "slow", all.filter((i) => wasm.blood.slow[i] !== undefined), ms)}

### MB of memory, WebAssembly

In all, with the coded frame and the image in JavaScript:

${grid(wasm, "total", full, mb)}

Used of WebAssembly memory:

${grid(wasm, "used", full, mb)}

Reserved from the browser:

${grid(wasm, "reserved", full, mb)}

### Milliseconds per frame, native

${grid(native, "ms", full, ms)}

### MB of memory, native

In all, with the coded frame and the image:

${grid(native, "total", full, mb)}

Without these two:

${grid(native, "peak", full, mb)}

### The frames

${head(["", "size", "coded", "bits per sample"], 1)}
${frames.filter((f) => !f.reduce).map((f) => row([f.id, f.what, `${(f.bytes / 1e6).toFixed(2)} MB`, ((8 * f.bytes) / f.samples).toFixed(2)])).join("\n")}

## History

Milliseconds and MB are geometric means over the frames, in WebAssembly, and *MB* is what is used of its memory. *Lead*: how many times as long the best other decoder takes, which hardly depends on what else
the computer is doing. Below 1 this one is behind.

${head(["date", "what changed", "lossless ms", "lead", "lossy ms", "lead", "MB", "download", "native lossless lead", "native lossy lead"], 2)}
${history.join("\n")}
`;
}
