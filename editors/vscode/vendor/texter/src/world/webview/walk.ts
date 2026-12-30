/** The previews of WorldER are moved with the keys too: to the sides with A and D; W and S go up and down a picture, and in 3D ahead and back, where Space and Shift go up and down. */
import { speedNow } from './speed.ts';

const KEYS: Record<string, [number, number, number]> = { KeyA: [-1, 0, 0], KeyD: [1, 0, 0], KeyW: [0, 1, 0], KeyS: [0, -1, 0], Space: [0, 0, 1], ShiftLeft: [0, 0, -1], ShiftRight: [0, 0, -1] };
const held = new Set<string>();
let moved = -1e9;
/** Whether one goes on now, or did a moment ago: the last picture of it is still to come then. */
export const walking = () => performance.now() - moved < 200;
let kept = false;
/** While a coordinate is dragged nothing walks: Shift is for that then. */
export const keepStill = (is: boolean) => { kept = is; held.clear(); };
/** How much of the picture is passed in a second. */
const SPEED = 1.4;
/** How many times as fast a flat picture goes, as mcsTexter.2d.moveSpeed says. */
const pace = { flat: 1 };
export function paces(m: { moveSpeed2d?: unknown }) {
  const read = (v: unknown) => (typeof v === 'number' && v > 0 ? Math.min(20, Math.max(0.05, v)) : 1);
  pace.flat = read(m.moveSpeed2d);
}
/** Letters are written there, or choose something. */
const writes = (e: Element | null) => !!e && (e.matches('select, textarea') || (e instanceof HTMLElement && e.isContentEditable) || (e instanceof HTMLInputElement && !['checkbox', 'range'].includes(e.type)));
/** Space presses what is chosen there, but not in the preview, where it goes up. */
const pressed = (e: Element | null) => !!e && !!e.closest('button, input, summary, [tabindex]') && !e.closest('.noise-view');

/**
 * `solid`: whether the picture is in 3D. `move`: goes so far to the right, ahead (up in 2D) and up, in parts of the
 * picture; the places are whole blocks, so `whole` gives those of a way along x, y or z and keeps what is left of it for
 * the next time. `wide`: how many blocks the picture is in 3D, where one goes as fast as `speedNow` says.
 */
export function walk(solid: () => boolean, move: (right: number, ahead: number, up: number, whole: (way: number, axis: 0 | 1 | 2) => number) => void, wide: () => number) {
  const left = [0, 0, 0];
  let last = 0, going = false;
  const whole = (way: number, axis: 0 | 1 | 2) => { left[axis] += way; const n = Math.trunc(left[axis]); left[axis] -= n; return n; };
  function step(now: number) {
    if (!held.size) { going = false; return; }
    const by = ((solid() ? speedNow() / Math.max(1e-6, wide()) : SPEED * pace.flat) * Math.min(100, now - last)) / 1000;
    last = now;
    let right = 0, ahead = 0, up = 0;
    for (const k of held) { right += KEYS[k][0]; ahead += KEYS[k][1]; if (solid()) up += KEYS[k][2]; }
    const long = Math.hypot(right, ahead) || 1;
    if (right || ahead || up) moved = performance.now();
    if (right || ahead || up) move((right / long) * by, (ahead / long) * by, Math.sign(up) * by, whole);
    requestAnimationFrame(step);
  }
  // By where the keys are, so that they are the same while another alphabet is written.
  document.addEventListener('keydown', (e) => {
    if (kept) return;
    if (e.ctrlKey || e.metaKey || e.altKey) held.clear();
    if (!(e.code in KEYS) || e.ctrlKey || e.metaKey || e.altKey || writes(document.activeElement) || (KEYS[e.code][2] && !solid()) || (e.code === 'Space' && pressed(document.activeElement))) return;
    e.preventDefault();
    held.add(e.code);
    if (going) return;
    going = true;
    left.fill(0);
    last = performance.now();
    requestAnimationFrame(step);
  });
  document.addEventListener('keyup', (e) => held.delete(e.code));
  window.addEventListener('blur', () => held.clear());
  document.addEventListener('focusin', () => { if (writes(document.activeElement)) held.clear(); });
}
