// Decodes frames for cornerstone-page.js: signed 16-bit pixels plus `add`, with their lowest and highest value.
import { createDecoder } from "../../web/htj2k.mjs";

const decoder = createDecoder(fetch("/htj2k.wasm"));
onmessage = async ({ data: { id, bytes, add } }) => {
  const { pixels } = (await decoder).decode(bytes); let low = 32767, high = -32768;
  for (let i = 0; i < pixels.length; i++) { const v = (pixels[i] += add); if (v < low) low = v; if (v > high) high = v; }
  postMessage({ id, pixels, low, high }, [pixels.buffer]);
};
