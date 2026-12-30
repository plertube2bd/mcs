import type { Obj, Val } from '../../item/core/value.ts';
import type { Template } from '../structure/template.ts';
import type { Looks } from '../feature/looks.ts';
import type { Block } from '../feature/space.ts';
import type { Variants } from '../feature/looks.ts';
import type { RealAsk, RealMessage } from '../real/host.ts';
/** The world generation files of the open folders, by their IDs. */
export interface WorldFiles { pools?: Record<string, Obj>; processors?: Record<string, Val>; functions: Record<string, Val>; noises: Record<string, Obj>; settings: Record<string, Obj>; dimensions: Record<string, Obj>; structures: Record<string, Obj>; sets: Record<string, Obj>; tags: Record<string, Obj>; biomes: Record<string, Obj>; placed: Record<string, Obj>; features: Record<string, Obj>; states?: Record<string, Obj>; rules: Record<string, Val>; conditions: Record<string, Val>; types: Record<string, Obj> }
/** What it is opened with. */
export interface Ask { structure?: string; seed?: string; dimension?: string; tab?: 'render' | 'reverse' | 'resolve' }
export type ToPage =
  | { type: 'init'; texts: { lang: string; own: Record<string, string>; english: Record<string, string> }; version: string; versions: string[]; files: WorldFiles; settings: Obj; ask?: Ask }
  | { type: 'files'; version: string; files: WorldFiles }
  | ({ type: 'ask' } & Ask)
  | ({ type: 'looks'; version: string } & Looks)
  | { type: 'copied' }
  | { type: 'signs'; textures: Record<string, string> }
  | { type: 'templates'; version: string; is: Record<string, Template | null>; names?: string[] }
  | { type: 'pasted'; row: number; text: string }
  | RealMessage | { type: 'realLooks'; version: string; blocks: Record<string, Variants>; textures: Record<string, string> }
  | ({ type: 'settings' } & Obj);
export type ToExtension = { type: 'ready' } | { type: 'copy'; text: string } | { type: 'files' } | { type: 'signs'; version: string } | { type: 'looks'; version: string; blocks: Block[] } | { type: 'arrowPack' | 'arrowPrompt'; version: string } | { type: 'paste'; row: number } | { type: 'templates'; version: string; ids: string[] }
  | ({ type: 'realAsk' } & RealAsk) | { type: 'realLooks'; version: string; blocks: string[] } | { type: 'realAgree' | 'realRetry' | 'realRest' | 'openSave' | 'closeSave' };
