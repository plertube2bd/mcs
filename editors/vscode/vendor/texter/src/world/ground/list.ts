/** The rules of the ground as a list that is read from above: if …, then a block, or the rules within. A capsule opens what it says. */
import { isDelete } from '../../item/webview/keys.ts';
import { idButton, tagButton } from '../../item/webview/form.ts';
import { tr } from '../../item/core/i18n.ts';
import { compareVersions, full, short } from '../../item/core/data.ts';
import { clone, get, isObj, num, set, type Obj, type Path, type Val } from '../../item/core/value.ts';
import { combo, h } from '../../item/webview/dom.ts';
import { nameOf } from '../density/core.ts';
import { icon } from '../webview/icons.ts';
import { number } from '../webview/slider.ts';
import { named, type Shell } from '../webview/shell.ts';
import { colorOf } from './colors.ts';
import { blockOf, CONDITIONS, countOf, kindOf, make, move, rowOf, RULES, textOf, type Row } from './rules.ts';

type Source = 'rules' | 'conditions';
interface Host {
  shell(): Shell;
  button(cls: string, title: string, onclick: (e: MouseEvent) => void, ...content: (Node | string)[]): HTMLButtonElement;
  put(path: Path, value: Val | undefined, redraw?: boolean, hold?: string): void;
  redraw(): void;
  blockField(path: Path, value: Val | undefined): HTMLElement;
  /** The rule whose blocks are brought out, and to do so with another. */
  lit(): Path | undefined; light(path: Path): void;
  /** The way to the function of an ID. */
  editFunction(path: Path, id: string): HTMLElement | undefined;
  /** The way to a noise in NoisER. */
  editNoise(id: string): HTMLElement | undefined;
  /** Whether a file is in the workspace, and what a rule or a condition of an ID is. */
  known(kind: Source, id: string): boolean; contents(kind: Source, id: string): Val | undefined;
  /** Whether the rule or the condition is the whole file, which cannot be an ID. */
  whole(): boolean;
}
const key = (p: Path) => JSON.stringify(p);

export function ruleList(host: Host) {
  const { button, put } = host, shell = () => host.shell(), at = (p: Path) => get(shell().draft, p) as Val | undefined, since = (v: string) => compareVersions(shell().version, v) >= 0;
  let root = 'surface_rule', dragged: Path | undefined;
  /** Those that were opened or closed; the others are open as far as there is room for them. */
  const folds = new Map<string, boolean>();
  /** What a capsule opened: a condition or what a rule does, by its path. */
  let open: { path: Path; condition: boolean } | undefined;
  const box = h('div', { class: 'capsule-box rule-box', role: 'dialog', hidden: true }), menu = h('div', { class: 'kind-picker', hidden: true });

  // ---- changes ---------------------------------------------------------------------------------------------

  const listOf = (p: Path) => { const v = at(p); return Array.isArray(v) ? v : []; };
  /** Folds and what is open are told by paths, which mean something else after a rule went or moved. */
  function change(next: Obj) { close(); folds.clear(); shell().change(next); }
  function remove(path: Path) {
    if (path.length === 1) { change(set(shell().draft, path, make('sequence', shell().version)) as Obj); return; }
    const home = path.slice(0, -1), i = path.at(-1) as number;
    change(set(shell().draft, home, listOf(home).filter((_, j) => j !== i)) as Obj);
  }
  function add(list: Path, value: Val) {
    // A rule alone makes room for others.
    if (!Array.isArray(at(list))) { change(set(shell().draft, [root], { ...make('sequence', shell().version) as Obj, sequence: [...(at([root]) === undefined ? [] : [at([root])!]), value] }) as Obj); return; }
    put(list, [...listOf(list), value]);
    scrollTo([...list, listOf(list).length - 1]);
  }
  const addCondition = (row: Row, value: Val) => { put(row.then.path, { type: 'minecraft:condition', if_true: value, then_run: row.then.value }); show([...row.then.path, 'if_true'], true); };
  /** Takes a condition away from what it is asked for. */
  const dropCondition = (path: Path) => { const rule = path.slice(0, -1); change(set(shell().draft, rule, (at(rule) as Obj).then_run ?? make('sequence', shell().version)) as Obj); };

  // ---- the list --------------------------------------------------------------------------------------------

  const swatch = (block: string | undefined) => { const i = h('i', { class: 'swatch' }); if (block) i.style.background = `rgb(${colorOf(block).join(',')})`; return i; };
  const content = (v: Val) => [...(kindOf(v) === 'block' && isObj(v) ? [swatch(blockOf(v.result_state))] : []), h('span', {}, textOf(v))];
  function capsule(path: Path, value: Val, condition: boolean): HTMLElement {
    const kind = kindOf(value), b = h('button', { type: 'button', class: `atom ${condition ? 'if' : 'then'}${open && key(open.path) === key(path) ? ' editing' : ''}`, 'data-path': key(path), title: named('ground.about.', kind), onclick: () => (open && key(open.path) === key(path) ? close() : show(path, condition)) });
    b.append(...content(value));
    return b;
  }
  function card(path: Path, value: Val, deep: number, dead: boolean): HTMLElement {
    const row = rowOf(value, path), then = kindOf(row.then.value), nested = then === 'sequence', list = [...row.then.path, 'sequence'], many = countOf(at([root])) > 30;
    const shut = nested && !(folds.get(key(path)) ?? !(many && deep > 0)), lit = host.lit();
    const plus = button('icon', tr('ground.addCondition'), () => pick(plus, CONDITIONS.filter((k) => k !== 'not'), (k) => addCondition(row, k === 'ref' ? 'minecraft:on_floor' : make(k, shell().version)), 'condition'), '+');
    const el = h('div', { class: `rule${dead ? ' dead' : ''}`, tabIndex: 0, 'data-rule': key(path), 'data-field': key(path) },
      h('div', { class: 'rule-head' },
        path.length > 1 ? h('span', { class: 'grip', title: tr('ground.drag'), draggable: true }, '⠿') : undefined,
        nested ? button('icon fold', shut ? tr('ground.unfold') : tr('ground.fold'), () => { folds.set(key(path), shut); host.redraw(); }, shut ? '▸' : '▾') : undefined,
        h('div', { class: 'rule-text' }, ...(row.conditions.length ? [h('span', { class: 'word' }, 'If')] : []), ...row.conditions.flatMap((c, i) => [i ? h('span', { class: 'word' }, 'and') : undefined, capsule(c.path, c.value, true)]), plus,
          h('span', { class: 'word' }, '→'), nested ? h('small', { class: 'hint' }, tr('ground.rules', countOf(row.then.value))) : capsule(row.then.path, row.then.value, false)),
        (() => { const b = button('icon eye', tr('ground.light'), () => host.light(path), icon('eye')); b.setAttribute('aria-pressed', String(!!lit && key(lit) === key(path))); return b; })(),
        button('icon danger', tr('ground.remove'), () => remove(path), '✕')),
      dead ? h('small', { class: 'dead-note' }, tr('ground.neverRuns')) : undefined,
      nested && !shut ? h('div', { class: 'rule-list', 'data-list': key(list) }, ...rows(list, deep + 1), adder(list)) : undefined);
    // Deletes at once, as everywhere; what is typed in a field stays its own.
    el.onkeydown = (e) => { if (!isDelete(e) || e.target !== el) return; e.preventDefault(); e.stopPropagation(); remove(path); };
    const grip = el.querySelector<HTMLElement>('.grip');
    if (grip) {
      grip.ondragstart = (e) => { e.stopPropagation(); dragged = path; e.dataTransfer!.effectAllowed = 'move'; e.dataTransfer!.setData('text/plain', textOf(value)); e.dataTransfer!.setDragImage(el, 8, 8); };
      grip.ondragend = () => { dragged = undefined; mark(); };
      const head = el.firstElementChild as HTMLElement, before = (e: DragEvent) => { const r = head.getBoundingClientRect(); return e.clientY < r.top + r.height / 2; };
      head.ondragover = (e) => { if (!dragged || !move(shell().draft, dragged, path.slice(0, -1), path.at(-1) as number)) return; e.preventDefault(); e.stopPropagation(); mark(el, before(e)); };
      head.ondrop = (e) => { if (!dragged) return; e.preventDefault(); e.stopPropagation(); const next = move(shell().draft, dragged, path.slice(0, -1), (path.at(-1) as number) + (before(e) ? 0 : 1)); dragged = undefined; mark(); if (next) change(next); };
    }
    return el;
  }
  function mark(el?: HTMLElement, before = false) {
    for (const x of document.querySelectorAll('.drop-before, .drop-after, .drop-in')) x.classList.remove('drop-before', 'drop-after', 'drop-in');
    el?.classList.add(el.classList.contains('add-rule') ? 'drop-in' : before ? 'drop-before' : 'drop-after');
  }
  function rows(list: Path, deep: number): HTMLElement[] {
    let done = false;
    return listOf(list).map((v, i) => { const el = card([...list, i], v, deep, done); done ||= ['block', 'bandlands'].includes(kindOf(v)); return el; });
  }
  function adder(list: Path): HTMLElement {
    const b = h('button', { type: 'button', class: 'secondary add-rule', onclick: () => pick(b, RULES.filter((k) => k !== 'condition' && (k !== 'ore_vein' || since('26.3'))).concat(since('26.3') ? ['ref'] : []), (k) => add(list, k === 'ref' ? 'minecraft:bedrock_floor' : make(k, shell().version)), 'rule') }, '+ ' + tr('ground.addRule'));
    b.ondragover = (e) => { if (dragged && move(shell().draft, dragged, list, listOf(list).length)) { e.preventDefault(); e.stopPropagation(); mark(b); } };
    b.ondrop = (e) => { if (!dragged) return; e.preventDefault(); const next = move(shell().draft, dragged, list, listOf(list).length); dragged = undefined; mark(); if (next) change(next); };
    return b;
  }

  // ---- choosing a kind -------------------------------------------------------------------------------------

  function pick(anchor: HTMLElement, kinds: string[], done: (kind: string) => void, what: 'rule' | 'condition') {
    close();
    menu.replaceChildren(h('div', { class: 'kind-list' }, ...kinds.concat(what === 'condition' && since('26.3') ? ['ref'] : []).map((k) => {
      const b = h('button', { type: 'button', class: 'kind-option', 'data-kind': k, onclick: () => { menu.hidden = true; done(k); } }, h('span', {}, nameOf(k)), h('small', {}, named('ground.about.', k)));
      return b;
    })));
    menu.hidden = false;
    place(menu, anchor);
    menu.querySelector<HTMLElement>('button')?.focus({ preventScroll: true });
  }
  menu.onkeydown = (e) => { if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return; e.preventDefault(); const all = [...menu.querySelectorAll<HTMLElement>('button')]; all[(all.indexOf(document.activeElement as HTMLElement) + (e.key === 'ArrowDown' ? 1 : all.length - 1)) % all.length].focus(); };
  function place(el: HTMLElement, anchor: HTMLElement) {
    const r = anchor.getBoundingClientRect();
    el.style.maxHeight = `${innerHeight - 16}px`;
    const { width, height } = el.getBoundingClientRect(), below = r.bottom + 6;
    el.style.left = `${Math.max(8, Math.min(innerWidth - width - 8, r.left))}px`;
    el.style.top = `${below + height <= innerHeight - 8 ? below : Math.max(8, r.top - 6 - height >= 8 ? r.top - 6 - height : innerHeight - 8 - height)}px`;
  }

  // ---- what a capsule says ---------------------------------------------------------------------------------

  function show(path: Path, condition: boolean) { menu.hidden = true; open = { path, condition }; follow(true); }
  function close() { menu.hidden = true; if (!open) return; open = undefined; box.hidden = true; for (const el of document.querySelectorAll('.rule .editing')) el.classList.remove('editing'); }
  /** Draws what is open anew, after the list was. */
  function follow(moved = false) {
    if (!open) return;
    const v = at(open.path);
    if (v === undefined) { close(); return; }
    for (const el of document.querySelectorAll<HTMLElement>('.rule .atom')) el.classList.toggle('editing', el.dataset.path === key(open.path));
    const active = document.activeElement as HTMLElement | null, focus = active && box.contains(active) ? active.dataset.path : undefined;
    box.replaceChildren(...(open.condition ? conditionParts(open.path, v) : ruleParts(open.path, v)));
    box.hidden = false;
    const anchor = document.querySelector<HTMLElement>(`.rule .atom[data-path="${CSS.escape(key(open.path))}"]`);
    if (anchor && (moved || !box.style.top)) place(box, anchor);
    if (focus) box.querySelector<HTMLElement>(`[data-path="${CSS.escape(focus)}"]:not([role=combobox])`)?.focus({ preventScroll: true });
  }
  const header = (name: string, kinds: string[], kind: string, to: (k: string) => void, drop?: () => void) => {
    const select = h('select', { 'aria-label': name, onchange: () => to(select.value) }, ...(kinds.includes(kind) ? kinds : [kind, ...kinds]).map((k) => h('option', { value: k }, nameOf(k))));
    select.value = kind;
    return h('div', { class: 'capsule-bar' }, h('span', { class: 'field-of grow' }, select), ...(drop ? [button('icon danger', tr('ground.remove'), drop, icon('trash')), button('icon', tr('ground.close'), () => close(), '✕')] : []));
  };
  const about = (kind: string) => { const text = named('ground.about.', kind, ''); return text ? h('p', { class: 'hint' }, text) : undefined; };
  const field = (name: string, control: HTMLElement) => h('label', { class: 'field-of small-field' }, h('span', {}, name), control);
  function numeric(path: Path, name: string, whole: boolean, or = 0): HTMLElement {
    const input = h('input', { type: 'text', inputMode: 'decimal', value: number(num(at(path)) ?? or), 'data-path': key(path) });
    const take = (v: number) => { const ok = Number.isFinite(v) && (!whole || Number.isInteger(v)); input.classList.toggle('invalid', !ok); if (ok) put(path, v, false, 'field ' + key(path)); };
    input.oninput = () => take(input.value.trim() === '' ? NaN : Number(input.value));
    input.onkeydown = (e) => { if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return; e.preventDefault(); input.value = number((Number(input.value) || 0) + (e.key === 'ArrowUp' ? 1 : -1) * (whole || e.shiftKey ? 1 : 0.1)); take(Number(input.value)); };
    return field(name, input);
  }
  const check = (path: Path, name: string) => { const i = h('input', { type: 'checkbox', checked: at(path) === true, 'data-path': key(path), onchange: () => put(path, i.checked) }); return h('label', { class: 'round-check' }, i, name); };
  /** A height: itself, or from the bottom, the top or the sea. */
  function height(path: Path, name: string): HTMLElement {
    const v = at(path), o = isObj(v) ? v : {}, kinds = ['absolute', 'above_bottom', 'below_top', ...(since('26.3') ? ['relative_to_sea_level'] : [])], kind = kinds.find((k) => o[k] !== undefined) ?? 'absolute';
    const select = h('select', { 'aria-label': name, onchange: () => put(path, { [select.value]: num(o[kind]) ?? 0 }) }, ...kinds.map((k) => h('option', { value: k }, named('ground.height.', k))));
    select.value = kind;
    return h('div', { class: 'field-row' }, field(name, select), numeric([...path, kind], tr('ground.blocks'), true));
  }
  function ids(path: Path, name: string, registry: string, value: string, tool?: HTMLElement): HTMLElement {
    return h('div', { class: 'field-of small-field' }, h('span', {}, name), h('div', { class: 'id-field' }, combo(value, () => shell().engine.data.ids(registry).map((v) => ({ value: v })), { 'data-path': key(path), 'aria-label': name, onvalue: (v, done) => { if (v.trim() && v.trim() !== at(path)) put(path, v.trim(), false, 'id ' + key(path)); if (done) setTimeout(host.redraw); } }), tool));
  }
  function biomes(path: Path): HTMLElement {
    const v = at(path), list = typeof v === 'string' ? [v] : Array.isArray(v) ? v.map(String) : [], tag = typeof v === 'string' && v.startsWith('#');
    const write = (next: string[]) => put(path, next.length === 1 && since('26.2') ? next[0] : next);
    // From 26.2 a tag can stand for all of its biomes; before, there is a list alone.
    const input = combo('', () => [...(since('26.2') ? shell().engine.data.ids('tag/worldgen/biome').map((x) => '#' + x) : []), ...shell().engine.data.ids('worldgen/biome')].filter((x) => !list.includes(x)).map((x) => ({ value: x })), { placeholder: tr('ground.addBiome'), 'aria-label': tr('ground.addBiome'), onvalue: (x, done) => { const id = x.trim(); if (!done || !id) return; write(id.startsWith('#') || tag ? [id] : [...new Set([...list, id])]); setTimeout(() => (open ? box : document.querySelector('.condition-form'))?.querySelector<HTMLElement>('.combo-input')?.focus()); } });
    return h('div', { class: 'biomes' }, h('div', { class: 'chips' }, ...list.map((id, i) => h('span', { class: 'chip' }, short(id), idButton(shell().host, Array.isArray(v) ? [...path, i] : path, 'worldgen/biome', id, true), button('icon', tr('ground.remove'), () => write(list.filter((x) => x !== id)), '✕')))), h('div', { class: 'field-of' }, input), tag ? tagButton(shell().host, path, 'worldgen/biome') : undefined);
  }
  /** What an ID stands for: one of the workspace is opened, one of the game is written into this file to be edited. */
  function sources(path: Path, kind: Source, id: string): HTMLElement | undefined {
    const own = host.known(kind, full(id)), contents = host.contents(kind, full(id));
    const text = (what: string, title: string, onclick: () => void) => h('button', { type: 'button', class: 'secondary', title, onclick }, what), spread = () => change(set(shell().draft, path, clone(contents!)) as Obj);
    if (!own && contents == null) return undefined;
    return h('div', { class: 'sources' }, own ? text(tr('ground.edit'), full(id), () => shell().send({ type: 'open', kind, id: full(id) })) : text(tr('ground.edit'), tr('ground.takeTip', short(id)), spread),
      own && contents != null ? text(kind === 'rules' ? tr('ground.spread', countOf(contents)) : tr('ground.spreadOne'), tr('ground.spreadTip'), spread) : undefined);
  }
  /** `whole`: it is all there is in the file. */
  function conditionParts(path: Path, given: Val, whole = false): (HTMLElement | string)[] {
    const not = kindOf(given) === 'not' && isObj(given), p = not ? [...path, 'invert'] : path, v = (not ? (given as Obj).invert : given) ?? {}, kind = kindOf(v), k = (...x: Path): Path => [...p, ...x], shift = () => [h('div', { class: 'field-row' }, numeric(k('surface_depth_multiplier'), tr('ground.timesDepth'), true)), check(k('add_stone_depth'), tr('ground.addStoneDepth'))];
    const parts: Record<string, () => (HTMLElement | undefined)[]> = {
      ref: () => [ids(p, 'ID', 'worldgen/material_condition', String(v)), sources(p, 'conditions', String(v))],
      biome: () => [biomes(k('biome_is'))],
      stone_depth: () => {
        const side = h('select', { onchange: () => put(k('surface_type'), side.value) }, h('option', { value: 'floor' }, tr('ground.floor')), h('option', { value: 'ceiling' }, tr('ground.ceiling')));
        side.value = isObj(v) && v.surface_type === 'ceiling' ? 'ceiling' : 'floor';
        return [field(tr('ground.side'), side), h('div', { class: 'field-row' }, numeric(k('offset'), tr('ground.deeper'), true), numeric(k('secondary_depth_range'), tr('ground.secondary'), true)), check(k('add_surface_depth'), tr('ground.addSurfaceDepth'))];
      },
      y_above: () => [height(k('anchor'), tr('ground.from')), ...shift()],
      water: () => [numeric(k('offset'), tr('ground.waterOffset'), true), ...shift()],
      noise_threshold: () => { const id = isObj(v) && typeof v.noise === 'string' ? v.noise : ''; return [ids(k('noise'), tr('density.field.noise'), 'worldgen/noise', id, host.editNoise(full(id))), h('div', { class: 'field-row' }, numeric(k('min_threshold'), tr('noise.min'), false), numeric(k('max_threshold'), tr('noise.max'), false)), since('26.2') ? check(k('is_3d'), tr('ground.is3d')) : undefined]; },
      vertical_gradient: () => { const name = h('input', { type: 'text', spellcheck: false, value: String(isObj(v) ? v.random_name ?? '' : ''), 'data-path': key(k('random_name')), oninput: () => put(k('random_name'), name.value, false, 'field ' + key(k('random_name'))) }); return [height(k('true_at_and_below'), tr('ground.allBelow')), height(k('false_at_and_above'), tr('ground.noneAbove')), field(tr('ground.randomName'), name)]; },
    };
    const invert = h('input', { type: 'checkbox', checked: not, disabled: whole && not && kind === 'ref', onchange: () => put(path, invert.checked ? { type: 'minecraft:not', invert: v } : v) });
    return [header(tr('ground.condition'), CONDITIONS.filter((x) => x !== 'not').concat(since('26.3') && (!whole || not) ? ['ref'] : []), kind, (to) => put(p, to === 'ref' ? 'minecraft:on_floor' : make(to, shell().version)), whole ? undefined : () => dropCondition(path)),
      h('div', { class: 'capsule-body rule-fields' }, about(kind), ...(parts[kind]?.() ?? []), h('label', { class: 'round-check' }, invert, tr('ground.not')))];
  }
  function ruleParts(path: Path, v: Val): (HTMLElement | string)[] {
    const kind = kindOf(v), k = (x: string): Path => [...path, x], part = (x: string) => (isObj(v) ? v[x] : undefined);
    const parts: Record<string, () => (HTMLElement | undefined)[]> = {
      ref: () => [ids(path, 'ID', 'worldgen/material_rule', String(v)), sources(path, 'rules', String(v))],
      block: () => [host.blockField(k('result_state'), part('result_state'))],
      ore_vein: () => [...([['ore_block', tr('ground.oreBlock')], ['raw_ore_block', tr('ground.rawBlock')], ['filler_block', tr('ground.fillerBlock')]] as const).map(([x, name]) => h('div', { class: 'small-field' }, h('span', {}, name), h('div', { class: 'field-of' }, host.blockField(k(x), part(x))))), numeric(k('raw_ore_chance'), tr('ground.rawChance'), false),
        ...(['density', 'richness', 'filler_gap'] as const).map((x) => (isObj(part(x)) ? h('div', { class: 'small-field' }, h('span', {}, x), h('button', { type: 'button', class: 'secondary textER', onclick: () => shell().send({ type: 'editDensity', path: k(x) }) }, tr('ground.editInDensitER'))) : ids(k(x), x, 'worldgen/density_function', String(part(x) ?? ''), typeof part(x) === 'string' ? host.editFunction(k(x), part(x) as string) : undefined)))],
    };
    const kinds = RULES.filter((x) => x !== 'condition' && (x !== 'ore_vein' || since('26.3'))).concat(since('26.3') && !(host.whole() && path.length === 1) ? ['ref'] : []);
    // A block that becomes a list keeps its place in it.
    const to = (x: string) => { put(path, x === 'sequence' ? { ...make('sequence', shell().version) as Obj, sequence: [v] } : x === 'ref' ? 'minecraft:bedrock_floor' : make(x, shell().version)); if (x === 'sequence') close(); };
    return [header(tr('ground.rule'), kinds, kind, to, () => remove(home(path))), h('div', { class: 'capsule-body rule-fields' }, about(kind), ...(parts[kind]?.() ?? []))];
  }
  /** The whole rule that something is done by: with all conditions around it. */
  function home(path: Path): Path { let p = path; while (p.at(-1) === 'then_run') p = p.slice(0, -1); return p; }

  document.addEventListener('pointerdown', (e) => { const t = e.target as Element; if (!t.isConnected || box.contains(t) || menu.contains(t) || t.closest('.rule .atom, .noise-view')) return; close(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && (open || !menu.hidden)) { e.preventDefault(); close(); } });
  let bar: { x: number; y: number } | undefined;
  box.onpointerdown = (e) => { const t = e.target as Element; if (!t.closest('.capsule-bar') || t.closest('button, select')) return; const r = box.getBoundingClientRect(); bar = { x: e.clientX - r.left, y: e.clientY - r.top }; box.setPointerCapture(e.pointerId); };
  box.onpointermove = (e) => { if (bar) Object.assign(box.style, { left: `${Math.max(0, Math.min(innerWidth - 60, e.clientX - bar.x))}px`, top: `${Math.max(0, Math.min(innerHeight - 40, e.clientY - bar.y))}px` }); };
  box.onpointerup = box.onpointercancel = () => { bar = undefined; };

  function scrollTo(path: Path) {
    for (let n = path.length; n; n--) { const el = document.querySelector<HTMLElement>(`[data-rule="${CSS.escape(key(path.slice(0, n)))}"]`); if (el) { el.scrollIntoView({ block: 'center' }); el.focus({ preventScroll: true }); return; } }
  }
  return {
    /** The window of a capsule, for the page to have above all else. */
    box: h('div', {}, box, menu),
    draw(name: string): HTMLElement[] {
      root = name;
      const v = at([name]);
      const list: Path = [name, 'sequence'];
      return [h('div', { class: 'rule-list top', 'data-list': key(list) }, ...(v === undefined ? [] : kindOf(v) === 'sequence' ? rows(list, 0) : [card([name], v, 0, false)]), adder(kindOf(v) === 'sequence' ? list : [name]))];
    },
    /** The fields of a condition that is a file of its own. */
    condition: (path: Path): HTMLElement => h('div', { class: 'condition-form', 'data-field': key(path) }, ...conditionParts(path, at(path) ?? {}, true)),
    follow: () => follow(), open: () => !!open, scrollTo,
    /** Opens the lists around a rule. */
    reveal(path: Path) { for (let n = 1; n <= path.length; n++) folds.set(key(path.slice(0, n)), true); },
    /** After a value was typed: the capsules say it. */
    sync() {
      for (const el of document.querySelectorAll<HTMLElement>('.rule .atom')) {
        const v = at(JSON.parse(el.dataset.path!));
        if (v === undefined) continue;
        el.replaceChildren(...content(v));
      }
    },
  };
}
