// The demo on both decoder pages: an image at each resolution, decoded from only the part of the file that this takes, and the time for it.
const $ = (id) => document.getElementById(id), rest = (ms = 0) => new Promise((ok) => setTimeout(ok, ms));
const NAMES = ["Full resolution", "1:2", "1:4", "1:8"], BYTES_PER_MS = 125; // 1 Mbit/s
// Browsers slow down pages that nobody sees, so times from there would be wrong.
const visible = () => document.hidden && new Promise((ok) => document.addEventListener("visibilitychange", ok, { once: true }));
const REASONS = { damaged: "it is damaged or in another format", unsupported: "this decoder does not support it", incomplete: "a part of it is missing" };

export function find(bytes, what) {
  for (let at = bytes.indexOf(what[0]); at >= 0; at = bytes.indexOf(what[0], at + 1)) if (what.every((v, i) => bytes[at + i] === v)) return at;
  return -1;
}

// The first frame of a DICOM file, which follows the table of offsets. Any other file is taken as it is.
function firstFrame(file) {
  const at = find(file, [0xe0, 0x7f, 0x10, 0x00, 0x4f, 0x42, 0, 0, 0xff, 0xff, 0xff, 0xff]);
  if (at < 0) return file;
  const view = new DataView(file.buffer, file.byteOffset, file.length), item = at + 20 + view.getUint32(at + 16, true);
  return file.subarray(item + 8, item + 8 + view.getUint32(item + 4, true));
}

// The values for black and white. Gray images of more than 8 bits are shown without their background and the most extreme 1% at each end.
function contrast({ components, bits = 8, pixels }) {
  if (components > 2 || bits <= 8) return [0, 2 ** bits - 1];
  const step = Math.ceil(pixels.length / 1e5), some = new pixels.constructor(Math.floor(pixels.length / step)).map((_, i) => pixels[i * step]).sort();
  const values = some.at(-1) > some[0] ? some.subarray(some.lastIndexOf(some[0]) + 1) : some;
  return [values[Math.floor(0.01 * values.length)], values[Math.floor(0.99 * values.length)]];
}

function draw(canvas, { width, height, components, pixels }, [black, white]) {
  const image = new ImageData(width, height), { data } = image, scale = 255 / (white - black || 1), [g, b] = components > 2 ? [1, 2] : [0, 0];
  for (let i = 0, o = 0; o < data.length; i += components, o += 4) {
    data[o] = (pixels[i] - black) * scale;
    data[o + 1] = (pixels[i + g] - black) * scale;
    data[o + 2] = (pixels[i + b] - black) * scale;
    data[o + 3] = 255;
  }
  Object.assign(canvas, { width, height }).getContext("2d").putImageData(image, 0, 0);
}

/** `loading`: the promise of a decoder. `codestream`: finds in a file what the decoder takes. */
export async function demo(loading, codestream = (file) => file) {
  const canvas = $("image"), samples = [...document.querySelectorAll("[data-file]")];
  let decoder, first, range, sizes = [], opened = 0, shown = 0;
  const say = (text) => Object.assign($("error"), { textContent: text, hidden: !text });
  const clear = () => canvas.getContext("2d").clearRect(0, 0, canvas.width, canvas.height);

  function show(reduce) {
    draw(canvas, sizes[reduce].frame, range);
    [...$("sizes").children].forEach((row, i) => row.setAttribute("aria-pressed", i === reduce));
  }

  function decodeAll(bytes) {
    const start = performance.now(), { subsampled: rgb } = decoder.info(bytes);
    return decoder.breakpoints(bytes).slice(0, NAMES.length).map((end = bytes.length, reduce) => {
      const part = bytes.subarray(0, end), frame = decoder.decode(part, { reduce, rgb });
      first ??= performance.now() - start;
      return { part, frame };
    });
  }

  function row({ part, frame }, reduce) {
    const button = document.createElement("button"), share = (100 * part.length) / sizes[0].part.length;
    button.type = "button";
    button.innerHTML = `<span><b>${NAMES[reduce]}</b> ${frame.width} × ${frame.height}</span><span class="time">…</span>
      <span class="bar-track"><span class="bar-fill" style="width:${share}%"></span></span><span>${(part.length / 1000).toFixed(part.length < 9950 ? 1 : 0)} KB, ${share.toFixed(share < 9.5 ? 1 : 0)}%</span>`;
    button.onclick = () => { shown++; show(reduce); };
    return button;
  }

  // Milliseconds for one of many decodes in a row, as in the benchmarks. A single one takes several times as long, because the browser has not optimized
  // the code yet, or because the processor has slowed down in a pause.
  async function measure(mine) {
    const target = new Uint8Array(sizes[0].frame.pixels.byteLength);
    const time = async ({ part, frame }, reduce) => {
      await visible();
      const start = performance.now();
      let count = 0, now;
      do { decoder.decode(part, { reduce, rgb: frame.subsampled, target }); count++; } while ((now = performance.now()) - start < 20);
      await rest();
      return (now - start) / count;
    };
    for (let i = 0; i < 10 && opened === mine; i++) await time(sizes[0], 0);
    for (let reduce = 0; reduce < sizes.length; reduce++) {
      const times = [];
      while (times.length < 5 && opened === mine) times.push(await time(sizes[reduce], reduce));
      if (opened !== mine) return;
      const [, , ms] = times.sort((a, b) => a - b);
      $("sizes").children[reduce].querySelector(".time").textContent = `${ms < 10 ? ms.toPrecision(2) : ms.toFixed()} ms`;
    }
  }

  async function open(name, reading) {
    const mine = ++opened, file = new Uint8Array(await reading);
    if (opened !== mine) return;
    shown++;
    say("");
    try {
      sizes = decodeAll(codestream(firstFrame(file)));
    } catch (e) {
      say(`${name} cannot be shown: ${REASONS[e.reason] ?? e.message}`);
      sizes = [];
    }
    $("sizes").replaceChildren(...sizes.map(row));
    if (!sizes.length) return clear();
    $("first").textContent = `${first.toFixed(1)} ms`;
    range = contrast(sizes[0].frame);
    show(0);
    await measure(mine);
  }

  const choose = (sample) => samples.forEach((s) => s.setAttribute("aria-pressed", s === sample));
  const pick = (sample) => { choose(sample); return open(sample.textContent, fetch(sample.dataset.file).then((r) => r.arrayBuffer())); };
  const own = ([file]) => { if (file) { choose(); open(file.name, file.arrayBuffer()); } };

  try { decoder = await loading; } catch (e) { return say(`The decoder does not start in this browser: ${e.message}`); }
  for (const sample of samples) sample.onclick = () => pick(sample);
  $("open").onclick = () => $("file").click();
  $("file").onchange = ({ target }) => { own(target.files); target.value = ""; };
  document.ondragover = (e) => e.preventDefault();
  document.ondrop = (e) => { e.preventDefault(); own(e.dataTransfer.files); };
  $("load").onclick = async () => {
    const mine = ++shown, start = performance.now();
    clear();
    for (let reduce = sizes.length - 1; reduce >= 0; reduce--) {
      await rest(start + sizes[reduce].part.length / BYTES_PER_MS - performance.now());
      if (shown !== mine) return;
      show(reduce);
    }
  };
  await visible();
  await pick(samples[0]);
}
