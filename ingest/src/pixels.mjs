// Pixels as they lie in uncompressed and run-length coded DICOM files, and what numbers they stand for.
import { reject } from "./dicom.mjs";

export const arrayFor = (bits, signed) =>
  bits > 16 ? (signed ? Int32Array : Uint32Array) : bits > 8 ? (signed ? Int16Array : Uint16Array) : signed ? Int8Array : Uint8Array;
export const bytesOf = (a) => new Uint8Array(a.buffer, a.byteOffset, a.byteLength);

const view = (bytes, bits, signed) => {
  const type = arrayFor(bits, signed), size = type.BYTES_PER_ELEMENT;
  if (bytes.byteOffset % size) bytes = bytes.slice();
  return new type(bytes.buffer, bytes.byteOffset, Math.floor(bytes.length / size));
};

/** One uncompressed frame, with the samples of a pixel next to each other. */
export function plainFrame(bytes, { count, components, allocated, signed, planar, halved }) {
  const size = (count * components * allocated) / 8;
  if (!halved && bytes.length < size) reject("damaged", `a frame has ${bytes.length} bytes, not ${size}`);
  const a = view(bytes, allocated, signed);
  if (halved) {
    // Two pixels are stored as Y Y Cb Cr.
    const out = new a.constructor(count * 3);
    for (let i = 0; i < count; i++) {
      const pair = (i >> 1) * 4;
      out[3 * i] = a[pair + (i & 1)];
      out[3 * i + 1] = a[pair + 2];
      out[3 * i + 2] = a[pair + 3];
    }
    return out;
  }
  if (!planar || components === 1) return a.subarray(0, count * components);
  const out = new a.constructor(count * components);
  for (let c = 0; c < components; c++) for (let i = 0, from = c * count; i < count; i++) out[i * components + c] = a[from + i];
  return out;
}

/** DICOM's run-length coding: a segment for each byte of a sample, the high one first, for each component. */
export function rleFrame(b, { count, components, allocated, signed }) {
  const size = allocated / 8, segments = components * size, head = new DataView(b.buffer, b.byteOffset, b.length);
  const damaged = (what) => reject("damaged", `the image data is damaged: ${what}`);
  if (b.length < 64 || head.getUint32(0, true) !== segments) damaged("the number of its segments is wrong");
  const out = new Uint8Array(count * segments);
  for (let s = 0; s < segments; s++) {
    let at = head.getUint32(4 + 4 * s, true), to = s - 2 * (s % size) + size - 1;
    for (const end = to + out.length; to < end; ) {
      if (at + 1 >= b.length) damaged("a segment is too short");
      const c = b[at++];
      if (c < 128) {
        if (at + c >= b.length) damaged("a segment is too short");
        for (let k = 0; k <= c && to < end; k++, to += segments) out[to] = b[at + k];
        at += c + 1;
      } else if (c > 128) {
        for (let k = 257 - c; k > 0 && to < end; k--, to += segments) out[to] = b[at];
        at++;
      }
    }
  }
  return view(out, allocated, signed);
}

/** `count` bits from the one at `skew` on, beginning with the lowest bit of a byte. */
export function bitsFrom(bytes, skew, count) {
  const size = Math.ceil(count / 8), used = count % 8;
  if (!skew && !used) return bytes.subarray(0, size);
  const out = new Uint8Array(size);
  for (let i = 0; i < size; i++) out[i] = (bytes[i] >> skew) | (bytes[i + 1] << (8 - skew));
  if (used) out[size - 1] &= (1 << used) - 1;
  return out;
}

/** Samples of 0 and 1 as bits. */
export function toBits(a) {
  const out = new Uint8Array(Math.ceil(a.length / 8));
  for (let i = 0; i < a.length; i++) out[i >> 3] |= (a[i] & 1) << (i & 7);
  return out;
}

/** Frames of `count` bits as they lie in uncompressed files, where the next one can begin in the middle of a byte. */
export async function* withoutGaps(frames, count) {
  let last = 0, used = 0;
  for await (const f of frames) {
    if (!used && !(count % 8)) {
      yield f;
      continue;
    }
    const out = new Uint8Array(Math.floor((used + count) / 8));
    for (let i = 0; i < out.length; i++) {
      out[i] = last | (f[i] << used);
      last = f[i] >> (8 - used);
    }
    if (out.length < f.length) last |= f[out.length] << used;
    used = (used + count) % 8;
    yield out;
  }
  if (used) yield Uint8Array.of(last);
}

export function rangeOf(a, [lo, hi] = [Infinity, -Infinity]) {
  for (let i = 0; i < a.length; i++) {
    const v = a[i];
    if (v < lo) lo = v;
    if (v > hi) hi = v;
  }
  return [lo, hi];
}

const bitsOf = (n) => (n >= 1 ? Math.floor(Math.log2(n)) + 1 : 0);
export const bitsFor = ([lo, hi], signed) => Math.max(1, signed ? 1 + Math.max(bitsOf(hi), bitsOf(-lo - 1)) : bitsOf(hi));

/** The same numbers in the type for `bits`. `extend` copies the highest of the `bits` into those above, for negative numbers that were stored without. */
export function numbers(a, bits, signed, extend) {
  const type = arrayFor(bits, signed);
  if (extend) {
    const out = new type(a.length), up = 32 - bits;
    for (let i = 0; i < a.length; i++) out[i] = (a[i] << up) >> up;
    return out;
  }
  return a.constructor === type ? a : type.from(a);
}

/** Whether no two samples differ by more than `most`. */
export function near(a, b, most) {
  if (a.length !== b.length || a.constructor !== b.constructor) return false;
  if (most) {
    for (let i = 0; i < a.length; i++) if (Math.abs(a[i] - b[i]) > most) return false;
    return true;
  }
  return same(bytesOf(a), bytesOf(b));
}

export function same(a, b) {
  if (a.length !== b.length) return false;
  let i = 0;
  if (!(a.byteOffset % 4) && !(b.byteOffset % 4)) {
    const n = a.length >> 2, x = new Uint32Array(a.buffer, a.byteOffset, n), y = new Uint32Array(b.buffer, b.byteOffset, n);
    for (let k = 0; k < n; k++) if (x[k] !== y[k]) return false;
    i = n * 4;
  }
  for (; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

/** Whether a deflated stream has these pieces in it, one after another. They are dropped from the list as they come. */
export async function comesBack(stream, pieces) {
  const reader = stream.pipeThrough(new DecompressionStream("deflate-raw")).getReader();
  for (let got; !(got = await reader.read()).done; )
    for (let b = got.value; b.length; ) {
      const n = Math.min(pieces[0]?.length ?? 0, b.length);
      if (!n || !same(pieces[0].subarray(0, n), b.subarray(0, n))) return false;
      b = b.subarray(n);
      if (!(pieces[0] = pieces[0].subarray(n)).length) pieces.shift();
    }
  return !pieces.length;
}
