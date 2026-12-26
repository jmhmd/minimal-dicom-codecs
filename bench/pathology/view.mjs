// The time until a full screen of a slide is drawn in Chrome, with the tiles that regions.py has saved.
//   node bench/pathology/view.mjs          tiles are already in memory
//   node bench/pathology/view.mjs 50 10    they come over a link with 50 ms round trip and 10 Mbit/s
import { Link, run } from "./common.mjs";

const [rtt, mbps] = process.argv.slice(2).map(Number);
await run("view-page.js", `network=${rtt ? 1 : 0}`, new Link(rtt || 1, mbps || 1000), rtt > 0);
