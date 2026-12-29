// Reads DICOM files, writes them as Explicit VR Little Endian, and gives the header as DICOM JSON (PS3.18 F.2).
//
// A data set is a Map from tag to { vr, value }, with the value as little-endian bytes, or { vr: "SQ", items }, a list of data sets. `vr` can be one
// of several, like "US|SS", as long as it depends on how pixels are stored. Compressed pixels inside a sequence are only { compressed: true }. Sequences
// also have `raw`, their bytes, if those can go into the new file as they are, which also keeps those of some scanners that nobody can read. The parser
// counts in `c.odd` what is against the rules but readable, because sequences with that are written anew.
import { typeOf } from "./tags.mjs";

/** An image that has to stay as it is, with one of the reasons listed in index.d.mts. */
export class Rejection extends Error {
  constructor(reason, message) {
    super(message);
    this.name = "Rejection";
    this.reason = reason;
  }
}
export const reject = (reason, message) => { throw new Rejection(reason, message); };

const words = (text) => new Set(text.split(" "));
const SHORT = words("AE AS AT CS DA DS DT FD FL IS LO LT PN SH SL SS ST TM UI UL US"); // these have a length of 16 bits
const SIZES = { US: 2, SS: 2, AT: 2, OW: 2, UL: 4, SL: 4, FL: 4, OF: 4, OL: 4, FD: 8, OD: 8, SV: 8, UV: 8, OV: 8 };
const [ITEM, ITEM_END, SEQUENCE_END, OPEN] = [0xfffee000, 0xfffee00d, 0xfffee0dd, 0xffffffff];
export const PIXELS = 0x7fe00010;
const FLOATS = { 0x7fe00008: 32, 0x7fe00009: 64 }; // floating-point pixels, and how many bits each has
const DROPPED = [0xfffafffa, 0xfffcfffc]; // signatures, which no longer hold for a new file, and padding
const LONG = words("OB OD OF OL OV OW SQ SV UC UN UR UT UV");
const IMPLICIT = { explicit: false, little: true }, EXPLICIT = { explicit: true, little: true };
const UNKNOWN = { ...IMPLICIT, unsure: true }; // what is in a sequence of unknown type should be implicit, but is not always
export const DEFLATED = "1.2.840.10008.1.2.1.99";
const BIG_ENDIAN = "1.2.840.10008.1.2.2";
const MOST_INFLATED = 2 ** 30;
const MORE = Symbol("the parser needs more of the file");
const damaged = (what) => reject("damaged", `the file is damaged: ${what}`);

async function open(source) {
  source = await source;
  if (typeof Response !== "undefined" && source instanceof Response) {
    if (!source.ok) throw new Error(`the file could not be fetched: status ${source.status}`);
    source = await source.arrayBuffer();
  }
  if (typeof Blob !== "undefined" && source instanceof Blob)
    return { size: source.size, read: async (from, to) => new Uint8Array(await source.slice(from, to).arrayBuffer()) };
  if (!ArrayBuffer.isView(source) && !/ArrayBuffer/.test(Object.prototype.toString.call(source)))
    throw new TypeError("a DICOM file is a File, Blob, Response, ArrayBuffer or Uint8Array");
  return inMemory(ArrayBuffer.isView(source) ? new Uint8Array(source.buffer, source.byteOffset, source.byteLength) : new Uint8Array(source));
}
const inMemory = (bytes) => ({ size: bytes.length, read: async (from, to) => bytes.subarray(from, to) });

/** Parses what begins at `from`, with a larger piece of the file as long as the parser asks for more. */
async function parsed(file, from, parse) {
  for (let n = 1 << 18; ; n *= 4) {
    const b = await file.read(from, Math.min(file.size, from + n));
    try {
      return parse({ b, v: new DataView(b.buffer, b.byteOffset, b.length), whole: from + n >= file.size, odd: 0 });
    } catch (e) {
      if (e !== MORE) throw e;
    }
  }
}

function need(c, end) {
  if (end <= c.b.length) return;
  if (!c.whole) throw MORE;
  damaged("it ends too early");
}

function head(c, at, { explicit, little }) {
  need(c, at + 8);
  const { b, v } = c, tag = v.getUint16(at, little) * 0x10000 + v.getUint16(at + 2, little), letters = String.fromCharCode(b[at + 4], b[at + 5]);
  if (explicit && tag < 0xfffe0000) {
    if (SHORT.has(letters)) return { tag, vr: letters, length: v.getUint16(at + 6, little), at: at + 8 };
    if (/^[A-Z]{2}$/.test(letters)) {
      need(c, at + 12);
      return { tag, vr: letters, length: v.getUint32(at + 8, little), at: at + 12 };
    }
  }
  // Some files with explicit types have a few elements without.
  if (explicit && tag < 0xfffe0000) c.odd++;
  return { tag, vr: typeOf(tag) ?? "UN", length: v.getUint32(at + 4, little), at: at + 8 };
}

/** Elements up to `end`, or to the mark that ends an item. At depth 0 also up to the pixels. */
function dataSet(c, at, end, coding, depth) {
  if (depth > 40) damaged("sequences in too many levels");
  if (coding.unsure && at + 6 <= c.b.length && isType(c.b, at + 4)) coding = EXPLICIT;
  const set = new Map();
  while (at < end) {
    if (depth === 0 && c.whole && at + 8 > c.b.length) break;
    const e = head(c, at, coding), { tag } = e;
    if (tag >>> 16 === 0xfffe) {
      if (tag === ITEM_END && depth) {
        if (end !== Infinity) c.odd++;
        return { set, at: e.at };
      }
      // Some files have one mark too many after the pixels.
      if (depth || e.length) damaged("a mark where an element should be");
      at = e.at;
      continue;
    }
    if (depth === 0 && (tag === PIXELS || tag in FLOATS)) return { set, at, pixels: e };
    const known = e.vr === "UN" ? typeOf(tag) : undefined, before = c.odd, fits = () => e.vr === "SQ" && isNew(coding) && c.odd === before;
    if (e.length === OPEN) {
      if (tag === PIXELS) {
        set.set(tag, { vr: "OB", compressed: true });
        at = afterFragments(c, e.at);
      } else {
        const list = itemsOf(c, e.at, Infinity, e.vr === "UN" && coding.explicit ? UNKNOWN : coding, depth + 1);
        set.set(tag, { vr: "SQ", items: list.items, raw: fits() ? c.b.subarray(e.at, list.at - 8) : undefined });
        at = list.at;
      }
      continue;
    }
    at = e.at + e.length;
    if (at > end) damaged(`element ${name(tag)} is too long`);
    need(c, at);
    if (e.vr === "SQ" || known === "SQ") {
      const bytes = c.b.subarray(e.at, at);
      try {
        const { items } = itemsOf(c, e.at, at, known ? UNKNOWN : coding, depth + 1);
        set.set(tag, { vr: "SQ", items, raw: fits() ? bytes : undefined });
      } catch (error) {
        // Scanners of Philips have written private sequences with their bytes in the wrong order.
        if (!(error instanceof Rejection) || !(known || (tag >>> 16) & 1)) throw error;
        set.set(tag, e.vr === "SQ" && isNew(coding) ? { vr: "SQ", raw: bytes } : { vr: "UN", value: bytes });
      }
    } else set.set(tag, { vr: known ?? e.vr, value: coding.little ? c.b.subarray(e.at, at) : swapped(c.b.slice(e.at, at), SIZES[e.vr] ?? 1) });
  }
  return { set, at };
}

function itemsOf(c, at, end, coding, depth) {
  const items = [];
  while (at < end) {
    const e = head(c, at, { explicit: false, little: coding.little });
    at = e.at;
    if (e.tag === SEQUENCE_END) break;
    if (e.tag !== ITEM || (e.length !== OPEN && at + e.length > end)) damaged("a sequence is not made of items");
    const item = dataSet(c, at, e.length === OPEN ? Infinity : at + e.length, coding, depth);
    items.push(item.set);
    at = item.at;
  }
  return { items, at };
}

/** Where compressed pixels in a sequence end: small pictures, which are left out of the new file, because their compression would not be that of the file. */
function afterFragments(c, at) {
  for (let from = at; ; ) {
    const e = head(c, from, IMPLICIT);
    if (e.tag === SEQUENCE_END) return e.at;
    from = e.at + e.length;
    if (e.tag !== ITEM || e.length === OPEN) break;
  }
  // GE's PACS has written the JPEG file itself there, without a fragment around it.
  for (;; at++) {
    need(c, at + 8);
    if (c.b[at] === 0xfe && c.v.getUint32(at, true) === 0xe0ddfffe && !c.v.getUint32(at + 4, true)) return at + 8;
  }
}

const isNew = ({ explicit, little }) => explicit && little; // as the new file is encoded
const isType = (b, at) => {
  const letters = String.fromCharCode(b[at], b[at + 1]);
  return SHORT.has(letters) || LONG.has(letters);
};
export const name = (tag) => tag.toString(16).toUpperCase().padStart(8, "0");

export function swapped(bytes, size) {
  if (size > 1) for (let i = 0; i + size <= bytes.length; i += size) bytes.subarray(i, i + size).reverse();
  return bytes;
}

/** The header without the pixels, and where those are. Nothing of them is read yet, so that files can be larger than memory. */
export async function readDicom(source) {
  let file = await open(source), at = 0;
  const marked = file.size > 132 && String.fromCharCode(...(await file.read(128, 132))) === "DICM";
  try {
    const { meta, end } = await parsed(file, marked ? 132 : 0, (c) => {
      const set = new Map();
      let p = 0;
      while (p + 8 <= c.b.length || !c.whole) {
        const e = head(c, p, EXPLICIT);
        if (e.tag >>> 16 !== 2) break;
        p = e.at + e.length;
        need(c, p);
        set.set(e.tag, { vr: e.vr, value: c.b.subarray(e.at, p) });
      }
      return { meta: set, end: p };
    });
    at = (marked ? 132 : 0) + end;
    const syntax = meta.has(0x00020010) ? String.fromCharCode(...meta.get(0x00020010).value.subarray(0, 64)).replace(/[\0 ]+$/, "") : undefined;
    if (syntax === DEFLATED) [file, at] = [inMemory(await inflated(await file.read(at, file.size))), 0];
    let coding;
    const { set, pixels, begin } = await parsed(file, at, (c) => {
      need(c, 8);
      // What the first element looks like counts more than what the file says.
      const little = syntax ? syntax !== BIG_ENDIAN : c.v.getUint16(0, true) < 0x100;
      coding = { little, explicit: isType(c.b, 4) };
      const group = c.v.getUint16(0, little);
      if (!marked && !meta.size && (!group || group > 0x28)) reject("not-dicom", "this is not a DICOM file");
      const r = dataSet(c, 0, Infinity, coding, 0);
      return { ...r, begin: at };
    });
    if (!pixels) return { set, syntax };
    const start = begin + pixels.at, open = pixels.length === OPEN, float = FLOATS[pixels.tag];
    if (float && open) damaged("floating-point pixels without a length");
    if (!open && start + pixels.length > file.size) damaged("pixels are missing at its end");
    // Some files give the length of the fragments.
    const compressed = !float && /^1\.2\.840\.10008\.1\.2\.[45]/.test(syntax) && pixels.length >= 8;
    const inFragments = open || (compressed && String(await file.read(start, start + 4)) === "254,255,0,224");
    const inside = inFragments ? await fragmentList(file, start, open ? file.size : start + pixels.length) : { end: start + pixels.length };
    const after = await rest(file, inside.end, coding);
    for (const [tag, e] of after) set.set(tag, e);
    for (const tag of [...set.keys()]) if (tag >>> 16 === 2 || DROPPED.includes(tag)) set.delete(tag);
    return { set, syntax, pixels: { ...inside, tag: pixels.tag, float, start, length: pixels.length, vr: pixels.vr, read: file.read } };
  } catch (e) {
    if (!marked && e instanceof Rejection && e.reason === "damaged") reject("not-dicom", "this is not a DICOM file, or a damaged one");
    throw e;
  }
}

/** What follows the pixels: private data mostly, or nothing but zeros. */
async function rest(file, at, coding) {
  if (at >= file.size) return new Map();
  try {
    return await parsed(file, at, (c) => {
      const { set } = dataSet(c, 0, Infinity, coding, 0);
      if (set.has(0)) damaged("unknown data after the pixels");
      return set;
    });
  } catch (e) {
    if (e instanceof Rejection && (await file.read(at, file.size)).every((v) => v === 0)) return new Map();
    throw e;
  }
}

export async function inflated(bytes, most = MOST_INFLATED, reason = "too-large") {
  // The engines refuse anything behind the data: the zero that makes the length even, or the checksum of gzip.
  for (const more of [0, 1, 8]) {
    const stream = new Blob([bytes.subarray(0, bytes.length - more)]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
    const parts = [], reader = stream.getReader();
    let size = 0;
    try {
      for (let r; !(r = await reader.read()).done; parts.push(r.value))
        if ((size += r.value.length) > most) reject(reason, `there are more than ${most} bytes when it is inflated`);
      return joined(parts);
    } catch (e) {
      if (e instanceof Rejection) throw e;
    }
  }
  damaged("it cannot be inflated");
}

/** Where the fragments of compressed pixel data are, with the first 4 bytes of each. The first one is the table of offsets. */
async function fragmentList(file, at, last) {
  const fragments = [], first = at;
  let c, from = 0, table;
  while (at + 8 <= last) {
    if (!c || at + 12 > from + c.b.length) {
      const b = await file.read(at, Math.min(file.size, at + 65536));
      [c, from] = [{ b, v: new DataView(b.buffer, b.byteOffset, b.length), whole: true, odd: 0 }, at];
    }
    const e = head(c, at - from, IMPLICIT), start = at + 8;
    if (e.tag === SEQUENCE_END) return { fragments, table, end: start };
    at = start + e.length;
    if (e.tag !== ITEM || at > last) damaged("compressed data is not made of fragments");
    if (table) fragments.push({ at: start, length: e.length, begins: e.length < 4 || start - from + 4 > c.b.length ? 0 : c.v.getUint32(start - from) });
    else table = { bytes: await file.read(start, at), base: at };
  }
  if (!fragments.length || at !== last) damaged(`compressed data at ${first} has no end`);
  return { fragments, table, end: at };
}

export function joined(parts) {
  if (parts.length === 1) return parts[0];
  const all = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    all.set(p, at);
    at += p.length;
  }
  return all;
}

// ---- values

const ENCODINGS = {
  100: "iso-8859-1", 101: "iso-8859-2", 109: "iso-8859-3", 110: "iso-8859-4", 144: "iso-8859-5", 127: "iso-8859-6", 126: "iso-8859-7", 138: "iso-8859-8",
  148: "iso-8859-9", 203: "iso-8859-15", 13: "shift_jis", 166: "windows-874", 192: "utf-8",
};
// What an escape sequence switches to: for the lower half of the bytes a Japanese set of two bytes, or back; for the upper half an encoding.
const ESCAPES = {
  "(B": [0], "(J": [0], "$B": [0x0208], "$@": [0x0208], "$(D": [0x0212], ")I": [, "shift_jis"], "$)C": [, "euc-kr"], "$)A": [, "gbk"],
  "-A": [, "iso-8859-1"], "-B": [, "iso-8859-2"], "-C": [, "iso-8859-3"], "-D": [, "iso-8859-4"], "-L": [, "iso-8859-5"], "-G": [, "iso-8859-6"],
  "-F": [, "iso-8859-7"], "-H": [, "iso-8859-8"], "-M": [, "iso-8859-9"], "-b": [, "iso-8859-15"], "-T": [, "windows-874"],
};
const decoders = {};
const decoded = (encoding, bytes) => (decoders[encoding] ??= new TextDecoder(encoding, { ignoreBOM: true })).decode(bytes);

/** EUC-JP has both Japanese sets, with the highest bit set and a prefix for the second. */
function japanese(set, bytes) {
  const out = [];
  for (let i = 0; i + 1 < bytes.length; i += 2) out.push(...(set === 0x0212 ? [0x8f] : []), bytes[i] | 0x80, bytes[i + 1] | 0x80);
  return decoded("euc-jp", Uint8Array.from(out));
}

function textDecoder(charsets) {
  const first = charsets?.split("\\")[0] ?? "";
  const main = /^GB(K|18030)\b/.exec(first)?.[0].toLowerCase() ?? ENCODINGS[/IR (\d+)/.exec(first)?.[1]] ?? "iso-8859-1";
  return (bytes) => {
    if (!bytes.includes(0x1b)) return decoded(main, bytes);
    let text = "", low = 0, high = main;
    for (let at = 0; at < bytes.length; ) {
      if (bytes[at] === 0x1b) {
        const key = [4, 3, 2].map((n) => String.fromCharCode(...bytes.subarray(at + 1, at + n))).find((k) => k in ESCAPES);
        if (key) [low, high] = [ESCAPES[key][0] ?? low, ESCAPES[key][1] ?? high];
        at += 1 + (key?.length ?? 0);
        continue;
      }
      let end = bytes.indexOf(0x1b, at);
      if (end < 0) end = bytes.length;
      const part = bytes.slice(at, end);
      text += low ? japanese(low, part) : decoded(high, part);
      at = end;
    }
    return text;
  };
}

const TEXTS = words("LO LT PN SH ST UC UT"), SINGLE = words("LT ST UR UT"), NUMBERS = words("DS IS");
const READERS = {
  US: "getUint16", SS: "getInt16", UL: "getUint32", SL: "getInt32", FL: "getFloat32", FD: "getFloat64", SV: "getBigInt64", UV: "getBigUint64",
};

export const resolved = (vr, signed) => (vr === "US|SS" ? (signed ? "SS" : "US") : vr.includes("|") ? "OW" : vr);

const SPACED = words("AE AS CS DA DS DT IS LO LT PN SH ST TM UC UR UT");
/** With an even length, as DICOM wants it. */
const even = (bytes, vr) => (bytes.length % 2 ? joined([bytes, Uint8Array.of(SPACED.has(vr) ? 32 : 0)]) : bytes);

function base64(bytes) {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

function person(text) {
  const parts = {};
  text.split("=").slice(0, 3).forEach((part, i) => {
    if (part) parts[["Alphabetic", "Ideographic", "Phonetic"][i]] = part.trimEnd();
  });
  return Object.keys(parts).length ? parts : null;
}

function elementJson(e, signed, decode) {
  const vr = resolved(e.vr, signed), b = e.value && even(e.value, vr);
  if (e.items) return e.items.length ? { vr, Value: e.items.map((set) => toJson(set, signed, decode)) } : { vr };
  if (e.raw) return { vr: "UN", InlineBinary: base64(even(e.raw, vr)) };
  if (!b?.length) return { vr };
  if (READERS[vr] || vr === "AT") {
    const v = new DataView(b.buffer, b.byteOffset, b.length), size = vr === "AT" ? 4 : SIZES[vr];
    return { vr, Value: Array.from({ length: Math.floor(b.length / size) }, (_, i) => {
      if (vr === "AT") return name(v.getUint16(i * 4, true) * 0x10000 + v.getUint16(i * 4 + 2, true));
      const n = v[READERS[vr]](i * size, true);
      return typeof n !== "bigint" ? n : Number.isSafeInteger(Number(n)) ? Number(n) : String(n);
    }) };
  }
  if (vr === "UN" || vr[0] === "O" || !(SHORT.has(vr) || TEXTS.has(vr) || SINGLE.has(vr))) return { vr, InlineBinary: base64(b) };
  const text = (TEXTS.has(vr) ? decode(b) : decoded("iso-8859-1", b)).replace(/[\0 ]+$/, "");
  if (!text) return { vr };
  if (SINGLE.has(vr)) return { vr, Value: [text] };
  return { vr, Value: text.split("\\").map((s) => {
    s = s.replace(/[\0 ]+$/, "");
    if (!s) return null;
    return vr === "PN" ? person(s) : NUMBERS.has(vr) && Number.isFinite(Number(s)) ? Number(s) : s;
  }) };
}

/** DICOM JSON of a data set. That of a file has no pixels, since the reader leaves them out. */
export function toJson(set, signed = false, decode = textDecoder()) {
  if (set.has(0x00080005)) decode = textDecoder(decoded("iso-8859-1", set.get(0x00080005).value));
  if (set.get(0x00280103)?.value?.length) signed = set.get(0x00280103).value[0] === 1;
  const json = {};
  // In ascending order, as DICOM wants it, except that JavaScript puts names like 60000010 first.
  for (const tag of [...set.keys()].sort((a, b) => a - b))
    if (tag & 0xffff && !set.get(tag).compressed) json[name(tag)] = elementJson(set.get(tag), signed, decode);
  return json;
}

/** The first value of an element, as in DICOM JSON. */
export function valueOf(set, tag) {
  const e = set.get(tag);
  return e?.value ? elementJson(e, false, textDecoder()).Value?.[0] ?? undefined : undefined;
}

export function element(vr, value) {
  if (vr === "US") return { vr, value: Uint8Array.of(value & 255, value >> 8) };
  return { vr, value: new TextEncoder().encode(value) };
}

// ---- writing

function headBytes(tag, vr, length) {
  const long = !SHORT.has(vr), b = new Uint8Array(vr && long ? 12 : 8), v = new DataView(b.buffer);
  v.setUint16(0, tag >>> 16, true);
  v.setUint16(2, tag & 0xffff, true);
  if (vr) b.set([vr.charCodeAt(0), vr.charCodeAt(1)], 4);
  if (vr && !long) v.setUint16(6, length, true);
  else v.setUint32(vr ? 8 : 4, length, true);
  return b;
}
const lengthOf = (parts) => parts.reduce((n, p) => n + p.length, 0);

function written(set, signed) {
  if (set.get(0x00280103)?.value?.length) signed = set.get(0x00280103).value[0] === 1;
  const out = [];
  for (const [tag, e] of [...set].sort(([a], [b]) => a - b)) {
    if (!(tag & 0xffff)) continue; // lengths of groups are not used any more
    let vr = resolved(e.vr, signed);
    const parts = !e.items || (e.raw && e.raw.length % 2 === 0) ? [even(e.raw ?? e.value, vr)] : e.items.flatMap((item) => {
      const inside = written(item, signed);
      return [headBytes(ITEM, "", lengthOf(inside)), ...inside];
    });
    const length = lengthOf(parts);
    if (SHORT.has(vr) && length > 0xfffe) vr = "UN";
    out.push(headBytes(tag, vr, length), ...parts);
  }
  return out;
}

const MAKER = "2.25.251775607280186623002758246562094690193"; // made from a random UUID for this library

/** A complete file (PS3.10), of which `parts` are all but the beginning that names the transfer syntax. */
function complete(set, syntax, parts) {
  const meta = new Map([
    [0x00020001, { vr: "OB", value: Uint8Array.of(0, 1) }],
    [0x00020002, element("UI", valueOf(set, 0x00080016) ?? "")],
    [0x00020003, element("UI", valueOf(set, 0x00080018) ?? "")],
    [0x00020010, element("UI", syntax)],
    [0x00020012, element("UI", MAKER)],
    [0x00020013, element("SH", "HTJ2K-BLOOD")],
  ]);
  const metaParts = written(meta), length = new Uint8Array(4);
  new DataView(length.buffer).setUint32(0, lengthOf(metaParts), true);
  return new Blob([new Uint8Array(128), "DICM", headBytes(0x00020000, "UL", 4), length, ...metaParts, ...parts], { type: "application/dicom" });
}
const until = (set, tag) => new Map([...set].filter(([t]) => t < tag));
const behind = (set, tag) => written(new Map([...set].filter(([t]) => t > tag)), valueOf(set, 0x00280103) === 1);

/** A complete file with a fragment for each frame. */
export function dicomFile(set, syntax, frames) {
  const before = until(set, PIXELS), offsets = [];
  let end = 0;
  for (const f of frames) {
    offsets.push(end);
    end += 8 + f.length + (f.length % 2);
  }
  const long = offsets.at(-1) > 0xffffffff;
  if (long) {
    before.set(0x7fe00001, { vr: "OV", value: new Uint8Array(BigUint64Array.from(offsets, BigInt).buffer) });
    before.set(0x7fe00002, { vr: "OV", value: new Uint8Array(BigUint64Array.from(frames, (f) => BigInt(f.length)).buffer) });
  }
  const table = long ? new Uint8Array(0) : new Uint8Array(Uint32Array.from(offsets).buffer);
  const fragments = frames.flatMap((f) => [headBytes(ITEM, "", f.length + (f.length % 2)), f, new Uint8Array(f.length % 2)]);
  return complete(set, syntax, [
    ...written(before), headBytes(PIXELS, "OB", OPEN), headBytes(ITEM, "", table.length), table, ...fragments, headBytes(SEQUENCE_END, "", 0),
    ...behind(set, PIXELS),
  ]);
}

/** A data set with uncompressed pixels, piece by piece. `pixels` gives those, `length` bytes in all. */
export async function* plainDataSet(set, { tag, float, length, allocated }, pixels) {
  const vr = float ? (float === 64 ? "OD" : "OF") : allocated > 8 ? "OW" : "OB", odd = length % 2;
  const first = joined([...written(until(set, tag)), headBytes(tag, vr, length + odd)]), last = joined([new Uint8Array(odd), ...behind(set, tag)]);
  if (first.length + length + last.length > MOST_INFLATED) reject("too-large", "a complete file would be larger than 1 GB when inflated, so this only comes as frames, with `save`");
  yield first;
  yield* pixels;
  yield last;
}

/** A complete file from a deflated data set (PS3.5 A.5). */
export const deflatedFile = (set, deflated) => complete(set, DEFLATED, [deflated, new Uint8Array(deflated.length % 2)]);
