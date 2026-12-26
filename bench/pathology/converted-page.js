import { load } from "/decoders.js";

const WAYS = [["JPEG 2000, Cornerstone's", "j2k", "openjpeg"], ["HTJ2K, Cornerstone's", "j2c", "openjph"], ["HTJ2K, OpenHTJ2K's", "j2c", "openhtj2k"], ["HTJ2K, this decoder", "j2c", "htj2k"]];
const get = async (name) => new Uint8Array(await (await fetch(`/converted/${name}`)).arrayBuffer()), byte = (v) => Math.max(0, Math.min(255, Math.round(v)));
const names = (await (await fetch("/list/converted")).json()).filter((f) => f.endsWith("planes")), decoders = Object.fromEntries(await Promise.all(WAYS.map(async ([, , who]) => [who, await load[who]()]))), count = new Map();
const off = (a, b) => { if (a.length !== b.length) return 255; let most = 0; for (let i = 0; i < a.length; i++) most = Math.max(most, Math.abs(a[i] - b[i])); return most; };
for (const name of names) {
  // What OpenHTJ2K's native decoder gives: brightness and two colours, or red, green and blue.
  const planes = await get(name), half = name.startsWith("half"), n = planes.length / (half ? 2 : 3), wide = Math.sqrt(n), stored = new Uint8Array(3 * n), rgb = new Uint8Array(3 * n);
  for (let i = 0; i < n; i++) {
    const at = half ? n + Math.floor(i / wide) * (wide / 2) + ((i % wide) >> 1) : n + i, y = planes[i], b = planes[at], r = planes[at + (half ? n / 2 : n)];
    stored.set([y, b, r], 3 * i); rgb.set([y + 1.402 * (r - 128), y - 0.344 * (b - 128) - 0.714 * (r - 128), y + 1.772 * (b - 128)].map(byte), 3 * i);
  }
  for (const [way, end, who] of WAYS) {
    let said; try { const p = decoders[who](await get(name.replace("planes", end))); said = (Array.isArray(p) ? off(p.flatMap((x) => [...x]), planes) : Math.min(off(p, stored), half ? off(p, rgb) : 255)) <= 3 ? "right" : "WRONG"; } catch (e) { said = `refused (${e.message})`; }
    const key = `${half ? "colour at half width" : "full colour"}: ${way}: ${said}`; count.set(key, (count.get(key) ?? 0) + 1);
  }
}
for (const [key, n] of [...count].sort()) console.log(`${key}, ${n} tiles`);
console.log("done");
