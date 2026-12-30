/** Where one stands and looks in the game, and here. Nothing of the page here. */
import type { Turn } from '../webview/turn.ts';

const RAD = Math.PI / 180;
/** As F3 tells it: 0 is south, 90 west; up is less than 0. */
export const turnOf = (yaw: number, pitch: number): Turn => ({ yaw: (yaw + 180) * RAD, pitch: pitch * RAD });
export const gameOf = (t: Turn): [number, number] => { const y = t.yaw / RAD - 180; return [y - Math.floor((y + 180) / 360) * 360, t.pitch / RAD]; };
/** Where one stands and looks, from what F3+C copies, or from numbers alone: x y z, and yaw and pitch if they are there. */
export function placeIn(text: string): { x: number; y: number; z: number; yaw?: number; pitch?: number; dimension?: string } | undefined {
  const dimension = /\bin ([a-z0-9_.-]+:[a-z0-9_./-]+)/.exec(text)?.[1], n = (text.replace(/^.*@s/s, '').match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number);
  if (n.length < 3 || n.slice(0, 3).some((v) => Math.abs(v) > 3e7)) return undefined;
  return { x: n[0], y: n[1], z: n[2], ...(n.length >= 5 ? { yaw: n[3], pitch: Math.max(-90, Math.min(90, n[4])) } : {}), ...(dimension ? { dimension } : {}) };
}
