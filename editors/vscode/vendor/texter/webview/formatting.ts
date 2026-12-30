import { chainCommands, splitBlockKeepMarks } from 'prosemirror-commands';
import { redo, undo } from 'prosemirror-history';
import { keymap } from 'prosemirror-keymap';
import { Mark } from 'prosemirror-model';
import { NodeSelection, Plugin, type Command } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';
import { COLORS, type Flag } from '../src/text/component.ts';
import { KINDS, kindMissing, readContent, type Kind } from '../src/text/contents.ts';
import type { EventKind } from '../src/text/events.ts';
import type { Action } from '../src/text/shortcuts.ts';
import type { Stop } from '../src/text/gradient.ts';
import { NO_SHADOW, readShadow, writeShadow } from '../src/text/shadow.ts';
import { closeColorPicker, colorWell } from './colorPicker.ts';
import { openContentDialog } from './contentDialog.ts';
import { activeMarks, applyGradient, clearFormatting, cssColor, pasteProps, schema, setValue, toggle } from './document.ts';
import { el } from './dom.ts';
import { eventRanges, setEvent, sharedEvent } from './eventCommands.ts';
import { openEventDialog } from './eventDialog.ts';
import { findBar, type FindBar } from './findBar.ts';
import { openGradientDialog, type GradientOf } from './gradientDialog.ts';
import { pastePlain, pastePlainProps } from './pastePlain.ts';
import { isPressed, withShortcut } from './shortcuts.ts';
import { SINCE } from '../src/text/versions.ts';
import { S } from './strings.ts';
import { currentVersion, has } from './version.ts';
import { openValueDialog } from './valueDialog.ts';

/** Everything that can be done to the text, for the page and for the small editors in dialogs. */

/** What is true of the whole editor, also in the dialogs. */
export interface Environment {
  /** Whether the file is JSON, which takes fewer ways of writing values. */
  json(): boolean;
  /** Offered for the Keybind content. */
  keybinds(): string[];
  /** The text is on a sign. */
  onSign?(): boolean;
}

export interface Formatting {
  /** The groups of the toolbar. */
  groups: HTMLElement[];
  find: FindBar;
  /** They come before the basic keys. */
  plugins: Plugin[];
  /** To be called whenever the editor changes. */
  refresh(): void;
  /** Takes over a number that is still being typed. */
  commit(): void;
  /** Undo and redo, by their keys, for when the text does not have the focus; whether it was one of them. */
  undo(e: KeyboardEvent): boolean;
  run(command: Command): void;
}

/** Buttons must not take the selection away from the text. */
export const keepFocus = (e: Event) => e.preventDefault();

export function formatting(view: () => EditorView, environment: Environment, locked: () => boolean = () => false): Formatting {
  const refreshers: (() => void)[] = [];
  const focus = () => { if (!view().isDestroyed) view().focus(); };
  function run(command: Command) {
    if (!locked()) command(view().state, view().dispatch, view());
    focus();
  }

  // ---------- commands that ask ----------

  function insertContent(kind: Kind) {
    if (locked() || kindMissing(kind, currentVersion())) return;
    openContentDialog({
      kind,
      keybinds: environment.keybinds(),
      onClose: focus,
      onDone: source => {
        const { state } = view();
        const { $from, $to } = state.selection;
        // Takes on the formatting at the cursor, or of the text being replaced.
        const around = state.storedMarks ?? (state.selection.empty ? $from.marks() : $from.marksAcross($to) ?? Mark.none);
        const set = around.filter(m => !['rest', 'click', 'hover', 'insertion'].includes(m.type.name));
        const atom = schema.node('atom', { source }, undefined, set);
        view().dispatch(state.tr.replaceSelectionWith(atom, false).setStoredMarks(set).scrollIntoView());
      },
    });
  }

  /** Opens the form for the chip at a position. */
  function editContent(pos: number): boolean {
    const node = view().state.doc.nodeAt(pos);
    if (locked() || node?.type.name !== 'atom') return false;
    const content = readContent(node.attrs.source);
    if (!content) return false;
    view().dispatch(view().state.tr.setSelection(NodeSelection.create(view().state.doc, pos)));
    openContentDialog({
      kind: content.kind,
      keybinds: environment.keybinds(),
      existing: { source: node.attrs.source, values: content.values },
      onClose: focus,
      onRemove: () => view().dispatch(view().state.tr.deleteSelection()),
      onDone: source => view().dispatch(view().state.tr.setNodeAttribute(pos, 'source', source)),
    });
    return true;
  }
  const editSelected: Command = (state, dispatch) => {
    if (!(state.selection instanceof NodeSelection)) return false;
    return !dispatch || editContent(state.selection.from);
  };

  function editEvent(kind: EventKind) {
    const ranges = eventRanges(view().state, kind);
    if (locked() || !ranges.length) return;
    const { any, value } = sharedEvent(view().state, kind, ranges);
    const set = (to: string | null) => view().dispatch(setEvent(view().state, kind, ranges, to));
    openEventDialog({ kind, source: value ?? undefined, environment, onClose: focus, onRemove: any ? () => set(null) : undefined, onDone: set });
  }

  function editValue(name: 'font' | 'insertion') {
    const ranges = eventRanges(view().state, name);
    if (locked() || (name === 'insertion' && !ranges.length)) return;
    const typing = activeMarks(view().state).font;
    const { any, value } = ranges.length ? sharedEvent(view().state, name, ranges) : { any: !!typing, value: typing };
    // Without a selection, a font is for what is typed next.
    const apply = (to: string | null) => {
      if (ranges.length) view().dispatch(setEvent(view().state, name, ranges, to));
      else run(setValue('font', to));
    };
    openValueDialog({ name, value: value ?? undefined, onClose: focus, onRemove: any ? () => apply(null) : undefined, onDone: apply });
  }

  function editGradient(of: GradientOf) {
    const { selection, doc } = view().state;
    if (locked() || selection.empty || (of === 'shadow' && !has('shadow'))) return;
    const alpha = Math.round(opacity() * 2.55);
    openGradientDialog({
      text: doc.textBetween(selection.from, selection.to, ' ', () => '■'),
      of, alpha,
      onClose: focus,
      onDone: stops => run(applyGradient(stops, of, alpha)),
    });
  }

  // ---------- keys ----------

  const find = findBar(view, locked);
  refreshers.push(find.refresh);
  const commands: [Action, Command][] = [
    ['undo', undo], ['redo', redo], ...(['bold', 'italic', 'underlined', 'strikethrough', 'obfuscated'] as const).map((f): [Action, Command] => [f, toggle(f)]),
    ['clear', clearFormatting],
  ];
  function onKey(e: KeyboardEvent): boolean {
    if (find.isOpen() && isPressed('closeFind', e)) find.close();
    else if (isPressed('find', e)) find.open(false);
    else if (isPressed('replace', e)) find.open(true);
    else if (isPressed('pastePlain', e)) {
      if (!locked()) pastePlain(view());
    } else {
      const command = commands.find(([action]) => isPressed(action, e))?.[1];
      if (!command) return false;
      if (!locked()) command(view().state, view().dispatch, view());
    }
    return true;
  }
  /** Only what the shortcuts do: the browser's own would come back for keys that are free. */
  function beforeInput(event: InputEvent): boolean {
    if (!/^(format|history)/.test(event.inputType)) return false;
    event.preventDefault();
    return true;
  }

  // ---------- buttons ----------

  function button(label: string, shortcut: Action, command: Command, content: string, className = '', pressed?: () => boolean) {
    const b = el('button', { type: 'button', 'aria-label': label, className: 'tool ' + className, onmousedown: keepFocus, onclick: () => run(command) }, content);
    refreshers.push(() => {
      b.title = withShortcut(label, shortcut);
      if (pressed) b.setAttribute('aria-pressed', String(pressed()));
      else b.disabled = locked() || !command(view().state);
    });
    return b;
  }

  const flagButton = (flag: Flag, letter: string) =>
    button(S[flag], flag, toggle(flag), letter, flag, () => activeMarks(view().state).has(flag));

  function colorButton(name: string | null) {
    const label = name ? S.colors[name] : S.noColor;
    const b = el('button', {
      type: 'button', title: label, 'aria-label': label, className: 'swatch' + (name ? '' : ' none'), onmousedown: keepFocus, onclick: () => run(setValue('color', name)),
    });
    if (name) b.style.backgroundColor = COLORS[name];
    // Text is white unless it says otherwise: the white of no color stands for white too.
    refreshers.push(() => { const c = activeMarks(view().state).color; b.setAttribute('aria-pressed', String(name ? c === name : !c || c === 'white')); });
    return b;
  }
  const recentGradient = (of: GradientOf) => ({
    onGradient: (stops: Stop[]) => run(applyGradient(stops, of, Math.round(opacity() * 2.55))),
    canGradient: () => !view().state.selection.empty,
  });
  const custom = colorWell({ label: S.customColor, value: '#ffffff', onChange: c => run(setValue('color', c)), ...recentGradient('color'), onClose: focus });
  refreshers.push(() => { custom.dom.disabled = locked(); });
  refreshers.push(() => {
    const color = activeMarks(view().state).color;
    if (color && /^#[\da-f]{6}$/i.test(cssColor(color))) custom.value = cssColor(color);
    custom.dom.classList.toggle('active', !!color && !(color in COLORS));
  });
  function gradientButton(of: GradientOf, label: string) {
    const b = el('button', { type: 'button', className: 'swatch gradient' + (of === 'shadow' ? ' shadowgradient' : ''), 'aria-label': label, onmousedown: keepFocus, onclick: () => editGradient(of) });
    refreshers.push(() => {
      const old = of === 'shadow' && !has('shadow');
      b.disabled = locked() || old || view().state.selection.empty;
      b.title = old ? S.needsVersion.replace('{0}', SINCE.shadow) : view().state.selection.empty ? `${label} (${S.selectFirst})` : label;
    });
    return b;
  }

  function needsShadow(control: HTMLInputElement | HTMLButtonElement, label: string) {
    control.disabled = locked() || !has('shadow');
    control.title = has('shadow') ? label : S.needsVersion.replace('{0}', SINCE.shadow);
  }
  function shadowButton(label: string, className: string, value: string | null) {
    const b = el('button', { type: 'button', title: label, 'aria-label': label, className: 'swatch ' + className, onmousedown: keepFocus, onclick: () => run(setValue('shadow', value)) });
    refreshers.push(() => {
      needsShadow(b, label);
      const shadow = activeMarks(view().state).shadow;
      b.setAttribute('aria-pressed', String(value === null ? shadow === null : typeof shadow === 'string' && readShadow(shadow)?.alpha === 0));
    });
    return b;
  }
  const shadowColor = colorWell({ label: S.shadowColor, value: '#3f3f3f', onChange: () => applyShadow(), ...recentGradient('shadow'), onClose: focus });
  const shadowOpacity = el('input', {
    type: 'number', className: 'opacity', min: '1', max: '100', value: '100', title: S.shadowOpacity, 'aria-label': S.shadowOpacity, onchange: () => applyShadow(),
    onkeydown: (e: KeyboardEvent) => {
      // In a dialog, Enter would confirm the dialog.
      if (e.key !== 'Enter') return;
      e.preventDefault();
      applyShadow();
    },
  });
  /** The opacity that is written in, 1 to 100. */
  function opacity(): number {
    const percent = Math.min(100, Math.max(1, Math.round(Number(shadowOpacity.value)) || 100));
    shadowOpacity.value = String(percent);
    return percent;
  }
  function applyShadow() {
    const percent = opacity();
    run(setValue('shadow', writeShadow({ color: shadowColor.value, alpha: Math.round(percent * 2.55) })));
  }
  refreshers.push(() => {
    const shadow = activeMarks(view().state).shadow;
    const rgba = typeof shadow === 'string' ? readShadow(shadow) : undefined;
    const on = !!rgba && rgba.alpha > 0;
    if (on) {
      shadowColor.value = rgba.color;
      shadowOpacity.value = String(Math.max(1, Math.round(rgba.alpha / 2.55)));
    }
    shadowColor.dom.classList.toggle('active', on);
    needsShadow(shadowColor.dom, S.shadowColor);
    needsShadow(shadowOpacity, S.shadowOpacity);
  });

  function eventButton(kind: EventKind, label: string) {
    const b = el('button', { type: 'button', className: 'tool', onmousedown: keepFocus, onclick: () => editEvent(kind) }, label);
    refreshers.push(() => {
      const ranges = locked() ? [] : eventRanges(view().state, kind);
      b.disabled = !ranges.length;
      b.title = ranges.length ? label : S.selectFirst;
      b.setAttribute('aria-pressed', String(ranges.length > 0 && sharedEvent(view().state, kind, ranges).any));
    });
    return b;
  }

  function valueButton(name: 'font' | 'insertion', label: string) {
    const b = el('button', { type: 'button', className: 'tool', onmousedown: keepFocus, onclick: () => editValue(name) }, label);
    refreshers.push(() => {
      const ranges = locked() ? [] : eventRanges(view().state, name);
      b.disabled = locked() || (name === 'insertion' && !ranges.length);
      b.title = b.disabled ? S.selectFirst : label;
      b.setAttribute('aria-pressed', String(ranges.length ? sharedEvent(view().state, name, ranges).any : name === 'font' && !!activeMarks(view().state).font));
    });
    return b;
  }

  const group = (className: string, label: string, ...children: HTMLElement[]) => el('div', { className: 'group ' + className, role: 'group', 'aria-label': label }, ...children);
  const named = (className: string, label: string, ...children: HTMLElement[]) => group(className, label, el('span', { className: 'grouplabel' }, label), ...children);
  const groups = [
    el('div', { className: 'group' },
      button(S.undo, 'undo', undo, '↶'),
      button(S.redo, 'redo', redo, '↷')),
    el('div', { className: 'group' },
      flagButton('bold', 'B'),
      flagButton('italic', 'I'),
      flagButton('underlined', 'U'),
      flagButton('strikethrough', 'S'),
      flagButton('obfuscated', 'abc'),
      button(S.clear, 'clear', clearFormatting, 'Tx', 'clear', () => false)),
    group('colors', S.color, colorButton(null), ...Object.keys(COLORS).filter((c) => c !== 'white').map(colorButton), custom.dom, gradientButton('color', S.gradient)),
    named('colors', S.shadow,
      shadowButton(S.defaultShadow, 'default', null), shadowButton(S.noShadow, 'none', NO_SHADOW),
      shadowColor.dom, shadowOpacity, el('span', {}, '%'), gradientButton('shadow', S.shadowGradient)),
    named('insert', S.events, eventButton('click', S.clickEvent), eventButton('hover', S.hoverEvent)),
    named('insert', S.otherGroup, valueButton('font', S.font), valueButton('insertion', S.insertion)),
    named('insert', S.insert, ...(Object.keys(KINDS) as Kind[]).map(kind => {
      const b = el('button', { type: 'button', className: 'tool', onmousedown: keepFocus, onclick: () => insertContent(kind) }, kind);
      refreshers.push(() => {
        const since = kindMissing(kind, currentVersion());
        b.disabled = locked() || !!since;
        b.title = since ? S.needsVersion.replace('{0}', since) : kind;
      });
      return b;
    })),
  ];

  return {
    groups,
    find,
    plugins: [
      new Plugin({
        props: {
          handleKeyDown: (_view, e) => onKey(e),
          handleDoubleClickOn: (_view, _pos, node, nodePos) => node.type.name === 'atom' && editContent(nodePos),
          ...pasteProps,
          ...pastePlainProps,
          handleDOMEvents: { ...pastePlainProps.handleDOMEvents, beforeinput: (_view, e) => beforeInput(e) },
        },
      }),
      find.plugin,
      keymap({ 'Enter': chainCommands(editSelected, splitBlockKeepMarks), 'Shift-Enter': splitBlockKeepMarks }),
    ],
    /** Undo and redo, by their keys, for when the text does not have the focus. */
    undo: (e: KeyboardEvent) => { const command = isPressed('undo', e) ? undo : isPressed('redo', e) ? redo : undefined; if (command && !locked()) command(view().state, view().dispatch, view()); return !!command; },
    refresh: () => { for (const r of refreshers) r(); },
    commit: () => { closeColorPicker(true); if (document.activeElement === shadowOpacity) applyShadow(); },
    run,
  };
}
