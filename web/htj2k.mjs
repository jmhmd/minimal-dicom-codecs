// Host for build/dist/htj2k.wasm in browsers, workers and Node. htj2k/README.md describes its interface.
//
// The module hands out finished rows a stripe at a time, and they go straight to where they are wanted. So WebAssembly memory never holds
// the whole image, nor all of a large coded frame.

const STRIPE = 1 << 16; // bytes of pixels per call, unless a single row has more
const START = 1 << 16; // bytes of a frame to hand over first: the header, and often a small size too
const INFO = 40; // 32-bit words for what the module says about a frame
const ASKS = 66; // 32-bit words at the end of scratch memory for what it asks for
const [INCOMPLETE, NEED_DATA, GATHER, NEED_ROOM] = [4, 5, 6, 7];
const GATHERED = 0xffffffff; // in place of where the window starts: it holds the blocks asked for, one after another
const REASONS = [, "damaged", "unsupported", "out of memory", "incomplete"];

export class FrameError extends Error {
  constructor(status) {
    super(`HTJ2K frame: ${REASONS[status]}`);
    this.name = "FrameError";
    this.reason = REASONS[status];
    this.status = status;
  }
}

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

  info(bytes, { reduce = 0 } = {}) {
    return this.#open(bytes, reduce).info;
  }

  breakpoints(bytes) {
    const frame = this.#open(bytes, 0), total = frame.bytes.length;
    this.#prepare(frame, total, false);
    for (;;) {
      const { hb_window, hb_breakpoints, memory } = this.#wasm, state = this.#state, ends = frame.said;
      const status = this.#call(() => {
        if (this.#isPart(frame, total)) hb_window(state, frame.base, total);
        return hb_breakpoints(state, frame.data, frame.length, frame.scratch, frame.words, ends, INFO);
      });
      if (status === 0) return Array.from(new Uint32Array(memory.buffer, ends, frame.info.levels + 1), (n) => n || undefined);
      if (status !== NEED_DATA) throw new FrameError(status);
      this.#slide(frame, this.#asks(frame)[1], total, false);
    }
  }

  decode(bytes, options = {}) {
    // A target may also stand alone.
    const { reduce = 0, rgb = false, target } = options?.byteLength === undefined ? (options ?? {}) : { target: options };
    let pixels, all, rowBytes = 0;
    const info = this.decodeRows(bytes, (rows, y, { width, height, components, bits, signed }) => {
      if (!all) {
        // Not before the first rows are there: a damaged header can claim any size.
        const type = bits > 16 ? (signed ? Int32Array : Uint32Array) : bits > 8 ? (signed ? Int16Array : Uint16Array) : signed ? Int8Array : Uint8Array, count = width * height * components;
        pixels = target ? new type(target.buffer ?? target, target.byteOffset ?? 0, count) : new type(count);
        all = new Uint8Array(pixels.buffer, pixels.byteOffset, pixels.byteLength);
        rowBytes = all.length / height; // a whole number, unlike y / height
      }
      all.set(rows, y * rowBytes);
    }, { reduce, rgb });
    return { ...info, pixels };
  }

  decodeRows(bytes, use, { reduce = 0, rgb = false } = {}) {
    const frame = this.#open(bytes, reduce, rgb), { info, row, needed } = frame, total = frame.bytes.length, reduced = reduce > 0;
    const { hb_window, hb_frame, memory } = this.#wasm, state = this.#state;
    let limit = reduced && needed ? Math.min(needed, total) : total, y = 0, done = 0, rows = 0;
    this.#prepare(frame, limit, reduced);
    const next = () => {
      if (this.#isPart(frame, limit)) hb_window(state, frame.base, limit);
      return hb_frame(state, frame.data, frame.length, frame.scratch, frame.words, frame.stripe + done * row, (rows - done) * row);
    };
    for (; y < info.height; y += rows) {
      rows = Math.min(frame.rows, info.height - y);
      done = 0;
      for (let status; (status = this.#call(next)) !== 0; ) {
        if (status === INCOMPLETE && limit < total) {
          // The lengths in the header were wrong.
          limit = total;
          if (frame.base === 0 && limit <= frame.room) this.#fill(frame, limit);
          continue;
        }
        if (status < NEED_DATA) throw new FrameError(status);
        const asks = this.#asks(frame);
        done += asks[0];
        if (status === NEED_DATA) this.#slide(frame, asks[1], limit, reduced);
        else if (status === GATHER) this.#gather(frame, asks);
        else this.#widen(frame, done);
      }
      use(new Uint8Array(memory.buffer, frame.stripe, rows * row), y, info);
      if (this.#frame !== frame) throw new Error("the decoder was used for another frame meanwhile");
    }
    return info;
  }

  async release() {
    this.#wasm = this.#frame = null;
    const { exports } = await WebAssembly.instantiate(this.#module, {});
    this.#wasm ??= exports;
  }

  // In memory lie the state, what the module says about the frame, a window onto the coded frame, scratch memory, and a stripe of rows.
  #open(bytes, reduce, rgb = false) {
    if (!(reduce >= 0)) throw new RangeError(`reduce is ${reduce}, not 0 or more`);
    if (!(bytes instanceof Uint8Array)) bytes = ArrayBuffer.isView(bytes) ? new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength) : new Uint8Array(bytes);
    const wasm = (this.#wasm ??= new WebAssembly.Instance(this.#module, {}).exports);
    const said = this.#state + wasm.hb_decoder_size(), data = (said + 4 * INFO + 15) & ~15;
    const frame = { bytes, said, data, room: Infinity, base: 0, length: 0, part: 0, words: 0, wordsWide: 0, needed: 0, row: 0, rows: 0, scratch: 0, stripe: 0, isPart: false, info: null };
    this.#frame = null;
    this.#need(data);
    this.#fill(frame, START);
    let status;
    do status = this.#call(() => wasm.hb_frame_info(this.#state, frame.data, frame.length, Math.min(reduce, 32), said, INFO, rgb ? 1 : 0));
    while (status === INCOMPLETE && this.#fill(frame, 2 * frame.length));
    if (status) throw new FrameError(status);
    const [width, height, components, bits, signed, size, wordsWide, levels, halved, needed, words, part, halves] = new Uint32Array(wasm.memory.buffer, said, 13);
    frame.info = { width, height, components, bits, signed: signed === 1, levels, reduce: halved, subsampled: halves > 0 };
    frame.wordsWide = wordsWide;
    frame.words = words;
    frame.part = part;
    frame.needed = needed;
    frame.row = size / height;
    frame.rows = Math.min(height, Math.max(1, Math.floor(STRIPE / frame.row)));
    return (this.#frame = frame);
  }

  #fill(frame, to) {
    const { bytes, data, base, length } = frame, from = base + length;
    to = Math.min(to, bytes.length, base + frame.room);
    if (to <= from) return false;
    this.#need(data + to - base);
    new Uint8Array(this.#wasm.memory.buffer).set(bytes.subarray(from, to), data + length);
    frame.length = to - base;
    return true;
  }

  // At a reduced size the bytes needed can lie far apart, so the window gets no more of them than came with the header, unless all fit.
  #prepare(frame, limit, reduced) {
    frame.room = Math.min(frame.bytes.length, frame.part);
    frame.length = Math.min(frame.length, frame.room);
    this.#place(frame);
    if (!reduced || limit <= frame.room) this.#fill(frame, limit);
  }

  // The module takes what it gets for all of the frame, unless told otherwise once.
  #isPart(frame, limit) {
    return (frame.isPart ||= frame.length !== limit);
  }

  #place(frame) {
    frame.scratch = (frame.data + frame.room + 15) & ~15;
    frame.stripe = frame.scratch + frame.words * 4;
    this.#need(frame.stripe + frame.rows * frame.row);
  }

  #asks(frame) {
    return new Uint32Array(this.#wasm.memory.buffer, frame.scratch + (frame.words - ASKS) * 4, ASKS);
  }

  #slide(frame, off, limit, reduced) {
    let to = limit;
    if (off !== frame.base) {
      frame.base = off;
      frame.length = 0;
      if (reduced) to = Math.min(limit, off + START);
    }
    // Asked again for what it has, the module would ask forever.
    if (!this.#fill(frame, to)) throw new FrameError(1);
  }

  #gather(frame, asks) {
    const { bytes, data } = frame, memory = new Uint8Array(this.#wasm.memory.buffer), n = asks[1];
    let to = 0;
    for (let i = 0; i < n; ) {
      const start = asks[2 + 2 * i];
      let end = start;
      while (i < n && asks[2 + 2 * i] === end) end += asks[3 + 2 * i++];
      memory.set(bytes.subarray(start, end), data + to);
      to += end - start;
    }
    frame.base = GATHERED;
    frame.length = to;
  }

  #widen(frame, done) {
    const from = frame.stripe;
    frame.words = frame.wordsWide;
    this.#place(frame);
    new Uint8Array(this.#wasm.memory.buffer).copyWithin(frame.stripe, from, from + done * frame.row);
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
