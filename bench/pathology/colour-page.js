import { emscripten, load } from "/decoders.js";

const get = async (url) => new Uint8Array(await (await fetch(url)).arrayBuffer()), median = (l) => l.sort((a, b) => a - b)[l.length >> 1], SIZE = 512;
const decode = await load.htj2k(), files = (await (await fetch("/list/tiles")).json()).filter((f) => f.endsWith("htj2k.j2c")).slice(0, 15), tiles = await Promise.all(files.map(async (f) => decode(await get(`/tiles/${f}`))));
const { ColorManager, DcmIccOutputType } = await emscripten("/npm/@imagingdatacommons/dicomicc/dist/dicomiccwasm");
const manager = (columns, rows, profile) => new ColorManager({ columns, rows, bitsPerSample: 8, samplesPerPixel: 3, planarConfiguration: 0 }, profile, DcmIccOutputType.SRGB);
const gzip = async (b) => (await new Response(new Blob([b]).stream().pipeThrough(new CompressionStream("gzip"))).arrayBuffer()).byteLength;

const gl = new OffscreenCanvas(16, 16).getContext("webgl2"); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
const program = gl.createProgram();
for (const [kind, source] of [
  [gl.VERTEX_SHADER, "out vec2 p; void main() { p = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2.; gl_Position = vec4(p * 2. - 1., 0, 1); }"],
  [gl.FRAGMENT_SHADER, "precision highp float; precision highp sampler3D; in vec2 p; out vec4 o; uniform sampler2D tile; uniform sampler3D table; uniform float n; void main() { vec3 c = texture(tile, p).rgb; o = vec4(n > 0. ? texture(table, (c * (n - 1.) + .5) / n).rgb : c, 1); }"],
]) { const s = gl.createShader(kind); gl.shaderSource(s, `#version 300 es\n${source}`); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); gl.attachShader(program, s); }
gl.linkProgram(program); gl.useProgram(program); const uniform = (name) => gl.getUniformLocation(program, name); gl.uniform1i(uniform("tile"), 0); gl.uniform1i(uniform("table"), 1);
const texture = (format) => { const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.texStorage2D(gl.TEXTURE_2D, 1, format, SIZE, SIZE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); return t; };
const sources = tiles.map((p) => { const t = texture(gl.RGB8); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, SIZE, SIZE, gl.RGB, gl.UNSIGNED_BYTE, p); return t; }), targets = tiles.map(() => texture(gl.RGBA8));
gl.bindFramebuffer(gl.FRAMEBUFFER, gl.createFramebuffer()); gl.viewport(0, 0, SIZE, SIZE); const out = new Uint8Array(SIZE * SIZE * 4);
function draw(i, n) { gl.uniform1f(uniform("n"), n); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, targets[i], 0); gl.bindTexture(gl.TEXTURE_2D, sources[i]); gl.drawArrays(gl.TRIANGLES, 0, 3); }

/** Every colour of an n x n x n grid through the profile. */
function table(n, profile) { const grid = new Uint8Array(n ** 3 * 3); let o = 0; for (let b = 0; b < n; b++) for (let g = 0; g < n; g++) for (let r = 0; r < n; r++) for (const v of [r, g, b]) grid[o++] = Math.round((v * 255) / (n - 1)); return manager(n * n, n, profile).transform(grid).slice(); }
function useTable(n, samples) {
  gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_3D, gl.createTexture()); gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGB8, n, n, n, 0, gl.RGB, gl.UNSIGNED_BYTE, samples);
  for (const side of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T, gl.TEXTURE_WRAP_R]) gl.texParameteri(gl.TEXTURE_3D, side, gl.CLAMP_TO_EDGE);
  for (const f of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_3D, f, gl.LINEAR); gl.activeTexture(gl.TEXTURE0);
}

for (const file of (await (await fetch("/list/profiles")).json()).filter((f) => f.endsWith(".icc"))) {
  const profile = await get(`/profiles/${file}`); let start = performance.now(); const viewer = manager(SIZE, SIZE, profile), setUp = performance.now() - start, times = [];
  for (let round = 0; round < 5; round++) { start = performance.now(); for (const p of tiles) viewer.transform(p); if (round) times.push((performance.now() - start) / tiles.length); }
  console.log(`${file}, ${profile.length.toLocaleString("en")} bytes (${(await gzip(profile)).toLocaleString("en")} with gzip). In the viewer: ${setUp.toFixed(0)} ms to set up, ${median(times).toFixed(2)} ms for a tile of ${SIZE}`);
  const right = tiles.map((p) => viewer.transform(p).slice());
  for (const n of [25, 52, 103]) {
    start = performance.now(); const samples = table(n, profile), made = performance.now() - start, steps = samples.map((v, i) => (i % (n * 3) < 3 ? v : v - samples[i - 3])); useTable(n, samples); const spent = [[], []];
    for (let round = 0; round < 50; round++) for (const on of [0, 1]) { start = performance.now(); for (let i = 0; i < tiles.length; i++) draw(i, on && n); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, out.subarray(0, 4)); if (round > 4) spent[on].push(performance.now() - start); }
    let most = 0, sum = 0, count = 0; for (let i = 0; i < tiles.length; i++) { draw(i, n); gl.readPixels(0, 0, SIZE, SIZE, gl.RGBA, gl.UNSIGNED_BYTE, out); for (let k = 0, j = 0; k < out.length; k += 4) for (let c = 0; c < 3; c++, j++, count++) { const e = Math.abs(out[k + c] - right[i][j]); sum += e; if (e > most) most = e; } }
    console.log(`  table of ${n}x${n}x${n}: ${(await gzip(steps)).toLocaleString("en")} bytes with gzip, made in ${made.toFixed(0)} ms; ${tiles.length} tiles drawn in ${median(spent[1]).toFixed(2)} ms, without colours ${median(spent[0]).toFixed(2)}; off by at most ${most} of 255, ${(sum / count).toFixed(2)} on average`);
  }
}
console.log("done");
