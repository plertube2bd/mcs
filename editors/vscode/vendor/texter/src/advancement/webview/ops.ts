/** What the buttons, menus, keys and drags do to the advancement of this window. */
import { L } from '../core/texts.ts';
import {
  ID_PATTERN, criteriaNames, defaultBackground, displayOf, freshName, fullId, isObject, parentOf, removeCriterion, renameCriterion, requirementsOf,
  type Frame, type JsonObject, type Point,
} from '../core/model.ts';
import { atLeast } from '../core/versions.ts';
import { newCriterion } from '../core/mcdoc.ts';
import { current, edit, mutate, store, type Source } from './store.ts';
import { criterionKey, groupKey, joinGroup, kindOf, leaveGroup, ownGroup, removeGroup } from './parts.ts';
import { t, tr, warn } from './ui.ts';

export function idProblem(id: string, except?: string): string | undefined {
  if (!ID_PATTERN.test(id)) return t('advancement.idBad');
  if (id !== except && store.nodes.has(id)) return t('advancement.idTaken');
  return undefined;
}

/** Puts `key` first among the keys of `json`, as files usually have parent first. */
function setFirst(json: JsonObject, key: string, value: JsonObject[string]) {
  const rest = Object.entries(json).filter(([k]) => k !== key);
  for (const k of Object.keys(json)) delete json[k];
  json[key] = value;
  for (const [k, v] of rest) json[k] = v;
}

export function setParentOf(json: JsonObject, parent: string | undefined) {
  if (parent) {
    setFirst(json, 'parent', parent);
    const d = displayOf(json);
    if (d) delete d.background;
  } else {
    delete json.parent;
    const d = displayOf(json);
    if (d && typeof d.background !== 'string') d.background = defaultBackground(store.version.version, atLeast);
  }
}

export function setParent(parent: string | undefined, source: Source = 'other') {
  const id = store.current;
  if (parent === id) { warn(t('advancement.cycle')); return; }
  edit(json => setParentOf(json, parent), source, 'parent');
}

export function rename(to: string) {
  const n = current();
  const from = store.current;
  if (!n || from === to || idProblem(to, from)) return;
  mutate(() => {
    store.nodes.delete(from);
    n.id = to;
    store.nodes.set(to, n);
    store.current = to;
  }, 'other');
}

export function setFrame(frame: Frame) {
  edit(json => {
    const d = displayOf(json);
    if (!d) return;
    if (frame === 'task') delete d.frame; else d.frame = frame;
  }, 'other');
}

/** A new criterion node, in a requirement node of its own. */
export function addCriterion(trigger: string, at?: Point) {
  const n = current();
  if (!n?.json) return;
  mutate(() => {
    const json = n.json!;
    if (!isObject(json.criteria)) json.criteria = {};
    const criteria = json.criteria as JsonObject;
    const name = freshName(Object.keys(criteria), trigger.replace(/^.*:/, ''));
    // The placeholder of a new advancement gives way to the first real criterion.
    const keys = Object.keys(criteria);
    if (keys.length === 1 && keys[0] === 'requirement' && isObject(criteria.requirement) && criteria.requirement.trigger === 'minecraft:impossible' && !fullId(trigger).endsWith(':impossible') && !Array.isArray(json.requirements)) {
      delete criteria.requirement;
      if (!at) at = store.positions.get(criterionKey('requirement'));
      store.positions.delete(criterionKey('requirement'));
    }
    criteria[name] = newCriterion(fullId(trigger), store.version.version);
    if (Array.isArray(json.requirements)) json.requirements.push([name]);
    if (at) store.positions.set(criterionKey(name), at);
    store.selected = new Set([criterionKey(name)]);
    store.edge = undefined;
  }, 'other');
}

export function duplicate() {
  const n = current();
  if (!n?.json) return;
  const names = [...store.selected].filter(k => kindOf(k) === 'criterion').map(k => k.slice(2));
  if (!names.length) return;
  mutate(() => {
    const json = n.json!;
    const criteria = json.criteria as JsonObject;
    const made: string[] = [];
    for (const name of names) {
      const copy = freshName(Object.keys(criteria), name);
      criteria[copy] = structuredClone(criteria[name]);
      if (Array.isArray(json.requirements)) json.requirements.push([copy]);
      const p = store.positions.get(criterionKey(name));
      if (p) store.positions.set(criterionKey(copy), { x: p.x + 24, y: p.y + 24 });
      made.push(criterionKey(copy));
    }
    store.selected = new Set(made);
  }, 'other');
}

export function addDisplay(at?: Point) {
  edit(json => {
    if (displayOf(json)) return;
    // After parent, before criteria, as files have it.
    const display = { icon: { id: 'minecraft:grass_block' }, title: t('advancement.newTitle'), description: '', ...(parentOf(json) ? {} : { background: defaultBackground(store.version.version, atLeast) }) };
    const rest = Object.entries(json).filter(([k]) => k !== 'parent');
    for (const k of Object.keys(json)) if (k !== 'parent') delete json[k];
    json.display = display;
    for (const [k, v] of rest) json[k] = v;
    // From the toolbar: before the root, at its lower left, not where an earlier display was.
    if (at) store.positions.set('display', at); else store.positions.delete('display');
    store.selected = new Set(['display']);
  }, 'other');
}

/** A parent: another advancement of the pack, which the dialog lets one change. */
export function addParent(at?: Point) {
  const others = [...store.nodes.keys()].filter(id => id !== store.current).sort();
  edit(json => {
    if (parentOf(json)) return;
    setParentOf(json, others[0] ?? 'minecraft:story/root');
    // From the toolbar: before the root, at its upper left.
    if (at) store.positions.set('parent', at); else store.positions.delete('parent');
    store.selected = new Set(['parent']);
  }, 'other');
}

export function addRewards(at?: Point) {
  edit(json => {
    if (!isObject(json.rewards)) json.rewards = { experience: 0 };
    if (at) store.positions.set('rewards', { x: at.x, y: at.y });
    store.selected = new Set(['rewards']);
  }, 'other');
}

/** Deletes one part, from its dialog. */
export function removePart(key: string) {
  store.selected = new Set([key]);
  store.edge = undefined;
  remove();
}

/** Deletes the selected link or parts. */
export function remove() {
  const n = current();
  if (!n?.json) return;
  if (store.edge) { removeLink(store.edge); return; }
  const keys = [...store.selected];
  if (!keys.length) return;
  mutate(() => {
    const json = n.json!;
    // Groups last and from the end, so that their numbers stay right while removing.
    const groups = keys.filter(k => kindOf(k) === 'group').map(k => Number(k.slice(2))).sort((a, b) => b - a);
    for (const key of keys) {
      switch (kindOf(key)) {
        case 'criterion': removeCriterion(json, key.slice(2)); store.positions.delete(key); break;
        case 'rewards': delete json.rewards; break;
        case 'display': delete json.display; break;
        case 'parent': setParentOf(json, undefined); break;
        default: break;
      }
    }
    for (const g of groups) {
      if (requirementsOf(json).length <= 1) { warn(tr(L('advancement.atLeastOneRequirement'))); break; }
      removeGroup(json, g);
    }
    store.selected.clear();
  }, 'graph');
}

/** A link as "from>to": criterion to group, or the optional parts to the advancement. */
export function removeLink(link: string) {
  const [from, to] = link.split('>');
  store.edge = undefined;
  if (kindOf(from) === 'criterion' && kindOf(to) === 'group') edit(json => leaveGroup(json, from.slice(2), Number(to.slice(2))), 'graph');
  else if (from === 'parent') edit(json => setParentOf(json, undefined), 'graph');
  else if (from === 'display') edit(json => { delete json.display; }, 'graph');
  else if (from === 'adv') warn(tr(L('advancement.everyCriterionHangsFrom')));
  else if (to === 'rewards') warn(tr(L('advancement.rewardsFollowAllRequirements')));
}

/**
 * A link dragged from the right dot of `from` and dropped on `to` (or on empty space):
 * root → a new criterion; criterion → into a requirement, or a new one; requirement → rewards.
 */
export function connect(from: string, to: string | undefined, at: Point) {
  const kind = kindOf(from);
  // Into the root come only the parent and the display, which are linked as long as they exist.
  if (to === 'adv' && kind !== 'parent' && kind !== 'display') { warn(tr(L('advancement.onlyTheParentAnd'))); return; }
  if (kind === 'parent' || kind === 'display') {
    if (to && to !== 'adv') warn(tr(L('advancement.theParentAndThe')));
    return;
  }
  // The new part starts where the link was dropped.
  const place = (h: number) => ({ x: at.x, y: at.y - h / 2 });
  if (kind === 'adv' && !to) { addCriterion('minecraft:impossible', place(100)); return; }
  if (kind === 'criterion') {
    const name = from.slice(2);
    if (to && kindOf(to) === 'group') { edit(json => joinGroup(json, name, Number(to.slice(2))), 'graph'); return; }
    if (!to) {
      edit(json => {
        ownGroup(json, name);
        store.positions.set(groupKey(requirementsOf(json).length - 1), place(86));
      }, 'graph');
      return;
    }
  }
  if (kind === 'group' && (!to || to === 'rewards')) {
    if (!isObject(current()?.json?.rewards)) addRewards(place(60));
    return;
  }
  if (to) warn(tr(L('advancement.linksGoRootCriterion')));
}

/** Renames a criterion; its node keeps its place. */
export function renameCriterionNode(from: string, to: string) {
  edit(json => {
    if (criteriaNames(json).includes(to)) return;
    renameCriterion(json, from, to);
    const p = store.positions.get(criterionKey(from));
    store.positions.delete(criterionKey(from));
    if (p) store.positions.set(criterionKey(to), p);
    if (store.selected.delete(criterionKey(from))) store.selected.add(criterionKey(to));
  }, 'other');
}
