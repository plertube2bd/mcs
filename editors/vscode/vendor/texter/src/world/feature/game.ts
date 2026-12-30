/** The features of the game; what several of them have is in the file once. */
import FEATURES from '../../../data/world/features.json';
import { isObj, type Obj, type Val } from '../../item/core/value.ts';
import type { Presets } from '../presets.ts';

export const game = (() => {
  const { parts, ...kinds } = FEATURES as unknown as { parts: Val[]; shapes: Presets; placed: Presets; states: Presets }, made: Val[] = [];
  const open = (v: Val): Val => (typeof v === 'string' && /^@\d+$/.test(v) ? (made[Number(v.slice(1))] ??= open(parts[Number(v.slice(1))])) : Array.isArray(v) ? v.map(open) : isObj(v) ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, open(x as Val)])) as Obj : v);
  return Object.fromEntries(Object.entries(kinds).map(([k, all]) => [k, Object.fromEntries(Object.entries(all).map(([n, l]) => [n, l.map(({ s, json }) => ({ s, json: json && (open(json) as Obj) }))]))])) as typeof kinds;
})();
