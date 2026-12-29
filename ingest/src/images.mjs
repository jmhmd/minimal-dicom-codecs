// The headers of the image formats that arrive in DICOM files, and small repairs without which an encoder or a decoder refuses them.
import { joined, reject } from "./dicom.mjs";
import { same } from "./pixels.mjs";

const damaged = (what) => reject("damaged", `the image data is damaged: ${what}`);
const startsWith = (b, ...values) => values.every((v, i) => b[i] === v);
const u16 = (b, at) => (b[at] << 8) | b[at + 1];
const u32 = (b, at) => u16(b, at) * 0x10000 + u16(b, at + 2);

/** Whether an image begins with these 4 bytes. It tells which fragments begin a new frame. */
export const isStart = (n) => n >>> 8 === 0xffd8ff || n === 0xff4fff51 || n === 0x0000000c || n >>> 16 === 0xff0a;

export function formatOf(b) {
  if (startsWith(b, 0xff, 0xd8)) return "jpeg";
  if (startsWith(b, 0xff, 0x4f, 0xff, 0x51) || startsWith(b, 0, 0, 0, 12, 0x6a, 0x50, 0x20, 0x20)) return "jpeg-2000";
  if (startsWith(b, 0xff, 0x0a) || startsWith(b, 0, 0, 0, 12, 0x4a, 0x58, 0x4c, 0x20)) return "jpeg-xl";
}

/** A JPEG or JPEG XL file without the zero that DICOM puts after those of an odd length. */
export function unpadded(b) {
  const end = b.length - 1;
  return b[end] === 0 && (b[0] === 0 ? [...boxes(b)].at(-1)?.end === end : u16(b, end - 2) === 0xffd9) ? b.subarray(0, end) : b;
}

// ---- JPEG and JPEG-LS

/** What the segments up to the image data say. `tables` tells where the tables for quantisation are. */
export function readJpeg(b) {
  const head = { tables: [], codes: {}, jfif: false, adobe: undefined, near: 0, restarts: false };
  for (let at = 2; ; ) {
    while (b[at] === 0xff && b[at + 1] === 0xff) at++;
    const mark = b[at + 1], end = at + 2 + u16(b, at + 2), s = b.subarray(at + 4, end);
    if (b[at] !== 0xff || !(end <= b.length) || end < at + 4 || mark < 0xc0) damaged("its header does not end");
    if (mark === 0xdb) head.tables.push(...tablesIn(s, at, end));
    else if (mark === 0xc4) for (let p = 0; p + 17 <= s.length; ) p = readCodes(s, p, head.codes);
    else if (mark === 0xdd) head.restarts = u16(s, 0) > 0;
    else if (mark === 0xe0 && String.fromCharCode(...s.subarray(0, 4)) === "JFIF") head.jfif = true;
    else if (mark === 0xee && s.length >= 12 && String.fromCharCode(...s.subarray(0, 5)) === "Adobe") head.adobe = s[11];
    else if (mark === 0xf7 || (mark >= 0xc0 && mark <= 0xcf && mark !== 0xc4 && mark !== 0xc8 && mark !== 0xcc)) {
      if (head.frame) damaged("it has two images");
      head.frame = mark;
      [head.bits, head.height, head.width, head.components] = [s[0], u16(s, 1), u16(s, 3), s[5]];
      head.colours = Array.from({ length: s[5] }, (_, i) => ({ id: s[6 + 3 * i], across: s[7 + 3 * i] >> 4, down: s[7 + 3 * i] & 15, table: s[8 + 3 * i] }));
      if (s.length < 6 + 3 * s[5] || !s[5]) damaged("its header is too short");
    } else if (mark === 0xda) {
      if (!head.frame) damaged("it has no size");
      head.near = head.frame === 0xf7 ? s[1 + 2 * s[0]] : 0;
      return Object.assign(head, { scan: at + 4, data: end });
    }
    at = end;
  }
}

function tablesIn(s, at, end) {
  const tables = [];
  for (let p = 0; p < s.length; ) {
    const n = s[p] >> 4 ? 129 : 65;
    if (p + n > s.length) damaged("a table is too short");
    tables.push({ id: s[p] & 15, first: s[p] >> 4 ? u16(s, p + 1) : s[p + 1], bytes: s.subarray(p, p + n), segment: at, end });
    p += n;
  }
  return tables;
}

function readCodes(s, p, codes) {
  const values = p + 17, lengths = s.subarray(p + 1, values), table = (codes[s[p]] = []);
  let next = 0, n = 0;
  lengths.forEach((count, i) => {
    for (; count > 0; count--) table.push({ length: i + 1, code: next++, value: s[values + n++] });
    next *= 2;
  });
  return values + n;
}

/** Whether libjxl takes the three colours for red, green and blue. Everything else is brightness and two colour differences to it. */
export const isRgb = ({ jfif, adobe, colours }) => !jfif && (adobe === undefined ? String.fromCharCode(...colours.map((c) => c.id)) === "RGB" : adobe === 0);

/** libjxl refuses files with a table for quantisation that no colour uses. About 12% of slides have one. */
export function withoutUnusedTables(b, { tables, colours }) {
  const used = new Set(colours.map((c) => c.table)), parts = [];
  let from = 0;
  for (const segment of new Set(tables.map((t) => t.segment))) {
    const all = tables.filter((t) => t.segment === segment), kept = all.filter((t) => used.has(t.id));
    if (kept.length === all.length) continue;
    parts.push(b.subarray(from, segment));
    from = all[0].end;
    if (kept.length) {
      const length = 2 + kept.reduce((n, t) => n + t.bytes.length, 0);
      parts.push(Uint8Array.of(0xff, 0xdb, length >> 8, length & 255), ...kept.map((t) => t.bytes));
    }
  }
  return parts.length ? joined([...parts, b.subarray(from)]) : undefined;
}

const ADOBE_RGB = Uint8Array.of(0xff, 0xee, 0, 14, 0x41, 0x64, 0x6f, 0x62, 0x65, 0, 100, 0, 0, 0, 0, 0);
export const markedAsRgb = (b) => joined([b.subarray(0, 2), ADOBE_RGB, b.subarray(2)]);

/**
 * Undoes two mistakes in JPEG without loss. Some files have a number other than 0 for the last coefficient, which there is none of. And an old encoder
 * puts 16 bits after the code for a jump by 32768, where there should be none, so that decoders take them for pixels. 2 of 54 public frames have such bits:
 * libjpeg-turbo spoiled one of them without saying so.
 */
export function withoutMistakes(b, { bits, width, height, components, codes, restarts, scan, data }) {
  if (b[scan + 2 * components + 2]) (b = b.slice())[scan + 2 * components + 2] = 0;
  const table = codes[b[scan + 2] >> 4];
  if (bits < 16 || components > 1 || restarts || !table?.some((t) => t.value === 16)) return b;
  let d = new Uint8Array(b.length - data), n = 0, p = 0;
  for (let i = data; i < b.length && !(b[i] === 0xff && b[i + 1]); i++) {
    d[n++] = b[i];
    if (b[i] === 0xff) i++;
  }
  const next = () => (((d[p >> 3] << 24) | (d[(p >> 3) + 1] << 16) | (d[(p >> 3) + 2] << 8)) >>> (16 - (p & 7))) & 0xffff;
  const found = [], entries = new Uint16Array(65536);
  for (const { length, code, value } of table) entries.fill((length << 8) | value, code << (16 - length), (code + 1) << (16 - length));
  for (let left = width * height; left > 0; left--) {
    const entry = entries[next()];
    if (!entry || p > 8 * n) return b;
    p += entry >> 8;
    if ((entry & 255) < 16) p += entry & 255;
    else if (next() === 0x7fff) {
      found.push(p);
      p += 16;
    }
  }
  if (!found.length || found.length > 10000) return b;
  for (const at of found.reverse()) {
    const k = at >> 3, kept = 0xff >> (at & 7);
    d[k] = (d[k] & ~kept) | (d[k + 2] & kept);
    d.copyWithin(k + 1, k + 3, n);
    n -= 2;
  }
  d = d.subarray(0, n);
  const out = new Uint8Array(2 * n);
  let to = 0;
  for (const v of d) {
    out[to++] = v;
    if (v === 0xff) to++;
  }
  return joined([b.subarray(0, data), out.subarray(0, to), Uint8Array.of(0xff, 0xd9)]);
}

// ---- JPEG 2000 and HTJ2K

/**
 * The codestream, taken out of a JP2 file if it is in one, with two things put right. After the last tile some have padding, or no mark for the end. And some
 * count the parts of each tile wrongly, which makes OpenJPEG leave out the last one without a word. Files where a part is missing are refused.
 */
export function codestream(b) {
  if (b[0] !== 0xff) {
    const box = [...boxes(b)].find((x) => x.type === "jp2c") ?? damaged("the file has no image");
    b = b.subarray(box.start, box.end);
  }
  const { tiles, start } = readJ2k(b), parts = new Map();
  let at = start, last = b.length;
  while (b[last - 1] === 0) last--;
  while (u16(b, at) === 0xff90) {
    const tile = u16(b, at + 4), length = u32(b, at + 6);
    if (!parts.has(tile)) parts.set(tile, []);
    parts.get(tile).push(at);
    // The last part may leave its length open.
    at = length ? at + length : last - 2;
    if (at > b.length || (!length && u16(b, at) !== 0xffd9)) damaged("it is cut off");
  }
  b = u16(b, at) === 0xffd9 ? b.subarray(0, at + 2) : joined([b.subarray(0, at), Uint8Array.of(0xff, 0xd9)]);
  if (parts.size !== tiles) damaged(`${tiles - parts.size} of its ${tiles} tiles are missing`);
  for (const all of parts.values()) {
    const said = Math.max(...all.map((p) => b[p + 11]));
    if (said > all.length) damaged("parts of a tile are missing");
    if (said && said < all.length) {
      b = b.slice();
      for (const p of all) b[p + 11] = all.length < 256 ? all.length : 0;
    }
  }
  return b;
}

export function readJ2k(b) {
  const head = { ht: false, tlm: false };
  if (!startsWith(b, 0xff, 0x4f, 0xff, 0x51)) damaged("its header is wrong");
  for (let at = 2; ; ) {
    const mark = u16(b, at), end = at + 2 + u16(b, at + 2), s = b.subarray(at + 4, end);
    if (mark === 0xff90) {
      head.start = at;
      break;
    }
    if (!(end <= b.length) || end < at + 4 || mark < 0xff00) damaged("its header does not end");
    if (mark === 0xff51) {
      const [right, bottom, left, top, tileWidth, tileHeight, tileLeft, tileTop] = Array.from({ length: 8 }, (_, i) => u32(s, 2 + 4 * i));
      head.components = u16(s, 34);
      if (s.length < 36 + 3 * head.components || !head.components) damaged("its header is too short");
      const tiles = Math.ceil((right - tileLeft) / tileWidth) * Math.ceil((bottom - tileTop) / tileHeight);
      Object.assign(head, { width: right - left, height: bottom - top, tiles });
      const depths = Array.from({ length: head.components }, (_, i) => s[36 + 3 * i]);
      head.bits = Math.max(...depths.map((d) => (d & 127) + 1));
      head.signed = depths[0] > 127;
      head.halved = depths.some((_, i) => s[37 + 3 * i] !== 1 || s[38 + 3 * i] !== 1);
    } else if (mark === 0xff52) {
      Object.assign(head, { settings: [...s], order: s[1], layers: u16(s, 2), transform: s[4] === 1, levels: s[5] });
      Object.assign(head, { ht: (s[8] & 0x40) !== 0, reversible: s[9] === 1 });
    } else if (mark === 0xff55) head.tlm = true;
    at = end;
  }
  if (head.width === undefined || head.levels === undefined) damaged("its header is incomplete");
  return head;
}

/** The segments of a header, from `at` up to the mark `last`, and where that is. Nothing if the header does not end. */
function segments(b, at, last) {
  const all = [];
  while (u16(b, at) !== last) {
    const end = at + 2 + u16(b, at + 2);
    if (!(end <= b.length)) return undefined;
    all.push({ mark: b[at + 1], whole: b.subarray(at, end), inside: b.subarray(at + 4, end) });
    at = end;
  }
  return { all, end: at };
}

/**
 * Gives each size of an HTJ2K image a part of its own and the header their lengths, as OpenJPH does with pixels, so that the header alone tells where each size
 * ends. OpenHTJ2K, which recodes without going through pixels, makes a single part. `endsOf` tells where the sizes end in it, the full one first.
 */
export function inParts(b, endsOf) {
  const main = segments(b, 2, 0xff90), tile = main?.end, own = main && segments(b, tile + 12, 0xff93);
  if (!own) return b; // The check of the result will tell what is wrong.
  const length = u32(b, tile + 6), end = length ? tile + length : b.length - 2;
  if (u16(b, end) === 0xff90) return b; // It is in parts already.
  // Old software repeats the settings for each colour in the header of the first tile. The decoder refuses that, even where they are the same as before.
  const [cod, qcd] = [0x52, 0x5c].map((mark) => main.all.find((s) => s.mark === mark)?.inside ?? []);
  const repeated = ({ mark, inside: s }) =>
    (mark === 0x53 && s[1] === (cod[0] & 1) && same(s.subarray(2), cod.subarray(5))) || (mark === 0x5d && same(s.subarray(1), qcd));
  // Lengths of parts (TLM) and of packets (PLT) would not be right any more.
  const head = joined([b.subarray(0, 2), ...main.all.filter((s) => s.mark !== 0x55).map((s) => s.whole)]);
  const settings = joined(own.all.filter((s) => s.mark !== 0x58 && !repeated(s)).map((s) => s.whole));
  const part = (i, count, before, data) => {
    const all = joined([Uint8Array.of(0xff, 0x90, 0, 10, 0, 0, 0, 0, 0, 0, i, count), before, Uint8Array.of(0xff, 0x93), data]);
    new DataView(all.buffer).setUint32(6, all.length);
    return all;
  };
  const last = Uint8Array.of(0xff, 0xd9), one = joined([head, part(0, 1, settings, b.subarray(own.end + 2, end)), last]);
  const ends = [...endsOf(one)].reverse(), start = head.length + 14 + settings.length;
  const parts = ends.map((to, i) => part(i, ends.length, i ? new Uint8Array(0) : settings, one.subarray(i ? ends[i - 1] : start, to)));
  const lengths = new DataView(new ArrayBuffer(6 + 6 * parts.length));
  lengths.setUint32(0, 0xff550000 + lengths.byteLength - 2);
  lengths.setUint16(4, 0x0060); // the first list, which gives the tile 2 bytes and the length 4
  parts.forEach((p, i) => lengths.setUint32(8 + 6 * i, p.length));
  return joined([head, new Uint8Array(lengths.buffer), ...parts, last]);
}

// ---- JPEG XL files made from JPEG files

function* boxes(b) {
  for (let at = 0; at + 8 <= b.length; ) {
    let [size, start] = [u32(b, at), at + 8];
    if (size === 1) [size, start] = [u32(b, at + 8) * 2 ** 32 + u32(b, at + 12), at + 16];
    const end = size === 0 ? b.length : at + size;
    if (end < start || end > b.length) damaged("a box is too long");
    yield { type: String.fromCharCode(...b.subarray(at + 4, at + 8)), at, start, end, open: size === 0 };
    at = end;
  }
}

/** Whether the file has what it takes to rebuild the JPEG file that it was made from. */
export const holdsJpeg = (b) => b[0] === 0 && [...boxes(b)].some(({ type }) => type === "jbrd");

// If a JPEG file had to be repaired first, a box of our own at the end tells how to undo that: where, how many bytes to cut, and what to put there. JPEG XL
// decoders skip boxes that they do not know.
const REPAIR = Uint8Array.of(0x66, 0xc9, 0x6c, 0x32, 0x28, 0x56, 0x4a, 0xa4, 0x82, 0xfd, 0x55, 0xcf, 0x46, 0xa6, 0x22, 0x40);

export function withRepair(jxl, repaired, original) {
  const most = Math.min(repaired.length, original.length);
  let same = 0, tail = 0;
  while (same < most && repaired[same] === original[same]) same++;
  while (tail < most - same && repaired[repaired.length - 1 - tail] === original[original.length - 1 - tail]) tail++;
  const put = original.subarray(same, original.length - tail), box = new Uint8Array(32 + put.length), v = new DataView(box.buffer), out = [jxl, box];
  v.setUint32(0, box.length);
  box.set([0x75, 0x75, 0x69, 0x64], 4); // uuid
  box.set(REPAIR, 8);
  v.setUint32(24, same);
  v.setUint32(28, repaired.length - tail - same);
  box.set(put, 32);
  const last = [...boxes(jxl)].at(-1);
  if (last.open) {
    const size = new Uint8Array(4);
    new DataView(size.buffer).setUint32(0, last.end - last.at);
    out.splice(0, 1, jxl.subarray(0, last.at), size, jxl.subarray(last.at + 4));
  }
  return joined(out);
}

/** Undoes the repair in a JPEG file that a JPEG XL decoder has rebuilt. */
export function unrepaired(jpeg, jxl) {
  if (jxl[0] === 0) for (const { type, start, end } of boxes(jxl)) {
    if (type !== "uuid" || end - start < 24 || !REPAIR.every((v, i) => jxl[start + i] === v)) continue;
    const at = u32(jxl, start + 16), cut = u32(jxl, start + 20);
    return joined([jpeg.subarray(0, at), jxl.subarray(start + 24, end), jpeg.subarray(at + cut)]);
  }
  return jpeg;
}
