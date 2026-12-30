/** Looks through seeds beside the page, on a processor of its own, until it is told to stop. */
import { Cracker, randomSeed, randomSeeds, type Plan } from './crack.ts';
import { countOf } from './nearly.ts';
import { tellShot, type ShotAsk, type ShotTold } from './shot.ts';
import { Finder, type Asked as Asked_ } from './turns.ts';
import { biomeShare, Search, type Filter, type Found, type SeedWorld } from './search.ts';

interface Asked { run: number; world: SeedWorld; filters: Filter[]; part: number; /** Only seeds that the game makes itself. */ random?: boolean }
/** `check`: only these seeds, those that were found before. `crack`: by the lower bits; those that fit are told, or looked at here when there are `many`. `lift`: all seeds with such lower bits, each processor its share. `near`: which of what is asked each of all seeds with such lower bits has. */
type Ask = (Asked & { type: 'check'; seeds: string[] }) | (Asked & { type: 'start'; from: string; step: number; /** Those that were looked at by themselves. */ skip: string[] }) | (Asked & { type: 'crack'; plan: Plan; parts: number; many: boolean; /** Whether it is told what those have that do not fit. */ keep?: boolean }) | (Asked & { type: 'odds' }) | { type: 'lift'; run: number; low: string } | (Asked & { type: 'near'; lows: string[]; parts: number; /** Only those are told that have all but so many, at first one, then two and so on. */ misses?: number }) | { type: 'stop' } | { type: 'shot'; run: number; ask: ShotAsk } | { type: 'places'; run: number; asked: Asked_; part: number; parts: number } | { type: 'biome'; key: string; world: SeedWorld; filter: Filter };
let run = 0, lift: ((low: string) => void) | undefined;
const post = (m: unknown) => (self as unknown as { postMessage(m: unknown): void }).postMessage(m);
self.onmessage = ({ data: m }: MessageEvent<Ask>) => {
  if (m.type === 'biome') { try { post({ key: m.key, share: biomeShare(m.world, m.filter) }); } catch { /* It is not counted then. */ } return; }
  if (m.type === 'stop') { run = 0; return; }
  if (m.type === 'shot') { let told: ShotTold | undefined, error: string | undefined; try { told = tellShot(m.ask); } catch (e) { error = String(e); } post({ run: m.run, told, error }); return; }
  if (m.type === 'places') {
    run = m.run;
    lift = undefined;
    let f: Finder;
    try { f = new Finder(m.asked, m.part, m.parts); } catch (e) { post({ run: m.run, done: 0, hits: [], error: String(e) }); return; }
    const next = () => { if (run !== m.run) return; const was = f.done, hits = f.run(100); post({ run: m.run, done: f.done - was, hits, over: f.over }); if (!f.over) setTimeout(next); };
    next();
    return;
  }
  if (m.type === 'lift') { if (m.run === run) lift?.(m.low); return; }
  run = m.run;
  lift = undefined;
  // It rests in between, for what it is told meanwhile.
  const again = (go: () => boolean) => { const next = () => { if (run !== m.run) return; try { if (go()) setTimeout(next); } catch (e) { post({ run: m.run, error: String(e) }); } }; next(); };
  let search: Search;
  try { search = new Search(m.world, m.filters); } catch (e) { post({ run: m.run, error: String(e) }); return; }
  if (m.type === 'odds') {
    const g = search.odds(600);
    again(() => { const until = performance.now() + 100; for (;;) { const r = g.next(); if (r.done) { post({ run: m.run, odds: r.value ?? 0 }); return false; } if (performance.now() > until) return true; } });
  } else if (m.type === 'check') {
    let n = 0;
    again(() => {
      const until = performance.now() + 120, found = [], others = [], from = n;
      while (n < m.seeds.length && performance.now() < until) { const seed = BigInt(m.seeds[n++]), f = search.check(seed); if (f) found.push(f); else { const o = search.other(seed); if (o) others.push(o); } }
      post({ run: m.run, part: m.part, tried: m.seeds.slice(from, n), found, others, done: n >= m.seeds.length });
      return n < m.seeds.length;
    });
  } else if (m.type === 'start') {
    const skip = m.skip.length ? new Set(m.skip.map(BigInt)) : undefined;
    let at = BigInt(m.from);
    again(() => { const r = search.run(at, m.step, 120, skip, m.random ? randomSeed : undefined); at = r.next; post({ run: m.run, part: m.part, next: String(at), checked: r.checked, tests: testsOf(search), found: r.found }); return true; });
  } else if (m.type === 'near' && m.misses) {
    let n = 0, k = m.part, misses = 1, is: ReturnType<Search['nearly']>;
    const all = m.filters.length;
    again(() => {
      const until = performance.now() + 120, some: [string, number][] = [], low = BigInt(m.lows[n]);
      let looked = 0;
      is ??= search.nearly(low, misses);
      for (; is && k < 65536 && performance.now() < until; k += m.parts) { const mask = is(BigInt(k)); looked++; if (mask && countOf(mask) === all - misses) some.push([String(BigInt.asIntN(64, low | (BigInt(k) << 48n))), mask]); }
      if (!is || k >= 65536) { k = m.part; is = undefined; if (++n >= m.lows.length) { n = 0; misses++; } }
      post({ run: m.run, some, looked, nearDone: misses > m.misses! });
      return misses <= m.misses!;
    });
  } else if (m.type === 'near') {
    let n = 0, k = m.part, is: ReturnType<Search['nearly']>;
    again(() => {
      const until = performance.now() + 120, masks: number[] = [], low = n, from = k;
      is ??= search.nearly(BigInt(m.lows[n]));
      for (; is && k < 65536 && performance.now() < until; k += m.parts) masks.push(is(BigInt(k)));
      if (!is || k >= 65536) { n++; k = m.part; is = undefined; }
      const all = Uint32Array.from(masks);
      post({ run: m.run, near: { low: m.lows[low], from, step: m.parts, masks: all }, nearDone: n >= m.lows.length });
      return n < m.lows.length;
    });
  } else crack(search, m, again);
};
/** How many were looked at since it was told. */
const testsOf = (s: Search) => { const n = s.tests; s.tests = 0; return n; };
function crack(search: Search, m: Extract<Ask, { type: 'crack' }>, again: (go: () => boolean) => void) {
  const cracker = new Cracker(m.plan, m.part, m.parts), waiting: Generator<Found | undefined>[] = [];
  let told = 0, over = false, sleeping = false;
  let some: [string, number][] = [];
  function* seedsOf(low: bigint): Generator<Found | undefined> {
    const is = search.above(low);
    if (!is) return;
    if (m.random) { for (const s of randomSeeds(low)) { const f = is(BigInt.asUintN(64, s) >> 48n); if (f) yield { ...f, likely: true }; else if (m.keep) { const n = search.nearly(low)?.(BigInt.asUintN(64, s) >> 48n); if (n !== undefined) some.push([String(s), n]); } } return; }
    // First those that the game makes itself, and short ones that are written.
    if (m.many || m.part === 0) for (const s of [...randomSeeds(low), low, BigInt.asIntN(64, low | (0xffffn << 48n))]) { const f = is(BigInt.asUintN(64, s) >> 48n); if (f) yield { ...f, likely: true }; if (f && m.many) return; }
    const [from, step, end] = m.many ? [1n, 1n, 400n] : [BigInt(m.part), BigInt(m.parts), 65536n];
    for (let k = from; k < end; k += step) { const f = is(k); yield f; if (f && m.many) return; }
  }
  const go = (): boolean => {
    const until = performance.now() + 120, found: Found[] = [];
    let lifted = 0, lows: bigint[] = [];
    const first = performance.now();
    while (waiting.length && performance.now() < until) { const r = waiting[0].next(); if (r.done) { waiting.shift(); lifted++; } else if (r.value) found.push(r.value); }
    const then = performance.now();
    if (!waiting.length && !cracker.over && performance.now() < until) { lows = cracker.run(until - performance.now()); if (m.many) { waiting.push(...lows.map(seedsOf)); lows = []; } }
    const ends = !over && cracker.over && !(m.many && waiting.length);
    if (ends) over = true;
    post({ run: m.run, part: m.part, cracked: cracker.done - told, took: [performance.now() - then, then - first], found, tests: testsOf(search), lifted: m.many ? 0 : lifted, seen: m.many ? lifted : 0, lows: lows.filter((l) => search.above(l)).map(String), ends, some });
    some = [];
    told = cracker.done;
    return !(sleeping = over && !waiting.length);
  };
  lift = (low) => { waiting.push(seedsOf(BigInt(low))); if (sleeping) { sleeping = false; again(go); } };
  again(go);
}
