/**
 * Turns DICOM images into files for the HTJ2K and JPEG XL decoders of this repository, deflates masks and floating-point maps, or says why an image has to stay as
 * it is.
 */

/** Why an image has to stay as it is. */
export type Reason =
  | "not-dicom"
  /** The file is cut off, or its image data cannot be decoded. */
  | "damaged"
  /** The transfer syntax is not known, or the image data does not go with it. */
  | "syntax"
  | "no-image"
  /** What the header says does not go with the image data, or frames are of different kinds. */
  | "header"
  /** Floating-point numbers with `save`: DICOM has no compressed frames of them, only complete files. */
  | "float"
  /** A segmentation, or another image of 1 bit, that arrived in a format with loss or as JPEG XL that may have some. */
  | "segmentation"
  /** Grey values that need more than 25 bits, or in JPEG XL more than 16, or colour with more than 16 for each channel. */
  | "too-many-bits"
  /** For the decoders, for the memory there is, or for a complete file of deflated frames, which can have 1 GB when inflated. With `save` that limit is gone. */
  | "too-large"
  | "video"
  /** Neither grey nor three colour channels of a known kind. */
  | "colour"
  /** JPEG with arithmetic coding, in several layers of size, or with colour channels of unusual sizes. */
  | "jpeg-kind"
  /** Lossy JPEG 2000 or lossy HTJ2K in several tiles. */
  | "tiles"
  /** JPEG XL from which no JPEG file can be rebuilt, and that is not labelled as being without loss (1.2.840.10008.1.2.4.110). */
  | "jxl-not-jpeg"
  /** An overlay lies in the unused bits of the pixels, and would be lost. */
  | "overlay-in-pixels"
  /** The result was not right. That is a mistake in a codec or, in lossy JPEG 2000 and HTJ2K, damage that only our decoder has noticed. */
  | "check-failed";

/** How the image data arrived. */
export type Kind =
  | "uncompressed" | "deflate" | "rle" | "jpeg" | "jpeg-12-bit" | "jpeg-lossless" | "jpeg-ls" | "jpeg-ls-near" | "jpeg-2000" | "jpeg-2000-lossy" | "htj2k"
  | "htj2k-lossy" | "jpeg-xl" | "jpeg-xl-lossless";

export interface Rejected {
  rejected: { reason: Reason; message: string };
}

export interface Decision {
  rejected?: undefined;
  /**
   * What decodes it: web/htj2k.mjs, web/jxl.mjs, or for `deflate` the browser's DecompressionStream("deflate-raw"), which gives the pixels as uncompressed DICOM
   * has them. Those of 1 bit are packed 8 to a byte, the first in the lowest bit, and each frame begins with a new byte.
   */
  format: "htj2k" | "jpeg-xl" | "deflate";
  /** UID of the new transfer syntax. With `deflate` that of the frames, if there are any: complete files always have 1.2.840.10008.1.2.1.99. */
  transferSyntax: string;
  from: Kind;
}

export interface FrameInfo {
  /** How many bytes from the beginning of the frame each size takes: the full one, then 1:2, 1:4 and so on. With `deflate` there is only the full one. */
  breakpoints: number[];
  /**
   * What to add to red, green and blue after decoding, in levels of 255. Only for some frames made from JPEG files that hold these colours directly, as those
   * of older slides do: libjxl makes them a little darker.
   */
  brightness?: number[];
}
export interface Frame extends FrameInfo {
  bytes: Uint8Array;
}

export interface DicomElement {
  vr: string;
  Value?: unknown[];
  InlineBinary?: string;
}
/** A header as DICOM JSON (PS3.18 F.2), without the pixels. */
export type DicomJson = Record<string, DicomElement>;

export interface Saved extends Decision {
  /** The new header. (0008,3002), which is only used in DICOMweb, has the new transfer syntax. */
  metadata: DicomJson;
  /** The fields of the header that have changed, with their new values, or null for those that are gone. */
  changes: Record<string, DicomElement | null>;
  frames: FrameInfo[];
}
export interface Converted extends Omit<Saved, "frames"> {
  /** Missing for floating-point numbers, which only come as a complete file. */
  frames?: Frame[];
  /** A complete DICOM file (PS3.10) with a fragment for each frame. With `deflate` all of it behind the first few fields is deflated as one. */
  toFile(): Blob;
}

type Later<T> = T | Promise<T>;
export type Source = Later<Blob | Response | ArrayBuffer | ArrayBufferView>;

export interface Ingest<S = Source> {
  /** Converts an image and checks the result with the decoders. What is wrong with the image does not throw, but gives `rejected`. */
  (source: S): Promise<Converted | Rejected>;
  /** The same for long clips: `save` gets each frame in turn as soon as it is done, and the next ones wait for it. */
  (source: S, options: { save(frame: Frame, index: number): unknown }): Promise<Saved | Rejected>;
  /** What would become of an image, from its header and first frame. Converting can still refuse it. */
  check(source: S): Promise<Decision | Rejected>;
  /** The JPEG file that a JPEG XL frame was made from, byte for byte. */
  restoreJpeg(frame: Uint8Array): Promise<Uint8Array>;
}

/** Samples of a pixel next to each other, in the smallest type that takes `bits`. */
export interface Pixels {
  pixels: Uint8Array | Int8Array | Uint16Array | Int16Array | Uint32Array | Int32Array;
  width: number;
  height: number;
  components: number;
  bits: number;
  signed: boolean;
}

/**
 * The work that can be given to other codecs. Each function throws a CodecError for images that it cannot do; any other error ends ingest(). The files that
 * they make are checked in the same way, whoever made them. What the functions named `…ToPixels` give is taken as right.
 */
export interface Codecs {
  /**
   * HTJ2K without loss: one tile, one quality layer, blocks of 64 x 64, the order RPCL, a part for each size and their lengths in the header (TLM). `transform`: the
   * colour transform RCT.
   */
  pixelsToHtj2k(image: Pixels, options: { transform: boolean; levels: number }): Later<Uint8Array>;
  /**
   * Recodes a JPEG 2000 codestream as HTJ2K, or puts one that is HTJ2K already in order, without changing the picture: one quality layer and the order RPCL.
   * ingest() makes the parts and the lengths in the header itself.
   */
  jpeg2000ToHtj2k(codestream: Uint8Array): Later<Uint8Array>;
  /** Packs a JPEG file with all it takes to rebuild it, with `steps` so that 1:4 and 1:2 come before the rest, as with cjxl --progressive_ac. */
  jpegToJxl(jpeg: Uint8Array, options: { steps: boolean }): Later<Uint8Array>;
  jxlToJpeg(jxl: Uint8Array): Later<Uint8Array>;
  /** What the header of a JPEG XL file says. `other`: it has loss, floating-point numbers, a rotation or several pictures. */
  jxlHead(jxl: Uint8Array): Later<Omit<Pixels, "pixels"> & { other: boolean }>;
  /** JPEG XL without loss, of up to 16 bits. */
  jxlToPixels(jxl: Uint8Array): Later<Pixels>;
  /** JPEG without loss, and of 12 bits. */
  jpegToPixels(jpeg: Uint8Array): Later<Pixels>;
  jpegLsToPixels(jpegLs: Uint8Array): Later<Pixels>;
  jpeg2000ToPixels(codestream: Uint8Array): Later<Pixels>;
  /** A stream that deflates what is written into it (RFC 1951). The standard one comes with the browser or with Node. */
  deflate(): { readable: ReadableStream<Uint8Array>; writable: WritableStream };
}
export class CodecError extends Error {
  constructor(message: string);
}

export interface Options {
  /** Replaces some of the standard codecs. */
  codecs?: Partial<Codecs>;
  /** Where the modules come from, if not from next to this file. The names are htj2k, jxl, openjph, openhtj2k, libjxl, libjpeg, charls and openjpeg. */
  load?(name: string): Later<Response | BufferSource | WebAssembly.Module>;
}
export function createIngest(options?: Options): Promise<Ingest>;
