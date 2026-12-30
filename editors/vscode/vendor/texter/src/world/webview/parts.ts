/** Parts of a file that are edited in a tab of another editor, such as a noise in NoisER: what is changed there is here at once, and the other way round. */
import { get, set, type Obj, type Path, type Val } from '../../item/core/value.ts';
import type { Shell } from './shell.ts';

interface Tab { id: string; path: Path; name: string; /** What the tab was told last, or told by itself. */ known: string }
export class Parts {
  private readonly tabs: Tab[] = [];
  /** `base`: where the file begins in the draft. `redraw`: whether the page is drawn anew when a part was changed in its tab. */
  constructor(private readonly shell: () => Shell, private readonly base: () => Path = () => [], private readonly redraw = false) {}
  private at(path: Path) { return get(this.shell().draft, path) as Val | undefined; }
  open(path: Path, name: string, editor: 'noises' | 'worldPredicates' | 'features' | 'biomeSources', root?: 'block' | 'rule' | 'feature' | 'placed' | 'biomeSource') {
    const there = this.tabs.find((t) => JSON.stringify(t.path) === JSON.stringify(path)), json = this.at(path);
    if (there) { this.shell().send({ type: 'showPart', id: there.id }); return; }
    if (json === undefined) return;
    const t: Tab = { id: Math.random().toString(36).slice(2), path, name, known: JSON.stringify(json) };
    this.tabs.push(t);
    this.shell().send({ type: 'openPart', id: t.id, path: path.slice(this.base().length), name, json, editor, ...(root ? { root } : {}) });
  }
  /** To be called after each change: the tabs have what is changed here, and those of what is gone are closed. */
  tell() {
    for (const t of [...this.tabs]) {
      const json = this.at(t.path), now = JSON.stringify(json);
      if (now === t.known) continue;
      if (json === undefined) { this.tabs.splice(this.tabs.indexOf(t), 1); this.shell().send({ type: 'partGone', id: t.id }); continue; }
      t.known = now;
      this.shell().send({ type: 'partIs', id: t.id, path: t.path.slice(this.base().length), name: t.name, json });
    }
  }
  /** Entries of a list go to other places, or away: their tabs go with them. To be called before the change. */
  moved(list: Path, to: (i: number) => number | undefined) {
    for (const t of [...this.tabs]) {
      const i = t.path[list.length];
      if (typeof i !== 'number' || !list.every((k, n) => k === t.path[n])) continue;
      const n = to(i);
      if (n === undefined) { this.tabs.splice(this.tabs.indexOf(t), 1); this.shell().send({ type: 'partGone', id: t.id }); } else if (n !== i) {
        t.path = [...list, n, ...t.path.slice(list.length + 1)];
        this.shell().send({ type: 'partIs', id: t.id, path: t.path.slice(this.base().length), name: t.name, same: true });
      }
    }
  }
  /** Whether a message was about one of these tabs. */
  receive(m: { type: string; id?: unknown; json?: unknown }): boolean {
    const t = this.tabs.find((x) => x.id === m.id);
    if (!t) return false;
    if (m.type === 'partClosed') { this.tabs.splice(this.tabs.indexOf(t), 1); return true; }
    if (m.type !== 'partJson') return false;
    t.known = JSON.stringify(m.json);
    if (JSON.stringify(this.at(t.path)) !== t.known) this.shell().change(set(this.shell().draft, t.path, m.json as Val) as Obj, this.redraw, 'part ' + t.id);
    return true;
  }
}
