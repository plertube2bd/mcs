/** The workers of a page, which make parts of worlds for all of its pictures: as many at once as the computer has processors for. */
import type { WorldSpec } from './build.ts';
import { Maker, type Made, type Work } from './make.ts';
import { Plan } from './plan.ts';
import SOURCE from './worker.ts?worker';

/** Something to be made: where it is, for those beside each other to be made by the same worker. */
export interface Job { key: string; x: number; z: number; work: Work }
/** So long a world is made before the next one, when it changes all the time: without it nothing would ever be seen. */
const AWHILE = 150;
export interface Client {
  /** What is missing, the most wanted first. */
  todo(): Job[];
  /** `rev`: of which world it is: the newer, the higher. */
  take(key: string, made: Made, rev: number): void;
}
interface Hand { worker?: Worker; busy: number; asked: Set<string> }
class Crew {
  private readonly hands: Hand[] = [];
  private readonly clients: { client: Client; rev: number; spec?: WorldSpec; plan: Plan; next?: WorldSpec; since: number }[] = [];
  private readonly own = new Maker();
  private waiting = false;
  /** Joins the pictures that have something made; `world`: what it is made from, from then on; `ask`: there may be something to do. */
  join(client: Client) {
    const id = this.clients.push({ client, rev: 0, plan: new Plan(), since: -1e9 }) - 1, me = this.clients[id];
    return {
      get rev() { return me.rev; },
      world: (spec: WorldSpec, atOnce = false) => { me.next = spec; if (atOnce) me.since = -1e9; this.start(); this.turn(id); this.ask(); },
      ask: () => this.ask(),
    };
  }
  /** Goes on to the next world of a picture, when the one before is done or had its time. */
  private turn(id: number) {
    const me = this.clients[id], left = AWHILE - (performance.now() - me.since);
    if (!me.next) return;
    if (me.spec && left > 0 && me.client.todo().length) { setTimeout(() => { this.turn(id); this.ask(); }, left); return; }
    me.rev++;
    me.spec = me.next;
    me.next = undefined;
    me.since = performance.now();
    me.plan.clear();
    for (const h of this.hands) this.tell(h, id);
  }
  private tell(h: Hand, id: number) { const { rev, spec } = this.clients[id]; if (h.worker) h.worker.postMessage({ client: id, rev, spec }); else if (spec) this.own.world(id, rev, spec); }
  private start() {
    if (this.hands.length) return;
    const alone = () => { this.hands.length = 0; this.hands.push({ busy: 0, asked: new Set() }); this.clients.forEach((c, id) => { if (c.spec) this.tell(this.hands[0], id); }); this.ask(); };
    try {
      const url = URL.createObjectURL(new Blob([SOURCE], { type: 'text/javascript' })), many = Math.max(1, Math.min(10, (navigator.hardwareConcurrency || 4) - 2));
      for (let i = 0; i < many; i++) {
        const h: Hand = { worker: new Worker(url), busy: 0, asked: new Set() };
        h.worker!.onmessage = ({ data }) => { h.busy--; h.asked.delete(`${data.client} ${data.key}`); this.give(data.client, data.rev, data.key, data.made); this.ask(); };
        // Where there can be none, the page makes them itself, between other things.
        h.worker!.onerror = alone;
        this.hands.push(h);
      }
    } catch { alone(); }
  }
  private give(id: number, rev: number, key: string, made: Made | undefined) { const c = this.clients[id]; if (made) c.client.take(key, made, rev); if (c.next && !c.client.todo().length) this.turn(id); }
  private ask() {
    if (this.waiting) return;
    this.waiting = true;
    setTimeout(() => {
      this.waiting = false;
      const asked = new Set(this.hands.flatMap((h) => [...h.asked])), left = this.clients.map(({ client, spec }, id) => (spec ? client.todo().filter((j) => !asked.has(`${id} ${j.key}`)) : []));
      for (let round = 0; round < 2; round++) for (const [n, h] of this.hands.entries()) {
        if (h.busy > round) continue;
        const id = left.findIndex((l) => l.length), job = id < 0 ? undefined : this.clients[id].plan.next(n, left[id]);
        if (!job) return;
        left[id] = left[id].filter((j) => j !== job);
        const { rev } = this.clients[id], name = `${id} ${job.key}`;
        h.busy++;
        h.asked.add(name);
        if (h.worker) { h.worker.postMessage({ client: id, rev, key: job.key, work: job.work }); continue; }
        setTimeout(() => { const made = this.own.make(id, rev, job.work); h.busy--; h.asked.delete(name); this.give(id, rev, job.key, made); this.ask(); });
        return;
      }
    });
  }
}
export const crew = new Crew();
