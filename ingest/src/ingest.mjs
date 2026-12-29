// What becomes of a DICOM image. The image data decides, not what the file says about it, and every result is checked with the decoders that will show it.
import { CodecError } from "./codecs.mjs";
import { dicomFile, element, joined, name, readDicom, reject, Rejection, swapped, toJson, valueOf } from "./dicom.mjs";
import {
  codestream, formatOf, isRgb, isStart, markedAsRgb, readJ2k, readJpeg, unpadded, unrepaired, withoutMistakes, withoutRepeats, withoutUnusedTables, withRepair,
} from "./images.mjs";
import { bitsFor, near, numbers, plainFrame, rangeOf, rleFrame, same } from "./pixels.mjs";
import { typeOf } from "./tags.mjs";

const UID = "1.2.840.10008.1.2";
const [RLE, J2K_LOSSY] = [`${UID}.5`, `${UID}.4.91`];
const [HTJ2K_LOSSLESS, HTJ2K_RPCL, HTJ2K_LOSSY] = [`${UID}.4.201`, `${UID}.4.202`, `${UID}.4.203`];
const [JXL_FROM_JPEG, JXL] = [`${UID}.4.111`, `${UID}.4.112`];
const [BIG_ENDIAN, IN_FRAGMENTS] = [`${UID}.2`, `${UID}.1.98`];
const PLAIN = [UID, `${UID}.1`, `${UID}.1.99`, BIG_ENDIAN, IN_FRAGMENTS];
const VIDEO = /^1\.2\.840\.10008\.1\.2\.(4\.10\d|7\.\d+)/;
const SLIDE = "1.2.840.10008.5.1.4.1.1.77.1.6", SEGMENTATIONS = ["1.2.840.10008.5.1.4.1.1.66.4", "1.2.840.10008.5.1.4.1.1.66.7"];

const [SOP_CLASS, MODALITY, SYNTAXES] = [0x00080016, 0x00080060, 0x00083002];
const [SAMPLES, PHOTOMETRIC, PLANAR, FRAMES, ROWS, COLUMNS] = [0x00280002, 0x00280004, 0x00280006, 0x00280008, 0x00280010, 0x00280011];
const [ALLOCATED, STORED, HIGH, SIGNED, LOSSY, RATIO, METHOD] = [0x00280100, 0x00280101, 0x00280102, 0x00280103, 0x00282110, 0x00282112, 0x00282114];
const OFFSETS = [0x7fe00001, 0x7fe00002, 0x7fe00003];

// What the decoders take.
const [MOST, MOST_SAMPLES, MOST_JXL] = [65535, 2 ** 27, Math.floor(2 ** 27 / 3)];
const GREY = ["MONOCHROME1", "MONOCHROME2", "PALETTE COLOR"];
const SAMPLINGS = ["1x1", "2x1", "1x2", "2x2"];

export function makeIngest({ codecs, htj2k, jxl, tidy = () => {}, parallel = 1 }) {
  let spare = new ArrayBuffer(0); // for pixels that are only compared

  /** Runs a step whose failure means that the image cannot be converted. */
  async function attempt(reason, what, step) {
    try {
      return await step();
    } catch (e) {
      if (!(e instanceof CodecError) && e?.name !== "FrameError") throw e;
      if (/out of memory/.test(e.message)) reject("too-large", "there is not enough memory for this image");
      return reject(reason, `${what}: ${e.message}`);
    }
  }

  // ---- what the file holds

  async function describe(source) {
    const file = await readDicom(source), { set, syntax, pixels } = file, get = (tag) => valueOf(set, tag);
    if (VIDEO.test(syntax)) reject("video", "video stays as it is");
    if (file.float) reject("float", "the pixels are floating-point numbers");
    if (!pixels) reject("no-image", "the file has no pixels");
    // Some programs store them as CT images, with nothing but the modality to tell.
    if (get(MODALITY) === "SEG" || SEGMENTATIONS.includes(get(SOP_CLASS))) reject("segmentation", "segmentations stay as they are");
    const image = {
      file, set, syntax,
      count: Math.max(1, Number(get(FRAMES)) || 1),
      width: get(COLUMNS),
      height: get(ROWS),
      components: get(SAMPLES) ?? 1,
      allocated: get(ALLOCATED),
      stored: get(STORED),
      high: get(HIGH),
      signed: get(SIGNED) === 1,
      planar: get(PLANAR) === 1,
      label: String(get(PHOTOMETRIC) ?? "").toUpperCase(),
      slide: get(SOP_CLASS) === SLIDE,
    };
    const { width, height, components } = image;
    if (!width || !height) reject("header", "the file does not say how large the image is");
    if (image.allocated === 1) reject("one-bit", "images of 1 bit are smaller with other compression");
    if (width > MOST || height > MOST || width * height * components > MOST_SAMPLES)
      reject("too-large", `the decoders do not take ${width} x ${height} pixels`);
    if (components !== 1 && components !== 3) reject("colour", `${components} values for each pixel are neither grey nor colour`);
    image.bytes = pixels.fragments ? fragmentReader(image) : plainReader(image);
    image.first = await image.bytes(0);
    return image;
  }

  function plainReader(image) {
    const { width, height, components, allocated, count, label, syntax } = image, { start, length, vr, read } = image.file.pixels;
    if (syntax && !PLAIN.includes(syntax)) reject("syntax", `transfer syntax ${syntax} is not known`);
    if (![8, 16, 32].includes(allocated)) reject(allocated > 32 ? "too-many-bits" : "header", `the values have ${allocated} bits each`);
    let size = (width * height * components * allocated) / 8;
    // Some files with this label have all of the colour nevertheless.
    image.halved = label === "YBR_FULL_422" && components === 3 && allocated === 8 && length < size * count;
    if (image.halved) size = width * height * 2;
    if (length < size * count) reject("damaged", `the file has ${length} bytes of pixels, not ${size * count}`);
    if (length >= size * (count + 1)) reject("header", `the file has pixels for ${Math.floor(length / size)} frames, but says ${count}`);
    const order = syntax !== BIG_ENDIAN ? 1 : allocated > 8 ? allocated / 8 : vr === "OW" ? 2 : 1;
    if (order === 1) return (i) => read(start + i * size, start + (i + 1) * size);
    // Bytes stand in reverse order in twos even where a sample has one, so frames of an odd length share two of them.
    return async (i) => {
      const from = i * size, skew = from % order, end = Math.min(length, Math.ceil((from + size) / order) * order);
      return swapped((await read(start + from - skew, start + end)).slice(), order).subarray(skew, skew + size);
    };
  }

  function fragmentReader({ file: { pixels: { fragments, table, read } }, count }) {
    const starts = fragments.flatMap((f, i) => (isStart(f.begins) ? [i] : []));
    let first;
    if (!fragments.length) reject("damaged", "the file has no image data");
    if (count === 1 && starts.length < 2) first = [0];
    else if (fragments.length === count) first = fragments.map((_, i) => i);
    else if (starts.length === count && starts[0] === 0) first = starts;
    else {
      // The table of offsets comes last, since some are wrong.
      const at = new Map(fragments.map((f, i) => [f.at - 8 - table.base, i])), v = new DataView(table.bytes.buffer, table.bytes.byteOffset, table.bytes.length);
      first = Array.from({ length: v.byteLength >> 2 }, (_, i) => at.get(v.getUint32(4 * i, true)));
      if (first.length !== count || first.some((f, i) => f === undefined || f <= (first[i - 1] ?? -1)))
        reject("header", `the file says ${count} frames, but its image data is in ${fragments.length} parts`);
    }
    return async (i) => joined(await Promise.all(fragments.slice(first[i], first[i + 1]).map((f) => read(f.at, f.at + f.length))));
  }

  function route(image) {
    const { first, syntax, file } = image, inFragments = file.pixels.fragments !== undefined;
    const format = inFragments && syntax !== RLE ? formatOf(first) : undefined;
    if (format === "jpeg") {
      const head = readJpeg(unpadded(first)), { frame, bits } = head;
      expectSize(image, head);
      if (frame === 0xf7) return fromPixels(image, head.near ? "jpeg-ls-near" : "jpeg-ls", head);
      if (frame === 0xc3) return fromPixels(image, "jpeg-lossless", head);
      if (frame > 0xc2) reject("jpeg-kind", "JPEG with arithmetic coding or in several layers of size");
      return bits === 8 ? fromJpeg(image, head) : fromPixels(image, "jpeg-12-bit", head);
    }
    if (format === "jpeg-2000") {
      const head = readJ2k(codestream(first));
      expectSize(image, head);
      if (head.ht) return keptHtj2k(image, head);
      // Images labelled as lossy can be so with either wavelet, and take up to 3 times the bytes if coded again from their pixels.
      return head.reversible && syntax !== J2K_LOSSY ? fromPixels(image, "jpeg-2000", head) : fromJpeg2000(image, head);
    }
    if (format === "jpeg-xl") return keptJxl(image);
    if (syntax === RLE) return fromPixels(image, "rle");
    if (!inFragments || syntax === IN_FRAGMENTS) return fromPixels(image, "uncompressed");
    return reject(PLAIN.includes(syntax) ? "damaged" : "syntax", `nothing known is compressed like this: transfer syntax ${syntax}`);
  }

  function expectSize({ width, height, components }, head) {
    if (head.width !== width || head.height !== height)
      reject("header", `the file says ${width} x ${height} pixels, but the image has ${head.width} x ${head.height}`);
    if (head.components !== components)
      reject(head.components === 4 ? "colour" : "header", `the file says ${components} colour channels, but the image has ${head.components}`);
  }

  // ---- the ways to convert. Each gives the decision at once, and the rest only when the image is converted.

  /** JPEG files of 8 bits are packed as they are. Two sizes besides the smallest load on their own then, which slides have as images of their own. */
  function fromJpeg(image, head) {
    const { label, components, width, height } = image, { colours } = head, steps = !image.slide;
    const across = Math.max(...colours.map((c) => c.across)), down = Math.max(...colours.map((c) => c.down));
    const parts = colours.map((c) => `${across / c.across}x${down / c.down}`);
    if (components === 3 && (parts[0] !== "1x1" || parts[1] !== parts[2] || !SAMPLINGS.includes(parts[1])))
      reject("jpeg-kind", `JPEG with colour channels of sizes ${parts.join(", ")}`);
    if (width * height > MOST_JXL) reject("too-large", `the JPEG XL decoder does not take ${width} x ${height} pixels`);
    if (image.signed) reject("header", "JPEG of 8 bits has no negative numbers, but the file says so");
    // Without a mark in the JPEG file libjxl would take red, green and blue for brightness and colour differences.
    const unmarked = components === 3 && label === "RGB" && !head.jfif && head.adobe === undefined && !isRgb(head) && parts[1] === "1x1";
    const rgb = components === 3 && (unmarked || isRgb(head)), grey = components === 1 ? greyLabel(image) : undefined;
    if (grey === "PALETTE COLOR") reject("colour", "a palette does not go with lossy JPEG");
    const kind = (h) => [h.frame > 0xc2, h.bits, h.width, h.height, h.jfif, h.adobe, ...h.colours.flatMap((c) => [c.id, c.across, c.down])].join();

    async function pack(jpeg) {
      let sent = unmarked ? markedAsRgb(jpeg) : jpeg, packed;
      try {
        packed = await codecs.jpegToJxl(sent, { steps });
      } catch (e) {
        const repaired = e instanceof CodecError ? withoutUnusedTables(sent, readJpeg(sent)) : undefined;
        if (!repaired) throw e;
        packed = await codecs.jpegToJxl((sent = repaired), { steps });
      }
      return { sent, packed };
    }
    return {
      from: "jpeg", format: "jpeg-xl", syntax: grey === "MONOCHROME1" ? JXL : JXL_FROM_JPEG, lossy: "ISO_10918_1",
      header: async () => ({ label: grey ?? (rgb ? "RGB" : "YBR_FULL_422"), bits: 8, signed: false }),
      async frame(data) {
        const jpeg = unpadded(data), h = readJpeg(jpeg);
        if (kind(h) !== kind(head)) reject("header", "its frames are of different kinds");
        const { sent, packed } = await attempt("damaged", "the JPEG file cannot be packed", () => pack(jpeg));
        const bytes = sent === jpeg ? packed : withRepair(packed, sent, jpeg);
        const back = await attempt("check-failed", "the JPEG file cannot be rebuilt", () => restoreJpeg(bytes));
        if (!same(back, jpeg)) reject("check-failed", "the JPEG file does not come back as it was");
        const breakpoints = await attempt("check-failed", "the decoder refuses the result", () => {
          expectSame(image, jxl.decode(bytes, { target: room(width * height * components) }));
          return jxl.breakpoints(bytes);
        });
        expectSteps(breakpoints, false);
        // A picture without anything fine in it has nothing in its later steps. But then the file is still another one than without steps.
        if (steps && breakpoints[0] === breakpoints[2] && same(packed, await codecs.jpegToJxl(sent, { steps: false })))
          reject("check-failed", "jpegToJxl() ignores `steps`");
        return { bytes, breakpoints, ...(rgb && brightnessFor(h)) };
      },
    };
  }

  /** Lossy JPEG 2000 is recoded without going through pixels, because those would take far more bytes. */
  function fromJpeg2000(image, head) {
    const { width, height, components } = image;
    if (head.tiles > 1) reject("tiles", "the decoder does not take images in several tiles");
    if (image.signed && !head.signed) reject("header", "the file says that there are negative numbers, but the image has none");
    if (components === 3 && head.signed) reject("colour", "colour with negative numbers");
    const label = codedLabel(image, head);
    return {
      from: "jpeg-2000-lossy", format: "htj2k", syntax: HTJ2K_LOSSY, lossy: head.reversible ? undefined : "ISO_15444_1",
      header: async () => ({ label, bits: head.bits, signed: head.signed }),
      async frame(data) {
        const source = codestream(data);
        expectAlike(head, readJ2k(source));
        const wanted = await attempt("damaged", "the JPEG 2000 image cannot be decoded", () => codecs.jpeg2000ToPixels(source));
        const made = await attempt("damaged", "the JPEG 2000 image cannot be recoded", () => codecs.jpeg2000ToHtj2k(source));
        return checked(withoutRepeats(made), wanted.pixels, head.reversible ? 0 : 1, { width, height, label });
      },
    };
  }

  /** Everything without loss, and what no other format takes, becomes HTJ2K without loss. */
  function fromPixels(image, from, head) {
    const { width, height, components, bytes, count } = image, compressed = head !== undefined, madeSigned = head?.signed ?? false;
    const label = components === 1 ? greyLabel(image) : colourLabel(image, head), transform = label === "RGB";
    let { allocated, stored, signed } = image;
    if (compressed) {
      // Where they disagree the image is right.
      if (!(stored >= 1 && stored <= 32) || (from === "jpeg-2000" && signed && !madeSigned)) stored = head.bits;
      allocated = head.bits > 16 || allocated === 32 ? 32 : head.bits > 8 || (allocated > 8 && allocated <= 16) ? 16 : 8;
      stored = Math.min(stored, allocated);
      signed ||= madeSigned;
    } else {
      if (!(stored >= 1 && stored <= allocated)) stored = allocated;
      if (image.high !== undefined && image.high !== stored - 1) reject("header", `the values end at bit ${image.high}, not at ${stored - 1}`);
      if (hasOverlayInPixels(image.set)) reject("overlay-in-pixels", "an overlay lies in the upper bits of the pixels");
    }
    if (components === 3 && signed) reject("colour", "colour with negative numbers");
    if (components === 3 && allocated > 16) reject("too-many-bits", "colour with more than 16 bits for each channel");
    const how = { count: width * height, components, allocated, signed, planar: image.planar, halved: image.halved };
    const decode = { "jpeg-2000": "jpeg2000ToPixels", "jpeg-ls": "jpegLsToPixels", "jpeg-ls-near": "jpegLsToPixels" }[from] ?? "jpegToPixels";

    /** The numbers as they are stored, in a type of `allocated` bits. */
    async function stands(data) {
      if (from === "uncompressed") return plainFrame(data, how);
      if (from === "rle") return rleFrame(data, how);
      let input = from === "jpeg-2000" ? codestream(data) : unpadded(data);
      if (from === "jpeg-lossless") input = withoutMistakes(input, readJpeg(input));
      const p = await attempt("damaged", "the image cannot be decoded", () => codecs[decode](input));
      expectAlike({ ...head, signed: madeSigned }, p);
      if (from === "jpeg-lossless" && bitsFor(rangeOf(p.pixels)) > p.bits)
        reject("damaged", `the image data is damaged: it has values of more than ${p.bits} bits`);
      if (!signed || madeSigned) return numbers(p.pixels, allocated, signed);
      const wide = numbers(p.pixels, allocated, false);
      return new (allocated > 16 ? Int32Array : allocated > 8 ? Int16Array : Int8Array)(wide.buffer, wide.byteOffset, wide.length);
    }
    let last = {};
    const load = async (i) => (last.i === i ? last : (last = { i, pixels: await stands(i ? await bytes(i) : image.first) })).pixels;

    let bits = stored, extend = false;
    async function header() {
      const most = compressed ? head.bits : allocated; // bits that the numbers can take
      if (signed && !madeSigned && most === stored) extend = stored < allocated;
      if (most > stored || allocated === 32) {
        let range;
        for (let i = 0; i < count; i++) range = rangeOf(await load(i), range);
        const needed = bitsFor(range, signed);
        // Numbers that do not fit into the bits which the file gives them are kept as they are, with more bits. But if everything above those bits is zero,
        // negative numbers were stored without their upper bits.
        if (needed > stored) {
          extend = signed && range[0] >= 0 && range[1] < 2 ** stored;
          if (!extend) bits = needed;
        } else if (allocated === 32) bits = needed;
      }
      if (allocated === 32) bits = Math.max(17, bits); // so that the decoder gives 32 bits, as the file says
      return { label: transform ? "YBR_RCT" : label, bits, signed };
    }
    return {
      from, format: "htj2k", syntax: HTJ2K_RPCL, header,
      lossy: { "jpeg-12-bit": "ISO_10918_1", "jpeg-ls-near": "ISO_14495_1" }[from],
      async frame(data, i) {
        const pixels = numbers(last.i === i ? last.pixels : await stands(data), bits, signed, extend);
        const options = { transform, levels: levelsFor(width, height) };
        const coded = await attempt("check-failed", "the image cannot be coded", () =>
          codecs.pixelsToHtj2k({ pixels, width, height, components, bits, signed }, options));
        return checked(coded, pixels, 0, { width, height, label, bits });
      },
    };
  }

  function keptHtj2k(image, head) {
    const { width, height, components, syntax } = image, label = codedLabel(image, head);
    if (head.tiles > 1 || head.layers > 1) reject("tiles", "the decoder does not take images in several tiles or quality layers");
    const inOrder = head.order === 2 && head.tlm; // what the transfer syntax with RPCL in its name asks for
    return {
      from: "htj2k", format: "htj2k", lossy: head.reversible ? undefined : "ISO_15444_15",
      syntax: !head.reversible || syntax === HTJ2K_LOSSY ? HTJ2K_LOSSY : inOrder && syntax === HTJ2K_RPCL ? HTJ2K_RPCL : HTJ2K_LOSSLESS,
      header: async () => ({ label, bits: head.bits, signed: head.signed }),
      async frame(data) {
        const bytes = codestream(data);
        expectAlike(head, readJ2k(bytes));
        return attempt("damaged", "the image cannot be decoded", () => {
          expectSame(image, htj2k.decode(bytes, { target: room(width * height * components * 4) }));
          return { bytes, breakpoints: label === "PALETTE COLOR" ? [bytes.length] : htj2k.breakpoints(bytes) };
        });
      },
    };
  }

  function keptJxl(image) {
    const { width, height, components, syntax, label } = image;
    return {
      from: "jpeg-xl", format: "jpeg-xl", syntax: syntax === JXL_FROM_JPEG ? syntax : JXL,
      header: async () => ({ label, bits: 8, signed: false }),
      frame: (data) => attempt("damaged", "the image cannot be decoded", async () => {
        const bytes = unpadded(data);
        try {
          expectSame(image, jxl.decode(bytes, { target: room(width * height * components) }));
        } catch (e) {
          if (e.reason === "unsupported") reject("jxl-not-jpeg", "the decoder only takes JPEG XL that was made from a JPEG file");
          throw e;
        }
        const result = { bytes, breakpoints: jxl.breakpoints(bytes) };
        if (label === "RGB") try {
          Object.assign(result, brightnessFor(readJpeg(await codecs.jxlToJpeg(bytes))));
        } catch (e) {
          if (!(e instanceof CodecError)) throw e; // there is no JPEG file in it, so nobody can tell
        }
        return result;
      }),
    };
  }

  // ---- labels

  function greyLabel({ label }) {
    if (GREY.includes(label)) return label;
    if (!label || label === "MONOCHROME") return "MONOCHROME2";
    return reject("header", `the file says ${label}, but the image has a single channel`);
  }

  /** RGB or YBR_FULL, for pixels as a decoder gives them. */
  function colourLabel({ label }, head) {
    if (head?.transform || label === "RGB") return "RGB";
    if (head?.halved || label === "YBR_FULL" || label === "YBR_FULL_422") return "YBR_FULL";
    if (label === "YBR_RCT" || label === "YBR_ICT") return "RGB";
    return reject("colour", label ? `colours of the kind ${label}` : "the file does not say which colours it has");
  }

  /** For JPEG 2000 and HTJ2K that stay as they are coded. */
  function codedLabel(image, head) {
    if (image.components === 1) return greyLabel(image);
    return head.transform ? (head.reversible ? "YBR_RCT" : "YBR_ICT") : colourLabel(image, head);
  }

  // ---- checks

  function room(size) {
    if (spare.byteLength < size) spare = new ArrayBuffer(size);
    return spare;
  }

  function expectSame({ width, height, components }, r) {
    if (r.width !== width || r.height !== height || r.components !== components)
      reject("header", `the file says ${width} x ${height} x ${components}, but the image has ${r.width} x ${r.height} x ${r.components}`);
  }

  function expectAlike(a, b) {
    for (const key of ["width", "height", "components", "bits", "signed", ...(b.levels === undefined ? [] : ["transform", "reversible"])])
      if (a[key] !== b[key]) reject("header", `its frames are of different kinds: ${key} is ${a[key]} and ${b[key]}`);
  }

  function checked(bytes, wanted, off, { width, height, label, bits = 0 }) {
    return attempt(bits > 25 ? "too-many-bits" : "check-failed", "the decoder refuses the result", () => {
      // Nothing may wait between these two, because the frames that are in work share the room.
      const r = htj2k.decode(bytes, { target: room(wanted.byteLength) });
      if (r.width !== width || r.height !== height || !near(r.pixels, wanted, off)) reject("check-failed", "the result shows other pixels than the original");
      const breakpoints = htj2k.breakpoints(bytes);
      expectSteps(breakpoints, true);
      // Numbers of palette entries mean nothing once they are averaged.
      return { bytes, breakpoints: label === "PALETTE COLOR" ? [bytes.length] : breakpoints };
    });
  }

  /** Smaller sizes must need fewer bytes. Otherwise the image cannot be loaded in part. */
  function expectSteps(breakpoints, strictly) {
    const fewer = (n, before) => n < before || (n === before && !strictly);
    if (!breakpoints.every((n, i) => n > 0 && (!i || fewer(n, breakpoints[i - 1])))) reject("check-failed", `smaller sizes do not come first: ${breakpoints}`);
  }

  // ---- the result

  function newHeader({ set, components, width, height }, { syntax, lossy }, { label, bits, signed }, ratio) {
    const changed = new Set();
    const put = (tag, vr, value) => {
      if (valueOf(set, tag) === value) return;
      set.set(tag, element(vr, value));
      changed.add(tag);
    };
    if ((valueOf(set, SIGNED) === 1) !== signed) for (const [tag, e] of set) if (retyped(tag, e)) changed.add(tag);
    put(SAMPLES, "US", components);
    put(PHOTOMETRIC, "CS", label);
    if (components > 1) put(PLANAR, "US", 0);
    put(ROWS, "US", height);
    put(COLUMNS, "US", width);
    put(ALLOCATED, "US", bits > 16 ? 32 : bits > 8 ? 16 : 8);
    put(STORED, "US", bits);
    put(HIGH, "US", bits - 1);
    put(SIGNED, "US", signed ? 1 : 0);
    if (lossy) {
      put(LOSSY, "CS", "01");
      if (valueOf(set, METHOD) === undefined) put(METHOD, "CS", lossy);
      if (valueOf(set, RATIO) === undefined) put(RATIO, "DS", String(Math.max(1, Math.round(ratio * 100) / 100)));
    }
    for (const [tag, e] of set) if (hasCompressed(e)) {
      set.delete(tag);
      changed.add(tag);
    }
    for (const tag of OFFSETS) set.delete(tag);
    const metadata = toJson(set);
    metadata[name(SYNTAXES)] = { vr: "UI", Value: [syntax] };
    const changes = [...changed, SYNTAXES].sort((a, b) => a - b).map((tag) => [name(tag), metadata[name(tag)] ?? null]);
    return { metadata, changes: Object.fromEntries(changes) };
  }

  async function convert(source, save) {
    const image = await describe(source), way = route(image), header = await way.header(), { count, bytes } = image, frames = [], running = [];
    let size = 0;
    const finish = async () => {
      const { bytes: data, ...rest } = await running.shift();
      if (save) await save({ bytes: data, ...rest }, frames.length);
      frames.push(save ? rest : { bytes: data, ...rest });
    };
    for (let i = 0; i < count; i++) {
      const data = i ? await bytes(i) : image.first, made = way.frame(data, i);
      made.catch(() => {}); // told when its turn comes
      size += data.length;
      running.push(made);
      if (running.length >= parallel) await finish();
    }
    while (running.length) await finish();
    const plain = image.width * image.height * image.components * Math.ceil(header.bits / 8) * count;
    return {
      format: way.format, transferSyntax: way.syntax, from: way.from, frames, ...newHeader(image, way, header, plain / size),
      toFile() {
        if (save) throw new Error("the frames went to `save`, so there is no file");
        return dicomFile(image.set, way.syntax, frames.map((f) => f.bytes));
      },
    };
  }

  const decided = async (work) => {
    try {
      return await work();
    } catch (e) {
      if (e instanceof Rejection) return { rejected: { reason: e.reason, message: e.message } };
      throw e;
    } finally {
      if (spare.byteLength > 2 ** 25) {
        // After a large image the decoders do not give their memory back either.
        spare = new ArrayBuffer(0);
        await Promise.all([htj2k.release(), jxl.release()]);
      }
      await tidy();
    }
  };

  async function restoreJpeg(bytes) {
    return unrepaired(await codecs.jxlToJpeg(bytes), bytes);
  }

  return Object.assign((source, { save } = {}) => decided(() => convert(source, save)), {
    check: (source) => decided(async () => {
      const { format, syntax, from } = route(await describe(source));
      return { format, transferSyntax: syntax, from };
    }),
    restoreJpeg,
  });
}

const hasCompressed = (e) => e.compressed || e.items?.some((item) => [...item.values()].some(hasCompressed));

function hasOverlayInPixels(set) {
  for (let group = 0x6000; group < 0x6020; group += 2) {
    const bit = valueOf(set, group * 0x10000 + 0x0102), data = group * 0x10000 + 0x3000;
    if (bit > 0 && !set.has(data)) return true;
  }
  return false;
}

/** Lets the type of an element follow Pixel Representation, for those where it has to. */
function retyped(tag, e) {
  if (typeOf(tag) === "US|SS" && (e.vr === "US" || e.vr === "SS")) e.vr = "US|SS";
  else if (!e.items?.filter((item) => [...item].filter(([t, inner]) => retyped(t, inner)).length).length) return false;
  e.raw = undefined;
  return true;
}

/** What libjxl takes off the brightness of JPEG files with red, green and blue: it cuts the middle value down to a whole step of their tables. */
function brightnessFor({ colours, tables }) {
  const brightness = colours.map((c) => (1024 % (tables.findLast((t) => t.id === c.table)?.first ?? 1)) / 8);
  return brightness.some((v) => v) ? { brightness } : undefined;
}

/** 5, or what it takes until the smallest size has at most 64 pixels one way, as DICOM asks for. Without any, OpenJPH spoils the lowest number there is. */
function levelsFor(width, height) {
  const small = Math.min(width, height);
  return Math.max(1, Math.ceil(Math.log2(small / 64)), Math.min(5, Math.floor(Math.log2(small))));
}
