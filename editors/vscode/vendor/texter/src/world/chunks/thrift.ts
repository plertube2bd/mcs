/** How finely a picture is drawn on a slow computer: with fewer pixels while it cannot keep up, and with more again when it can. Nothing of the page here. */
const STEPS = [1, 0.8, 0.65, 0.5], MANY = 8;
/** So far one sees at the most, in chunks. */
export const NEAR_BY = 8;
export class Thrift {
  private step = 0;
  private sum = 0;
  private count = 0;
  private last = -1e9;
  /** So many pictures it went well since the last change. */
  private well = 0;
  /** Which part of the pixels there are, to each side. */
  get part() { return STEPS[this.step]; }
  /** A picture is drawn at a time, in ms: those that come right after each other tell how long one takes. */
  frame(now: number): void {
    const took = now - this.last;
    this.last = now;
    if (took <= 0 || took > 250) { this.sum = this.count = 0; return; }
    this.sum += took;
    if (++this.count < MANY) return;
    const each = this.sum / this.count;
    this.sum = this.count = 0;
    if (each > 30 && this.step < STEPS.length - 1) { this.step++; this.well = 0; } else if (each < 18 && this.step) { if (++this.well >= 12) { this.step--; this.well = 0; } } else this.well = 0;
  }
}
