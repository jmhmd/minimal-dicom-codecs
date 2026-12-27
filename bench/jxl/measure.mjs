// Shared by bench/jxl/compare.mjs and its page in Chrome.
export const FORMS = { jpeg: ".jpg", steps: "-prog.jxl", plain: "-plain.jxl", gradient: "-fd1.jxl", same: "-same.j2c", lossless: "-lossless.j2c" };
export const SIZES = [0, 1, 2, 3];

// The median over rounds, in ms for a picture. A round decodes all files of a set one after another, as an application would. The same picture again and again
// would suit the processor's branch prediction too well.
export async function measure(ways, files, decoders, rounds, least) {
  const times = ways.map(() => []);
  for (let round = -2; round < rounds; round++) {
    for (const [i, { who, form, reduce }] of ways.entries()) {
      const start = performance.now();
      let count = 0;
      do {
        for (const bytes of files[form]) {
          const made = decoders[who](bytes, reduce);
          if (made?.then) (await made).close();
          count++;
        }
      } while (performance.now() - start < least);
      if (round >= 0) times[i].push((performance.now() - start) / count);
    }
  }
  return ways.map((way, i) => ({ ...way, ms: times[i].sort((a, b) => a - b)[times[i].length >> 1] }));
}
