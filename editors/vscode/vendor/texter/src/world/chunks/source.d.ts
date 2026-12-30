/** A script as text, for a worker: the pages may not load files (see esbuild.mjs). */
declare module '*?worker' { const source: string; export default source; }
