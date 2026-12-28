// Host for build/dist/jxl.wasm in browsers, workers and Node. jxl/README.md describes its interface.

const INFO = 10; // 32-bit words for what the module says about a frame
const REASONS = [, "damaged", "unsupported", "out of memory", "incomplete"];
const [DAMAGED, NO_MEMORY, INCOMPLETE] = [1, 3, 4];
const SIGNATURE = [0, 0, 0, 12, 0x4a, 0x58, 0x4c, 0x20, 0x0d, 0x0a, 0x87, 0x0a];
const [WHOLE, PART] = [0x6a786c63, 0x6a786c70]; // jxlc and jxlp, the boxes with the image

export class FrameError extends Error {
  constructor(status) {
    super(`JPEG XL frame: ${REASONS[status]}`);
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

  constructor(module, wasm) {
    this.#module = module;
    this.#wasm = wasm;
    this.#state = wasm.memory.buffer.byteLength;
  }

  info(bytes, { reduce = 0 } = {}) {
    return this.#open(asBytes(bytes), reduce).info;
  }

  // For each `reduce` how many bytes of the file it takes, as far as the bytes given can tell.
  breakpoints(bytes) {
    const { needs, parts } = this.#open(asBytes(bytes), 0);
    return needs.map((n) => {
      for (const { start, end } of parts) {
        if (n <= end - start) return start + n;
        n -= end - start;
      }
      return undefined;
    });
  }

  decode(bytes, { reduce = 0, target } = {}) {
    const { info, needs, data, length, words, size } = this.#open(asBytes(bytes), reduce), { jb_frame, memory } = this.#wasm;
    // Before setting memory aside for pixels, of which a damaged header can claim many.
    if (needs[info.reduce] > length) throw new FrameError(INCOMPLETE);
    const scratch = (data + length + 15) & ~15, out = scratch + 2 * words;
    this.#need(out + size);
    this.#check(() => jb_frame(this.#state, data, length, scratch, words, out, size));
    const pixels = target ? new Uint8Array(target.buffer ?? target, target.byteOffset ?? 0, size) : new Uint8Array(size);
    pixels.set(new Uint8Array(memory.buffer, out, size));
    return { ...info, pixels };
  }

  // Memory of WebAssembly never shrinks, so the way to give it back is a new instance.
  async release() {
    this.#wasm = null;
    const { exports } = await WebAssembly.instantiate(this.#module, {});
    this.#wasm ??= exports;
  }

  // In memory lie the state, what the module says about the frame, the coded frame, scratch memory, and the pixels.
  #open(bytes, reduce) {
    if (!(reduce >= 0)) throw new RangeError(`reduce is ${reduce}, not 0 or more`);
    const parts = partsOf(bytes), wasm = (this.#wasm ??= new WebAssembly.Instance(this.#module, {}).exports);
    const said = this.#state + wasm.jb_decoder_size(), data = said + 4 * INFO;
    const length = parts.reduce((n, { start, end }) => n + Math.max(0, Math.min(end, bytes.length) - start), 0);
    this.#need(data + length);
    const memory = new Uint8Array(wasm.memory.buffer);
    let to = data;
    for (const { start, end } of parts) {
      const part = bytes.subarray(start, end);
      memory.set(part, to);
      to += part.length;
    }
    this.#check(() => wasm.jb_frame_info(this.#state, data, length, Math.min(reduce, 3), said, INFO));
    const [width, height, components, orientation, size, words, ...needs] = new Uint32Array(wasm.memory.buffer, said, INFO);
    return { info: { width, height, components, orientation, reduce: Math.min(reduce, 3) }, parts, needs, data, length, words, size };
  }

  #need(size) {
    const more = size - this.#wasm.memory.buffer.byteLength;
    if (more <= 0) return;
    try {
      this.#wasm.memory.grow(Math.ceil(more / 65536));
    } catch {
      throw new FrameError(NO_MEMORY);
    }
  }

  #check(call) {
    let status;
    try {
      status = call();
    } catch (e) {
      // A trap. No frame should cause one, but the instance is not to be trusted after it.
      this.#wasm = null;
      throw e;
    }
    if (status) throw new FrameError(status);
  }
}

function asBytes(bytes) {
  if (bytes instanceof Uint8Array) return bytes;
  return ArrayBuffer.isView(bytes) ? new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength) : new Uint8Array(bytes);
}

// Where in the file the image is. A transcoded JPEG has it in two parts, with what it takes to rebuild the JPEG between them. `end` can lie behind the bytes
// that are there.
function partsOf(bytes) {
  if (bytes[0] === 0xff && (bytes.length === 1 || bytes[1] === 0x0a)) return [{ start: 0, end: Infinity }];
  if (SIGNATURE.some((v, i) => i < bytes.length && bytes[i] !== v)) throw new FrameError(DAMAGED);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), parts = [];
  for (let at = 0; at + 16 <= bytes.length; ) {
    const type = view.getUint32(at + 4);
    let [size, head] = [view.getUint32(at), 8];
    if (size === 1) [size, head] = [Number(view.getBigUint64(at + 8)), 16];
    // The last box may leave its size open.
    const end = size === 0 ? Infinity : at + size, start = at + head + (type === PART ? 4 : 0);
    if (end < start) throw new FrameError(DAMAGED);
    if (type === WHOLE || type === PART) parts.push({ start, end });
    at = end;
  }
  if (!parts.length) throw new FrameError(INCOMPLETE);
  return parts;
}
