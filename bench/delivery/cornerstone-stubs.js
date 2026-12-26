// Stands in for two modules of Node that some of Cornerstone's dependencies name, but that a browser does not have: `events` and `url`.
export class EventEmitter { on() { return this; } emit() { return false; } }
export const URL = globalThis.URL, domainToASCII = (x) => x, domainToUnicode = (x) => x;
export default Object.assign(EventEmitter, { URL, domainToASCII, domainToUnicode });
