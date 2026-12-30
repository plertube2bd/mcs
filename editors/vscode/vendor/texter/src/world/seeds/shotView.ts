/** The screenshot in Coordinate ResolvER: it is read here, without another program, and shows what was read out of it. */
import { tr } from '../../item/core/i18n.ts';
import { h } from '../../item/webview/dom.ts';
import { icon } from '../webview/icons.ts';
import { at, upright, type Point, type ShotAsk, type ShotTold, type Texture } from './shot.ts';
import type { Side } from './turns.ts';

interface Host {
  worker(): Worker;
  /** What is looked for; `texture`: that of the game, when the resource pack is not in the picture. */
  wanted(): { block: string; side: Side; arrows: boolean; texture?: Texture };
  /** What was read is put down in place of what is there. `top`: 0 to 3 for north, east, south and west. */
  take(told: ShotTold, top: number | undefined): void;
}
/** Wider ones are made smaller: near blocks are large enough. */
const WIDEST = 2560, MOST = 64, TOPS = ['north', 'east', 'south', 'west'] as const;
export function shotView(host: Host) {
  const canvas = h('canvas', {}), stage = h('div', { class: 'turn-shot-stage' }, canvas), said = h('small', { class: 'hint' }), tools = h('div', { class: 'turn-tools' }), el = h('div', { class: 'turn-shot', hidden: true }, stage, said, tools), file = h('input', { type: 'file', accept: 'image/*', hidden: true });
  let picture: { image: ImageBitmap; data: ImageData } | undefined, told: ShotTold | undefined, corners: Point[] = [], top: number | undefined, worker: Worker | undefined, run = 0, busy = false, by = '', open = () => false;
  const note = (text: string, warn = false) => { said.textContent = text; said.classList.toggle('warn', warn); };
  const key = () => { const w = host.wanted(); return `${w.block} ${w.side} ${w.arrows}`; };
  function stop() { run++; busy = false; worker?.terminate(); worker = undefined; }
  function read(own?: Point[]) {
    if (!picture) return;
    stop();
    const w = host.wanted(), { data } = picture, now = run;
    by = key();
    if (!w.arrows && !own) { told = undefined; corners = []; note(tr('seed.shotCorners')); draw(); return; }
    busy = true; note(tr('seed.shotReading')); draw();
    worker = host.worker();
    worker.onerror = (e) => { stop(); note(e.message, true); draw(); };
    worker.onmessage = ({ data: m }: MessageEvent<{ run: number; told?: ShotTold; error?: string }>) => {
      if (m.run !== now || now !== run) return;
      stop();
      told = m.told;
      if (told) { corners = upright(told.corners); note(tr('seed.shotRead', told.cells.length) + (told.cells.length > MOST ? ` · ${tr('seed.shotBest', MOST)}` : '')); put(told); } else { if (!own) corners = []; note(m.error ?? (own ? tr('seed.shotAgain') : tr('seed.shotLost')), true); }
      draw();
    };
    const ask: ShotAsk = { rgba: data.data, wide: data.width, high: data.height, block: w.block, side: w.side, arrows: w.arrows, texture: w.texture, corners: own };
    worker.postMessage({ type: 'shot', run: now, ask });
  }
  /** It is what was read then, also when it is another block than the one that was chosen. */
  function put(is: ShotTold) { const w = host.wanted(); by = `${is.block} ${w.side} ${w.arrows}`; host.take(is, top); }
  async function load(f: Blob | null | undefined) {
    if (!f) return;
    let image: ImageBitmap;
    try { image = await createImageBitmap(f); } catch { el.hidden = false; note(tr('seed.shotBad'), true); return; }
    const small = Math.min(1, WIDEST / image.width), c = h('canvas', { width: Math.round(image.width * small), height: Math.round(image.height * small) }), g = c.getContext('2d', { willReadFrequently: true })!;
    g.drawImage(image, 0, 0, c.width, c.height);
    picture = { image, data: g.getImageData(0, 0, c.width, c.height) };
    el.hidden = false; told = top = undefined; corners = []; canvas.width = c.width; canvas.height = c.height;
    stage.style.aspectRatio = `${c.width} / ${c.height}`;
    read();
  }
  function close() { stop(); picture = told = undefined; corners = []; el.hidden = true; }
  /** The four places in the order in which they go around. */
  const around = (all: readonly Point[]): Point[] => { const x = all.reduce((n, p) => n + p[0], 0) / 4, y = all.reduce((n, p) => n + p[1], 0) / 4; return upright([...all].sort((a, b) => Math.atan2(a[1] - y, a[0] - x) - Math.atan2(b[1] - y, b[0] - x))); };
  const placeIn = (e: PointerEvent): Point => { const r = canvas.getBoundingClientRect(); return [Math.max(0, Math.min(canvas.width, ((e.clientX - r.left) / r.width) * canvas.width)), Math.max(0, Math.min(canvas.height, ((e.clientY - r.top) / r.height) * canvas.height))]; };
  function draw() {
    if (!picture) return;
    const g = canvas.getContext('2d')!, thin = canvas.width / 640;
    g.drawImage(picture.image, 0, 0, canvas.width, canvas.height);
    if (told) {
      const l = told.lens;
      g.lineJoin = 'round';
      told.cells.forEach((c, n) => {
        const p = (x: number, y: number) => at(l, c.column + 0.5 + x, c.row + 0.5 + y), way = [[0, -1], [1, 0], [0, 1], [-1, 0]][c.look % 4], used = n < MOST;
        const path = (all: [number, number][], shut: boolean) => { g.beginPath(); all.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); if (shut) g.closePath(); };
        path([p(-0.47, -0.47), p(0.47, -0.47), p(0.47, 0.47), p(-0.47, 0.47)], true);
        g.strokeStyle = used ? '#ffd54a' : 'rgb(255 255 255 / 0.45)'; g.lineWidth = used ? 1.6 * thin : thin; g.stroke();
        if (!used) return;
        const [x, y] = way, tip = p(x * 0.3, y * 0.3);
        path([p(-x * 0.3, -y * 0.3), tip], false); g.lineWidth = 4 * thin; g.strokeStyle = '#000a'; g.stroke(); g.lineWidth = 2 * thin; g.strokeStyle = '#4ad5ff'; g.stroke();
        path([p(x * 0.08 - y * 0.18, y * 0.08 + x * 0.18), tip, p(x * 0.08 + y * 0.18, y * 0.08 - x * 0.18)], false); g.stroke();
      });
    }
    for (const x of stage.querySelectorAll('.turn-corner')) x.remove();
    if (corners.length === 4) { g.beginPath(); corners.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath(); g.strokeStyle = '#ff5c5c'; g.lineWidth = 2 * thin; g.stroke(); }
    if (!busy) corners.forEach((c, i) => {
      const dot = h('button', { type: 'button', class: 'turn-corner', title: tr('seed.shotCorner'), 'aria-label': tr('seed.shotCorner') });
      dot.style.left = `${(c[0] / canvas.width) * 100}%`; dot.style.top = `${(c[1] / canvas.height) * 100}%`;
      dot.onpointerdown = (e) => { e.preventDefault(); e.stopPropagation(); dot.setPointerCapture(e.pointerId); };
      dot.onpointermove = (e) => { if (!dot.hasPointerCapture(e.pointerId)) return; corners[i] = placeIn(e); dot.style.left = `${(corners[i][0] / canvas.width) * 100}%`; dot.style.top = `${(corners[i][1] / canvas.height) * 100}%`; };
      dot.onpointerup = () => { if (corners.length === 4) read(around(corners)); else draw(); };
      stage.append(dot);
    });
    const { side } = host.wanted(), ground = side === 'up' || side === 'down', pick = h('select', { 'aria-label': tr('seed.shotTop'), onchange: () => { top = pick.value ? Number(pick.value) : undefined; if (told) put(told); } }, h('option', { value: '' }, tr('seed.shotTopLost')), ...TOPS.map((t, i) => h('option', { value: String(i) }, tr(`seed.side.${t}`))));
    pick.value = top === undefined ? '' : String(top);
    tools.replaceChildren(...(ground ? [h('label', { class: 'field-of', title: tr('seed.shotTopTip') }, tr('seed.shotTop'), pick)] : []), h('button', { type: 'button', class: 'icon danger', title: tr('seed.shotNone'), 'aria-label': tr('seed.shotNone'), onclick: close }, icon('trash')));
  }
  // Without corners, or when they were not found, one says where those of one block are.
  canvas.onpointerdown = (e) => { if (e.button || busy || !picture) return; if (corners.length === 4) return; corners.push(placeIn(e)); if (corners.length === 4) read(around(corners)); else draw(); };
  file.onchange = () => { void load(file.files?.[0]); file.value = ''; };
  document.addEventListener('paste', (e) => { if (!open()) return; const f = [...e.clipboardData?.files ?? []].find((x) => x.type.startsWith('image/')); if (f) { e.preventDefault(); void load(f); } });
  return {
    el, button: () => h('button', { type: 'button', class: 'secondary', title: tr('seed.turnShotTip'), onclick: () => file.click() }, tr('seed.shot')), file,
    /** Pictures can be dropped onto it, and pasted while it is seen. */
    on(target: HTMLElement) {
      open = () => target.offsetParent !== null;
      const has = (e: DragEvent) => [...e.dataTransfer?.items ?? []].some((x) => x.kind === 'file');
      target.addEventListener('dragover', (e) => { if (has(e)) { e.preventDefault(); target.classList.add('drop'); } });
      target.addEventListener('dragleave', (e) => { if (!target.contains(e.relatedTarget as Node | null)) target.classList.remove('drop'); });
      target.addEventListener('drop', (e) => { target.classList.remove('drop'); const f = [...e.dataTransfer?.files ?? []].find((x) => x.type.startsWith('image/')); if (f) { e.preventDefault(); void load(f); } });
    },
    /** Another block or side was chosen: it is read anew. */
    follow() { if (picture && !busy && by !== key()) read(); },
  };
}
