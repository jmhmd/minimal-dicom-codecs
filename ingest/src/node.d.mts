import type { Codecs, Ingest, Source } from "./index.mjs";
export * from "./index.mjs";

export interface NodeOptions {
  /** Replaces some of the standard codecs. */
  codecs?: Partial<Codecs>;
  /** Whether the codecs are native code, or WebAssembly, which is slower but cannot take the process down. Default: true */
  native?: boolean;
  /** How many frames of an image are in work at the same time. Default: up to 4 with native code, otherwise 1 */
  parallel?: number;
}
/** The same as in browsers. The source can also be the path of a file. */
export function createIngest(options?: NodeOptions): Promise<Ingest<Source | string>>;
