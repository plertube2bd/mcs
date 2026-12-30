import type { Block } from '../feature/space.ts';

/** A block by the name that chunks give it, with its state. */
export function blockOf(name: string): Block { const m = /^([^[]+)\[(.*)\]$/.exec(name); return m ? { id: m[1], p: Object.fromEntries(m[2].split(',').map((x) => x.split('=') as [string, string])) } : { id: name }; }
