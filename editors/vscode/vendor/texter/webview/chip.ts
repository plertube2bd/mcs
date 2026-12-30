import type { Node as PMNode } from 'prosemirror-model';
import type { NodeView } from 'prosemirror-view';
import { contentLabel, kindMissing, readContent } from '../src/text/contents.ts';
import { isSingleTarget } from '../src/text/selectors.ts';
import { problemsOf } from '../src/text/validity.ts';
import { cssColor } from './document.ts';
import { el } from './dom.ts';
import { askImage, askList, DEFAULT_ATLAS, full, imageOf, key, knows, namespaceOf, onSprites, spriteList } from './sprites.ts';
import { S } from './strings.ts';
import { currentVersion, entityTypes, keybindsOf, onVersion } from './version.ts';

/** The capsule that stands for a component on the page. A sprite is shown as its picture. */
export function chip(node: PMNode): NodeView {
  const dom = el('span', { className: 'atom' });
  let source: string;
  let color: string | undefined;
  let shown = '';
  let stop: (() => void) | undefined;

  function draw() {
    const content = readContent(source);
    const version = currentVersion();
    const missing = !!content && kindMissing(content.kind, version) !== undefined;
    // What makes the game refuse the whole file.
    const invalid = [
      ...(missing ? [S.notInVersion.replace('{0}', version)] : []),
      ...(content && !missing ? problemsOf(content.kind, content.values, version, entityTypes()).map(p => S.problems[p]) : []),
    ];
    const sprite = content?.kind === 'Atlas' && !missing ? { sprite: full(String(content.values.sprite)), atlas: full(String(content.values.atlas) || DEFAULT_ATLAS) } : undefined;
    let uri: string | undefined;
    let animated = false;
    const target = content?.kind === 'Score' ? content.values['score.name'] : content?.kind === 'Entity' ? content.values.entity : undefined;
    const many = target !== undefined && !isSingleTarget(String(target), currentVersion());
    const unknownKey = content?.kind === 'Keybind' && keybindsOf().length > 0 && !keybindsOf().includes(String(content.values.keybind));
    let bad = many || unknownKey;
    if (sprite) {
      stop ??= onSprites(draw);
      askList(false);
      bad = !invalid.length && knows(sprite) === false;
      const image = imageOf(key(sprite));
      if (image) ({ uri, animated } = image);
      else if (!bad && (spriteList()?.images || namespaceOf(sprite.sprite) !== 'minecraft')) askImage(key(sprite));
    } else {
      stop?.();
      stop = undefined;
    }
    // Other chips change far more often than this one.
    const now = JSON.stringify([source, uri, bad, color, invalid, many, unknownKey]);
    if (now === shown) return;
    shown = now;
    const label = contentLabel(source);
    dom.dataset.atom = source;
    const notes = invalid.length ? [S.invalid, ...invalid] : many ? [S.oneTarget] : unknownKey ? [S.unknownKey] : bad ? [S.badSprite] : [];
    dom.title = [...notes, source, S.editHint].join('\n');
    dom.classList.toggle('invalid', invalid.length > 0);
    dom.classList.toggle('bad', !invalid.length && bad);
    // A picture shows no color, so a sprite has it behind; text there must stay readable on it.
    const behind = sprite && !bad && !invalid.length ? color : undefined;
    dom.style.backgroundColor = behind ?? '';
    dom.style.color = behind ? readableOn(behind) : '';
    dom.replaceChildren(uri ? el('img', { src: uri, alt: label, draggable: false, className: animated ? 'animated' : '' }) : label);
  }
  function set(to: PMNode) {
    source = to.attrs.source;
    const value = to.marks.find(m => m.type.name === 'color')?.attrs.value as string | undefined;
    color = value && cssColor(value);
    draw();
  }
  set(node);
  const stopVersion = onVersion(draw);

  return {
    dom,
    update: to => {
      if (to.type !== node.type) return false;
      set(to);
      return true;
    },
    ignoreMutation: () => true,
    destroy: () => {
      stop?.();
      stopVersion();
    },
  };
}

function readableOn(color: string): string {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(color.slice(i, i + 2), 16));
  return r * .299 + g * .587 + b * .114 > 140 ? '#000' : '#fff';
}

export const nodeViews = { atom: chip };
