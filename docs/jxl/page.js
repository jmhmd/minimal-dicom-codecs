// Fills the page from benchmarks.json, which bench/jxl/compare.mjs writes together with jxl/BENCHMARKS.md.
const TILE = 1; // The set of pictures that the charts show: tissue tiles of 512 x 512.
const DECODERS = [
  { who: "blood", name: "This decoder", lang: "Blood", module: "jxl" },
  { who: "libjxl", name: "libjxl, Cornerstone", lang: "C++", module: "libjxl" },
  { who: "chrome", name: "Chrome's own", lang: "Rust" },
  { who: "jxlrs", name: "jxl-rs", lang: "Rust", module: "jxlrs" },
  { who: "oxide", name: "jxl-oxide", lang: "Rust", module: "oxide" },
  { who: "jsquash", name: "libjxl, jSquash", lang: "C++", module: "jsquash" },
];
const FORMATS = [
  { form: "steps", name: "JPEG XL", note: "packed JPEG" }, { form: "jpeg", name: "JPEG", note: "original" }, { form: "webp", name: "WebP", note: "lossless" },
  { form: "jpeg2000", name: "JPEG 2000", note: "lossless" }, { form: "lossless", name: "HTJ2K", note: "lossless" }, { form: "png", name: "PNG", note: "lossless" },
];
const OTHERS = [
  { who: "blood", form: "same", name: "HTJ2K of equal size, this repo's" },
  { who: "openjph", form: "same", name: "HTJ2K of equal size, OpenJPH" },
  { who: "chrome", form: "jpeg", name: "JPEG, Chrome's own" },
];

const number = (v) => (v >= 100 ? v.toFixed(0) : v >= 10 ? v.toFixed(1) : v.toFixed(2));
const percent = (v) => `${Math.round(100 * v)}%`;
const element = (tag, className, ...children) => { const e = document.createElement(tag); if (className) e.className = className; e.append(...children); return e; };
const find = (attribute, name) => document.querySelector(`[data-${attribute}="${name}"]`);
const say = (id, text) => { document.getElementById(id).textContent = text; };
const range = (values, show) => { const [low, high] = [Math.min(...values), Math.max(...values)].map(show); return low === high ? low : `${low} to ${high}`; };

/** Rows of { name, note, value }, of which the first is this decoder or its format. */
function bars(name, rows, unit) {
  const most = Math.max(...rows.map((r) => r.value)), own = rows[0].value;
  find("chart", name).append(element("div", "bar-chart", ...rows.toSorted((a, b) => a.value - b.value).map((r) => {
    const fill = element("div", "bar-fill"), row = element("div", r === rows[0] ? "bar-row ours" : "bar-row",
      element("div", "bar-label", element("span", "", r.name), element("span", "lang", r.note)), element("div", "bar-track", fill), element("div", "bar-val", number(r.value)));
    fill.style.width = `${Math.max(1, (100 * r.value) / most)}%`;
    row.title = `${r.name}: ${number(r.value)} ${unit}${r === rows[0] ? "" : `, ${number(r.value / own)} times ${rows[0].name === "JPEG XL" ? "JPEG XL" : "this decoder"}`}`;
    return row;
  })));
}

function table(name, head, rows) {
  const line = (cell, cells) => element("tr", "", ...cells.map((c, i) => element(cell, i ? "num" : "left", c)));
  const body = element("tbody", "", ...rows.map(({ cells, ours }) => { const r = line("td", cells); if (ours) r.className = "ours"; return r; }));
  find("table", name).append(element("table", "data", element("thead", "", line("th", head)), body));
}

const { date, pictures, modules } = await (await fetch("benchmarks.json")).json();
const tile = pictures[TILE], time = (picture, who, form, reduce = 0, where = "chrome") => picture[where][`${who} ${form} ${reduce}`];
const inWasm = DECODERS.filter((d) => d.module), of = (f) => inWasm.map((d) => ({ name: d.name, note: d.lang, value: f(modules[d.module]) }));

bars("time", DECODERS.map((d) => ({ name: d.name, note: d.lang, value: time(tile, d.who, "steps") })), "ms");
bars("size", FORMATS.map((f) => ({ name: f.name, note: f.note, value: tile.bytes[f.form] / 1000 })), "KB");
bars("memory", of((m) => m.memory / 1048576), "MB");
bars("download", of((m) => m.brotli / 1000), "KB");

const heading = (title) => { const [what, size] = title.split(", "), e = document.createDocumentFragment(); e.append(what[0].toUpperCase() + what.slice(1), element("span", "", size.replaceAll(" x ", " × ").replace(" and ", "–"))); return e; };
table("times", ["", ...pictures.map((p) => heading(p.title))], [
  ...DECODERS.map((d) => ({ ours: d.who === "blood", cells: [d.name, ...pictures.map((p) => number(time(p, d.who, "steps")))] })),
  ...OTHERS.map((o) => ({ cells: [o.name, ...pictures.map((p) => number(time(p, o.who, o.form)))] })),
]);

const SIZES = [3, 2, 1, 0], needs = (form) => SIZES.map((r) => percent(tile.needs[form][r])), takes = (form) => SIZES.map((r) => `${number(time(tile, "blood", form, r))} ms`);
table("parts", ["", "1:8", "1:4", "1:2", "Full size"], [
  { ours: true, cells: ["JPEG XL, progressive: share of the file", ...needs("steps")] },
  { ours: true, cells: ["JPEG XL, progressive: time to decode", ...takes("steps")] },
  { cells: ["JPEG XL, plain: share of the file", ...needs("plain")] },
  { cells: ["HTJ2K of equal size: share of the file", ...needs("same")] },
  { cells: ["HTJ2K of equal size: time to decode", ...takes("same")] },
]);

const against = (where) => range(pictures.flatMap((p) => ["steps", "plain"].map((form) => time(p, "libjxl", form, 0, where) / time(p, "blood", form, 0, where))), (v) => v.toFixed(1));
const { jxl, libjxl } = modules, whole = (v) => Math.round(v).toString();
say("headline", `${against("chrome")} times as fast as libjxl, with ${whole(jxl.brotli / 1000)} KB to download instead of ${whole(libjxl.brotli / 1000)}`);
say("native", `Natively, this decoder is ${against("native")} times as fast as libjxl.`);
say("cost", `That makes them ${range(pictures.map((p) => 100 * (p.bytes.steps / p.bytes.plain - 1)), whole)}% larger, and they take ${
  range(pictures.map((p) => 100 * (time(p, "blood", "steps") / time(p, "blood", "plain") - 1)), whole)}% longer at full size than plain ones.`);
say("saving", `The files are ${range(pictures.map((p) => 100 * (1 - p.bytes.steps / p.bytes.jpeg)), whole)}% smaller than the JPEG, which can be had back byte for byte, and take ${
  range(pictures.map((p) => time(p, "blood", "steps") / time(p, "chrome", "jpeg")), (v) => v.toFixed(1))} times as long to decode as Chrome takes for the JPEG.`);
say("smaller", `It is also ${range(pictures.flatMap((p) => [1, 2, 3].map((r) => time(p, "blood", "steps", r) / time(p, "blood", "same", r))), whole)} times as fast at the smaller sizes.`);
say("measured", `Measured ${date} UTC`);
