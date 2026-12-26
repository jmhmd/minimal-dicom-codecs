import { load } from "/decoders.js";

const decode = await load[location.search.slice(1)]();
onmessage = ({ data }) => { const samples = decode(data).slice(); postMessage(samples, [samples.buffer]); };
postMessage("ready");
