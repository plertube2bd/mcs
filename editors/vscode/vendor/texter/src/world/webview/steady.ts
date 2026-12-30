/**
 * Makes one picture after the other, some milliseconds at a time. While one is made, a newer one waits for it: so there
 * is always one soon, however fast something changes. `make`: begins one of how things are now, and gives what shows it;
 * `moved`: moves the picture that is there to where one is now, when the next is not there at once.
 */
export function steady(make: () => Generator<void, () => void>, moved: () => void): { next(): void; stop(): void } {
  let work: Generator<void, () => void> | undefined, again = false;
  const begin = () => { again = false; work = make(); go(work); if (work) moved(); };
  const go = (mine: Generator<void, () => void>) => {
    if (mine !== work) return;
    const start = performance.now();
    do { const r = mine.next(); if (r.done) { work = undefined; r.value(); if (again) requestAnimationFrame(() => { if (again && !work) begin(); }); return; } } while (performance.now() - start < 12);
    setTimeout(() => go(mine));
  };
  return { next() { if (work) { again = true; moved(); } else begin(); }, stop() { work = undefined; again = false; } };
}
