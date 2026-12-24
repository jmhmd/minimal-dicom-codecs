// Host for build/dist/htj2k.wasm in browsers, workers and Node.
//
//   const decoder = await createDecoder(fetch("htj2k.wasm"));
//   const { width, height, components, bits, signed, pixels } = decoder.decode(bytes);
//   const small = decoder.decode(bytes, { reduce: 2 });     // a quarter as wide and high
//   const needed = decoder.breakpoints(bytes);              // small needs only the first needed[2] bytes
//
// The module hands out finished rows a stripe at a time, and they go straight to where they are wanted. WebAssembly
// memory never holds the whole image, only the coded frame and what the decoder works on.

const STRIPE = 1 << 16; // bytes of pixels per call, unless a single row has more
const START = 1 << 16; // bytes of a frame to hand over first: its header, and often a small size too
const INFO = 40; // 32-bit words set aside for what the module says about a frame
const INCOMPLETE = 4;
const REASONS = [, "damaged", "unsupported", "out of memory", "incomplete"];

export class FrameError extends Error {
  constructor(status) {
    super(`HTJ2K frame: ${REASONS[status]}`);
    this.name = "FrameError";
    this.reason = REASONS[status];
    this.status = status;
  }
}

/**
 * Takes the module as bytes, a Response, a promise of either, or a compiled WebAssembly.Module. Compile it once and share it:
 * a Module can be posted to workers.
 */
export async function createDecoder(source) {
  source = await source;
  if (typeof source.arrayBuffer === "function") source = await source.arrayBuffer();
  const module = source instanceof WebAssembly.Module ? source : await WebAssembly.compile(source);
  return new Decoder(module, (await WebAssembly.instantiate(module, {})).exports);
}

class Decoder {
  #module;
  #wasm;
  #state;
  #frame = null;

  constructor(module, wasm) {
    this.#module = module;
    this.#wasm = wasm;
    this.#state = wasm.memory.buffer.byteLength;
  }

  /**
   * What a frame's header says, without its pixels. `levels` is how many times its size can be halved. With `reduce`, width and height
   * are those that `decode` would give.
   */
  info(bytes, { reduce = 0 } = {}) {
    return this.#open(bytes, reduce).info;
  }

  /**
   * How many of its first bytes a frame needs for each size: `breakpoints(bytes)[reduce]`. `bytes` may be just the beginning of the
   * frame. What that does not tell is undefined, or taken from the lengths of the tile-parts, if the header has them. Those could be
   * wrong in theory; then decoding says that the frame is incomplete.
   */
  breakpoints(bytes) {
    const frame = this.#open(bytes, 0), { hb_breakpoints, memory } = this.#wasm, ends = frame.data - 4 * INFO;
    this.#give(frame, Infinity);
    const status = this.#call(() => hb_breakpoints(this.#state, frame.data, frame.length, frame.scratch, frame.words, ends, INFO));
    if (status) throw new FrameError(status);
    return Array.from(new Uint32Array(memory.buffer, ends, frame.info.levels + 1), (n) => n || undefined);
  }

  /**
   * Decodes a frame. `reduce` halves width and height that many times, rounded up, or as many times as the frame allows. That takes less
   * time and memory, and only the beginning of most frames: see `breakpoints`. `pixels` has the components interleaved, as 8-bit integers
   * for up to 8 bits per sample and 16-bit ones above. It is a new array, which can be transferred, or a view of `target`, a buffer or
   * typed array with enough room.
   */
  decode(bytes, options = {}) {
    // A target may also stand alone.
    const { reduce = 0, target } = options?.byteLength === undefined ? (options ?? {}) : { target: options };
    let pixels, all;
    const info = this.decodeRows(bytes, (rows, y, { width, height, components, bits, signed }) => {
      if (!all) {
        // Not before the first rows are there: a damaged header can claim any size.
        const type = bits > 8 ? (signed ? Int16Array : Uint16Array) : signed ? Int8Array : Uint8Array, count = width * height * components;
        pixels = target ? new type(target.buffer ?? target, target.byteOffset ?? 0, count) : new type(count);
        all = new Uint8Array(pixels.buffer, pixels.byteOffset, pixels.byteLength);
      }
      all.set(rows, y * (all.length / height)); // a whole number, unlike y / height
    }, { reduce });
    return { ...info, pixels };
  }

  /**
   * Decodes a frame without keeping it: calls `use(rows, y, info)` for one stripe after another, where `rows` has the bytes of
   * some whole rows, the first of them row `y`. They are only valid during the call. If a frame turns out to be damaged
   * later on, this throws after some calls.
   */
  decodeRows(bytes, use, { reduce = 0 } = {}) {
    const frame = this.#open(bytes, reduce), { info, row, rows, words, needed } = frame;
    this.#give(frame, reduce ? needed : Infinity);
    for (let y = 0; y < info.height; ) {
      const n = Math.min(rows, info.height - y) * row, { hb_frame, memory } = this.#wasm;
      const status = this.#call(() => hb_frame(this.#state, frame.data, frame.length, frame.scratch, words, frame.stripe, n));
      if (status === INCOMPLETE && this.#give(frame, 2 * frame.length)) continue;
      if (status) throw new FrameError(status);
      use(new Uint8Array(memory.buffer, frame.stripe, n), y, info);
      if (this.#frame !== frame) throw new Error("the decoder was used for another frame meanwhile");
      y += rows;
    }
    return info;
  }

  /**
   * Lets go of all WebAssembly memory, which otherwise stays as large as the largest frame needed. The decoder can be used again
   * at once in a worker. On a page's main thread wait for this first: older versions of Chrome refuse to make an instance
   * synchronously there.
   */
  async release() {
    this.#wasm = this.#frame = null;
    const { exports } = await WebAssembly.instantiate(this.#module, {});
    this.#wasm ??= exports;
  }

  // Reads the header, and hands over no more of the frame than that takes. In memory lie the state, what the module says about the frame,
  // the coded frame, scratch memory, and one stripe of rows.
  #open(bytes, reduce) {
    if (!(reduce >= 0)) throw new RangeError(`reduce is ${reduce}, not 0 or more`);
    if (!(bytes instanceof Uint8Array)) bytes = ArrayBuffer.isView(bytes) ? new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength) : new Uint8Array(bytes);
    const wasm = (this.#wasm ??= new WebAssembly.Instance(this.#module, {}).exports), said = this.#state + wasm.hb_decoder_size();
    const frame = { bytes, data: said + 4 * INFO, length: 0, words: 0, row: 0, rows: 0 };
    this.#frame = null;
    this.#give(frame, START);
    let status;
    do status = this.#call(() => wasm.hb_frame_info(this.#state, frame.data, frame.length, Math.min(reduce, 32), said, INFO));
    while (status === INCOMPLETE && this.#give(frame, 2 * frame.length));
    if (status) throw new FrameError(status);
    const [width, height, components, bits, signed, size, words, levels, halved, needed] = new Uint32Array(wasm.memory.buffer, said, 10);
    frame.info = { width, height, components, bits, signed: signed === 1, levels, reduce: halved };
    frame.words = words;
    frame.needed = needed;
    frame.row = size / height;
    frame.rows = Math.min(height, Math.max(1, Math.floor(STRIPE / frame.row)));
    return (this.#frame = frame);
  }

  // Hands over the first `length` bytes of a frame, or all if there are fewer, and makes room behind them. Returns whether they are more than
  // before.
  #give(frame, length) {
    const { bytes, data, length: from } = frame, to = Math.max(from, Math.min(length, bytes.length));
    frame.length = to;
    frame.scratch = (data + to + 15) & ~15;
    frame.stripe = frame.scratch + frame.words * 4;
    this.#need(frame.stripe + frame.rows * frame.row);
    new Uint8Array(this.#wasm.memory.buffer).set(bytes.subarray(from, to), data + from);
    return to > from;
  }

  #need(size) {
    const more = size - this.#wasm.memory.buffer.byteLength;
    if (more <= 0) return;
    try {
      this.#wasm.memory.grow(Math.ceil(more / 65536));
    } catch {
      throw new FrameError(3);
    }
  }

  #call(function_) {
    try {
      return function_();
    } catch (e) {
      // A trap. No frame should cause one, but the instance is not to be trusted after it.
      this.#wasm = this.#frame = null;
      throw e;
    }
  }
}
