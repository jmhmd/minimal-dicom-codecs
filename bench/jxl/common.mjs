// What scripts for the JPEG XL decoder share.
export function codestream(bytes) {
  if (bytes[0] === 0xff) return bytes;
  const parts = [];
  for (let at = 0; at + 8 <= bytes.length; ) {
    const size = bytes.readUInt32BE(at) || bytes.length - at, kind = bytes.toString("latin1", at + 4, at + 8);
    if (kind === "jxlc" || kind === "jxlp") parts.push(bytes.subarray(at + (kind === "jxlp" ? 12 : 8), at + size));
    at += size;
  }
  return Buffer.concat(parts);
}

export function hash(bytes) {
  let h = 2166136261;
  for (const b of bytes) h = Math.imul(h ^ b, 16777619);
  return h >>> 0;
}
