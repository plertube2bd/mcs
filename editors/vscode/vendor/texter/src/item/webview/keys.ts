/** What keys and wheels are on this computer: a Mac has other ones. */
export const MAC = /Mac/.test(globalThis.navigator?.platform ?? '');
const WRITTEN = "input:not([type='checkbox'], [type='radio'], [type='range'], [type='color'], [type='button']), textarea, select, [contenteditable='true']";
const writes = (e: Event) => !!(e.target as Partial<Element> | null)?.closest?.(WRITTEN);
/** The key that removes what is chosen. The delete key of a Mac is a backspace, which in a field is for its text. */
export const isDelete = (e: KeyboardEvent, mac = MAC) => e.key === 'Delete' || (mac && e.key === 'Backspace' && !writes(e));

/** How far a wheel was turned: 1 for a notch towards oneself. Of a touchpad, which tells of many small ways, parts of that. */
export function turns(e: Pick<WheelEvent, 'deltaY' | 'deltaMode' | 'ctrlKey'>): number {
  if (e.deltaMode || Math.abs(e.deltaY) >= 50) return Math.sign(e.deltaY);
  // Two fingers that go apart are a turned wheel with Ctrl, in smaller steps.
  return e.deltaY / (e.ctrlKey ? 12 : 60);
}
/** For what goes in whole steps: small ways are put together until they are one. */
export function stepper() {
  let sum = 0, last = 0;
  return (e: WheelEvent): number => {
    const by = turns(e), now = e.timeStamp;
    if (now - last > 400 || by * sum < 0) sum = 0;
    last = now;
    sum += by;
    const whole = Math.trunc(sum + Math.sign(sum) * 1e-9);
    sum -= whole;
    return whole || 0;
  };
}

/** Whether Space is held while the mouse is over a picture: dragged, it is moved then, as with the wheel pressed. A touchpad has no wheel to press. */
export function spaceOver(el: HTMLElement, changed: (held: boolean) => void): () => boolean {
  let over = false, held = false;
  const set = (v: boolean) => { if (v !== held) { held = v; changed(v); } };
  el.addEventListener('pointerenter', () => { over = true; });
  el.addEventListener('pointerleave', () => { over = false; });
  document.addEventListener('keydown', (e) => { if (e.code !== 'Space' || e.ctrlKey || e.metaKey || e.altKey || writes(e) || !(over || held)) return; e.preventDefault(); e.stopPropagation(); set(true); }, true);
  document.addEventListener('keyup', (e) => { if (e.code !== 'Space' || !held) return; e.preventDefault(); set(false); }, true);
  window.addEventListener('blur', () => set(false));
  return () => held;
}
