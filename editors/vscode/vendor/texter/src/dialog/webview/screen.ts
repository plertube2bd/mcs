/** The screen of the game with a dialog on it, drawn on a canvas; what the mouse does there is told to the page. */
import { stepper } from '../../item/webview/keys.ts';
import type { Look, Span } from '../../item/core/look.ts';
import { canvas, ctx2d, GUI, image, line, type Measured, nineSlice, show, SIZE, tooltip, typeface } from '../../item/webview/look.ts';
import type { TextureData } from '../../item/webview/protocol.ts';
import { type Box, hit, layout, type Line, type Measure, type Screen, type Value, wrap } from '../layout.ts';
import type { Picture } from '../protocol.ts';

type Ctx = CanvasRenderingContext2D;
const gui = (p: string) => `assets/minecraft/textures/gui/${p}.png`;
const sprite = (p: string) => gui('sprites/' + p);

/** Sky, hills and grass out of focus, as the world behind a screen of the game. */
function world(w: number, h: number): HTMLCanvasElement {
  const c = canvas(w, h), x = c.getContext('2d')!;
  const sky = x.createLinearGradient(0, 0, 0, h * 0.6);
  sky.addColorStop(0, '#5f86bd'); sky.addColorStop(1, '#a9c4de');
  x.fillStyle = sky; x.fillRect(0, 0, w, h);
  x.filter = `blur(${Math.round(h / 45)}px)`;
  const hills = (top: number, high: number, color: string, waves: number) => {
    x.fillStyle = color;
    x.beginPath(); x.moveTo(-20, h + 20);
    for (let i = -20; i <= w + 20; i += 8) x.lineTo(i, h * top + Math.sin(i / w * waves) * h * high + Math.sin(i / w * waves * 2.7 + 1) * h * high * 0.4);
    x.lineTo(w + 20, h + 20); x.fill();
  };
  hills(0.44, 0.05, '#6f7f76', 5); hills(0.5, 0.03, '#5d7a3a', 8); hills(0.62, 0.03, '#6c8a3d', 4); hills(0.8, 0.04, '#5f7d35', 6);
  for (const [at, size] of [[0.14, 0.2], [0.33, 0.13], [0.72, 0.16], [0.9, 0.24]]) {
    x.fillStyle = '#4b3a25'; x.fillRect(w * at - h * size * 0.06, h * (0.6 - size * 0.3), h * size * 0.12, h * size * 0.75);
    x.fillStyle = '#3f5c25'; x.beginPath(); x.ellipse(w * at, h * (0.58 - size * 0.4), h * size * 0.65, h * size * 0.4, 0, 0, 7); x.fill();
  }
  x.filter = 'none';
  return c;
}

export interface ScreenHost {
  /** The dialog is tried out: its buttons and inputs work. */
  playing(): boolean;
  /** The part of the page that is chosen. */
  chosen(): string | undefined;
  /** A click on a box; while it is tried out with where in it, from 0 to 1. */
  click(box: Box | undefined, at: number, done: boolean): void;
  scrolled(): void;
}

export class GameScreen {
  readonly el = canvas(1, 1);
  /** Where a field can be typed in, over the canvas. */
  readonly dom = document.createElement('div');
  private textures: Record<string, TextureData> = {};
  private loaded = new Map<string, HTMLImageElement>();
  private letters: ((ch: string) => Measured) | undefined;
  private picture: Picture | undefined;
  private items = new Map<number, HTMLCanvasElement>();
  private tips = new Map<number, HTMLCanvasElement>();
  private back: HTMLCanvasElement | undefined;
  private screen: Screen | undefined;
  private mouse: { x: number; y: number } | undefined;
  private scroll = 0;
  private held: Box | undefined;
  private busy = false;
  values: (Value | undefined)[] = [];
  size: [number, number] = [480, 270];

  constructor(private readonly host: ScreenHost) {
    this.dom.className = 'screen';
    this.el.className = 'screen-canvas';
    this.el.setAttribute('role', 'img');
    this.dom.append(this.el);
    new ResizeObserver(() => this.draw()).observe(this.dom);
    this.el.addEventListener('mousemove', (e) => { this.mouse = this.at(e); if (this.held) this.press(false); this.draw(); });
    this.el.addEventListener('mouseleave', () => { this.mouse = undefined; this.draw(); });
    this.el.addEventListener('mousedown', (e) => {
      if (e.button !== 0) return;
      this.mouse = this.at(e);
      const box = this.screen && hit(this.screen, this.mouse.x, this.mouse.y);
      if (this.host.playing() && box?.kind === 'slider') { this.held = box; this.press(false); } else this.host.click(box, 0, true);
    });
    window.addEventListener('mouseup', () => { if (this.held) { this.press(true); this.held = undefined; this.draw(); } });
    const step = stepper();
    this.el.addEventListener('wheel', (e) => {
      if (!this.screen?.most) return;
      e.preventDefault();
      this.scroll = Math.min(this.screen.most, Math.max(0, this.screen.scroll + step(e) * 10));
      this.host.scrolled();
      this.draw();
    }, { passive: false });
  }

  known(): string[] { return Object.keys(this.textures); }
  get scene() { return this.picture?.scene; }
  /** A box on the page, in its pixels, to lay a field over it. */
  place(input: number) {
    const b = this.screen?.boxes.find((x) => x.input === input && x.kind === 'field');
    const k = this.el.clientWidth / this.size[0];
    return b && { x: b.x * k, y: b.y * k, w: b.w * k, h: b.h * k, k };
  }
  private at(e: MouseEvent) {
    const r = this.el.getBoundingClientRect();
    return { x: (e.clientX - r.left) / r.width * this.size[0], y: (e.clientY - r.top) / r.height * this.size[1] };
  }
  private press(done: boolean) {
    const b = this.held!;
    if (this.mouse) this.host.click(b, Math.min(1, Math.max(0, (this.mouse.x - b.x - 4) / (b.w - 8))), done);
  }

  async setPicture(p: Picture) {
    Object.assign(this.textures, p.textures);
    // Read before anything is drawn, so that the picture does not flicker.
    await Promise.all(Object.entries(p.textures).map(async ([k, t]) => { const i = await image(t); if (i) this.loaded.set(k, i); }));
    const letters = await typeface(p.font, this.textures, p.drawn === 'minecraft');
    const items = new Map<number, HTMLCanvasElement>(), tips = new Map<number, HTMLCanvasElement>();
    await Promise.all(Object.entries(p.looks).map(async ([i, l]: [string, Look | null]) => {
      if (!l) return;
      const c = canvas(SIZE, SIZE);
      await show(c, { ...l, glint: false }, this.textures);
      items.set(Number(i), c);
      if (!l.hidden) tips.set(Number(i), (await tooltip(l, this.textures, p.drawn === 'minecraft')).el);
    }));
    if (this.picture && this.picture.turn > p.turn) return;
    Object.assign(this, { picture: p, letters, items, tips });
    this.draw();
  }

  /** All that asks for it in one go is drawn once. */
  draw() {
    if (this.busy) return;
    this.busy = true;
    requestAnimationFrame(() => { this.busy = false; this.paint(); });
  }

  private paint() {
    const letters = this.letters, scene = this.picture?.scene;
    const [W, H] = this.size;
    const wide = this.dom.clientWidth;
    if (!letters || !scene || !wide) return;
    const measure: Measure = (ch, s) => { const m = letters(ch); return m.advance + (s.bold ? m.step ?? 1 : 0); };
    const s = this.screen = layout(scene, W, H, measure, this.values, this.scroll);
    // Whole pixels for each pixel of the game, scaled down to the page.
    const k = Math.min(6, Math.max(1, Math.ceil(wide * devicePixelRatio / W - 0.05)));
    if (this.el.width !== W * k || this.el.height !== H * k) { this.el.width = W * k; this.el.height = H * k; this.back = undefined; }
    const x = ctx2d(this.el);
    x.setTransform(1, 0, 0, 1, 0, 0);
    this.back ??= world(this.el.width, this.el.height);
    x.drawImage(this.back, 0, 0);
    // The helpers draw with GUI pixels for one of the game.
    x.setTransform(k / GUI, 0, 0, k / GUI, 0, 0);
    x.imageSmoothingEnabled = false;
    const dark = this.loaded.get(gui('inworld_menu_background'));
    if (dark) for (let i = 0; i < W; i += 32) for (let j = 0; j < H; j += 32) x.drawImage(dark, i * GUI, j * GUI, 32 * GUI, 32 * GUI);
    const over = this.mouse && !this.held ? hit(s, this.mouse.x, this.mouse.y) : this.held;
    const clip = (f: () => void) => { x.save(); x.beginPath(); x.rect(s.view.x * GUI, s.view.y * GUI, s.view.w * GUI, s.view.h * GUI); x.clip(); f(); x.restore(); };
    for (const b of s.boxes) if (!b.inside) this.box(x, b, over, letters, measure);
    clip(() => { for (const b of s.boxes) if (b.inside && b.y < s.view.y + s.view.h && b.y + b.h > s.view.y) this.box(x, b, over, letters, measure); });
    if (s.most) {
      const { view: v } = s, left = v.x + v.w - 6, high = Math.min(v.h - 8, Math.max(32, Math.trunc(v.h * v.h / s.content)));
      this.sprite(x, 'widget/scroller_background', left, v.y, 6, v.h);
      this.sprite(x, 'widget/scroller', left, v.y + Math.trunc(s.scroll * (v.h - high) / s.most), 6, high);
    }
    // What is chosen in the list, as in the editor.
    const chosen = this.host.playing() ? undefined : this.host.chosen();
    const marked = s.boxes.filter((b) => b.path && JSON.stringify(b.path) === chosen);
    if (marked.length) {
      const [l, t, r, u] = [Math.min(...marked.map((b) => b.x)), Math.min(...marked.map((b) => b.y)), Math.max(...marked.map((b) => b.x + b.w)), Math.max(...marked.map((b) => b.y + b.h))];
      const frame = () => { x.strokeStyle = '#6cb2ff'; x.lineWidth = GUI; x.strokeRect((l - 1.5) * GUI, (t - 1.5) * GUI, (Math.max(r - l, 4) + 3) * GUI, (u - t + 3) * GUI); };
      frame();
    }
    this.tip(x, over, letters, measure);
    const works = this.host.playing() ? over && ['button', 'checkbox', 'slider', 'field'].includes(over.kind) : over?.path?.length;
    this.el.style.cursor = over?.kind === 'field' && this.host.playing() ? 'text' : works ? 'pointer' : 'default';
  }

  private sprite(x: Ctx, name: string, left: number, top: number, w: number, h: number) {
    const p = sprite(name), img = this.loaded.get(p), t = this.textures[p];
    if (!img || !t) {
      // Without the game: a plain box in its place.
      x.fillStyle = name.includes('text_field') ? '#000' : '#6b6b6b'; x.fillRect(left * GUI, top * GUI, w * GUI, h * GUI);
      x.strokeStyle = name.includes('highlighted') ? '#fff' : '#a0a0a0'; x.lineWidth = GUI; x.strokeRect((left + 0.5) * GUI, (top + 0.5) * GUI, (w - 1) * GUI, (h - 1) * GUI);
      return;
    }
    x.save();
    x.translate(left * GUI, top * GUI);
    if (t.scaling?.border !== undefined) nineSlice(x, img, t, w, h); else x.drawImage(img, 0, 0, w * GUI, h * GUI);
    x.restore();
  }
  private write(x: Ctx, letters: (ch: string) => Measured, spans: Span[], left: number, top: number, color?: string) {
    const colored = color ? spans.map((s) => ({ ...s, color: s.color ?? color })) : spans;
    line(x, letters, colored, left, top, true);
    line(x, letters, colored, left, top, false);
  }
  /** The text of a button: in its middle, or cut at its sides when it is longer (the game moves it to and fro). */
  private label(x: Ctx, letters: (ch: string) => Measured, l: Line, b: Box) {
    x.save();
    x.beginPath(); x.rect((b.x + 2) * GUI, b.y * GUI, (b.w - 4) * GUI, b.h * GUI); x.clip();
    this.write(x, letters, l.spans, l.width > b.w - 4 ? b.x + 2 : b.x + Math.trunc((b.w - l.width) / 2), b.y + Math.trunc((b.h - 9) / 2) + 1);
    x.restore();
  }

  private box(x: Ctx, b: Box, over: Box | undefined, letters: (ch: string) => Measured, measure: Measure) {
    const lit = over !== undefined && over.kind === b.kind && over.x === b.x && over.y === b.y ? '_highlighted' : '';
    switch (b.kind) {
      case 'text':
        b.lines.forEach((l, i) => this.write(x, letters, l.spans, b.center ? b.x + Math.trunc(b.w / 2) - Math.trunc(l.width / 2) : b.x, b.y + (b.center ? 4 : 0) + i * 9));
        break;
      case 'warning': this.sprite(x, 'dialog/warning_button' + lit, b.x, b.y, 20, 20); break;
      case 'button': this.sprite(x, 'widget/button' + lit, b.x, b.y, b.w, b.h); this.label(x, letters, b.label, b); break;
      case 'checkbox':
        this.sprite(x, (b.on ? 'widget/checkbox_selected' : 'widget/checkbox') + lit, b.x, b.y, 17, 17);
        this.write(x, letters, b.label.spans, b.x + 21, b.y + 4, '#E0E0E0');
        break;
      case 'slider':
        this.sprite(x, 'widget/slider' + lit, b.x, b.y, b.w, 20);
        this.sprite(x, 'widget/slider_handle' + lit, b.x + Math.trunc(b.at * (b.w - 8)), b.y, 8, 20);
        this.label(x, letters, b.label, b);
        break;
      case 'field': {
        this.sprite(x, 'widget/text_field' + lit, b.x, b.y, b.w, b.h);
        x.save();
        x.beginPath(); x.rect((b.x + 1) * GUI, (b.y + 1) * GUI, (b.w - 2) * GUI, (b.h - 2) * GUI); x.clip();
        if (b.lines) b.lines.forEach((l, i) => this.write(x, letters, l.spans, b.x + 4, b.y + 4 + i * 9, '#E0E0E0'));
        else this.write(x, letters, [{ text: b.text }], b.x + 4, b.y + Math.trunc((b.h - 8) / 2), '#E0E0E0');
        x.restore();
        if (b.count) { const [l] = wrap([{ text: b.count }], 1e6, measure); this.write(x, letters, l.spans, b.x + b.w - l.width, b.y + b.h + 4, '#A0A0A0'); }
        break;
      }
      case 'item': {
        const part = this.picture?.scene.body[b.body], c = this.items.get(b.body);
        if (part?.kind !== 'item') break;
        // The game draws an item 16 pixels large whatever the size of its place.
        if (c) x.drawImage(c, b.x * GUI, b.y * GUI, 16 * GUI, 16 * GUI);
        if (part.decorations && part.item.count !== 1) {
          const [l] = wrap([{ text: String(part.item.count) }], 1e6, measure);
          this.write(x, letters, l.spans, b.x + 17 - l.width, b.y + 9);
        }
        if (part.decorations) {
          const { damage, max_damage: most } = Object.fromEntries(Object.entries(part.item.components).map(([k, v]) => [k.replace(/^minecraft:/, ''), v])) as { damage?: number; max_damage?: number };
          if (typeof damage === 'number' && damage > 0 && typeof most === 'number' && most > 0) {
            const left = Math.max(0, 1 - damage / most);
            x.fillStyle = '#000'; x.fillRect((b.x + 2) * GUI, (b.y + 13) * GUI, 13 * GUI, 2 * GUI);
            x.fillStyle = `hsl(${left * 120} 100% 50%)`; x.fillRect((b.x + 2) * GUI, (b.y + 13) * GUI, Math.round(13 * left) * GUI, GUI);
          }
        }
      }
    }
  }

  /** The tooltip of what the mouse is over: of a button as wide as 170 pixels, of an item its own. */
  private tip(x: Ctx, over: Box | undefined, letters: (ch: string) => Measured, measure: Measure) {
    if (!over || !this.mouse || this.held) return;
    const [W, H] = this.size;
    const beside = (w: number, h: number) => ({ left: this.mouse!.x + 12 + w + 4 > W ? Math.max(4, this.mouse!.x - 16 - w) : this.mouse!.x + 12, top: Math.max(4, Math.min(this.mouse!.y - 12, H - h - 4)) });
    if (over.kind === 'item') {
      const part = this.picture?.scene.body[over.body], c = this.tips.get(over.body);
      if (!c || part?.kind !== 'item' || !part.tooltip) return;
      const w = c.width / GUI - 24, h = c.height / GUI - 24, { left, top } = beside(w, h);
      x.drawImage(c, Math.round(left - 12) * GUI, Math.round(top - 12) * GUI);
      return;
    }
    if (!over.tip?.length) return;
    const lines = wrap(over.tip, 170, measure), w = Math.max(...lines.map((l) => l.width)), h = lines.length * 10 - 2;
    const at = beside(w, h), left = Math.round(at.left), top = Math.round(at.top);
    this.sprite(x, 'tooltip/background', left - 12, top - 12, w + 24, h + 24);
    this.sprite(x, 'tooltip/frame', left - 12, top - 12, w + 24, h + 24);
    lines.forEach((l, i) => this.write(x, letters, l.spans, left, top + i * 10));
  }

  /** Scrolls to a part, when it is out of sight. */
  reveal(path: string) {
    const s = this.screen, b = s?.boxes.find((x) => x.inside && x.path && JSON.stringify(x.path) === path);
    if (s && b && (b.y < s.view.y || b.y + b.h > s.view.y + s.view.h)) this.scroll = Math.max(0, s.scroll + b.y - s.view.y - 10);
    this.draw();
  }
}
