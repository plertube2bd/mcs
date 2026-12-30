/** Places are whole blocks, and a picture that goes from one to the next would jump: so it glides to where one is. */
const SOFT = 45;
export class Glide {
  private at?: number[];
  private key = '';
  private last = 0;
  /** Where the picture is now on its way `to`, and whether it goes on. With another `key`, or from further than `far`, it is there at once. */
  step(to: number[], key: string, far: number, now = performance.now()): { at: number[]; going: boolean } {
    // After a rest, the first step is as long as any other.
    const passed = now - this.last > 100 ? 16 : now - this.last, from = this.at;
    this.last = now;
    if (!from || key !== this.key || from.length !== to.length || Math.hypot(...to.map((v, i) => v - from[i])) > far) { this.key = key; this.at = [...to]; return { at: [...to], going: false }; }
    const part = 1 - Math.exp(-passed / SOFT), at = to.map((v, i) => { const next = from[i] + (v - from[i]) * part; return Math.abs(v - next) < 0.01 ? v : next; });
    this.at = at;
    return { at: [...at], going: at.some((v, i) => v !== to[i]) };
  }
}
