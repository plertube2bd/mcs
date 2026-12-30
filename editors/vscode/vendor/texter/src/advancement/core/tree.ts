/** The advancements of a datapack as trees, placed as the game places them. */
import { COL, layOut, ROW, wouldCycle } from './model.ts';

export interface TreeNode {
  id: string;
  /** Columns from the root, and rows from the top of the tree (a parent is between its children). */
  x: number; y: number;
  /** The parent a line leads to; none for a root, and where the parents go round in a circle. */
  parent?: string;
  /** Named as a parent, but not in the datapack. */
  ghost: boolean;
  /** Its parents go round in a circle: the game loads none of them. */
  loop: boolean;
}
/** `root`: undefined for those that are linked to no other, which are kept together. */
export interface Tree { root?: string; nodes: TreeNode[]; columns: number; rows: number }

/** How many of those linked to no other are side by side. */
export const ALONE = 12;

/** `parents`: every advancement of the datapack with its parent. */
export function treesOf(parents: Map<string, string | undefined>): Tree[] {
  const places = layOut([...parents.keys()], parents);
  const loop = (id: string) => { const p = parents.get(id); return p !== undefined && wouldCycle(parents, id, p); };
  const linked = (id: string) => (loop(id) ? undefined : parents.get(id));
  const groups = new Map<string, TreeNode[]>();
  for (const [id, at] of places) {
    let root = id;
    for (let p = linked(root); p !== undefined; p = linked(root)) root = p;
    if (!groups.has(root)) groups.set(root, []);
    groups.get(root)!.push({ id, x: Math.round(at.x / COL), y: at.y / ROW, parent: linked(id), ghost: !parents.has(id), loop: loop(id) });
  }
  const trees: Tree[] = [], alone: TreeNode[] = [];
  for (const root of [...groups.keys()].sort((a, b) => a.localeCompare(b))) {
    const nodes = groups.get(root)!;
    if (nodes.length === 1) { alone.push(nodes[0]); continue; }
    const top = Math.min(...nodes.map((n) => n.y));
    // To the hundredth: a row is a sum of parts.
    for (const n of nodes) n.y = Math.round((n.y - top) * 100) / 100;
    trees.push({ root, nodes, columns: Math.max(...nodes.map((n) => n.x)) + 1, rows: Math.max(...nodes.map((n) => n.y)) + 1 });
  }
  if (alone.length) {
    alone.forEach((n, i) => { n.x = i % ALONE; n.y = Math.floor(i / ALONE); });
    trees.push({ nodes: alone, columns: Math.min(ALONE, alone.length), rows: Math.ceil(alone.length / ALONE) });
  }
  return trees;
}

/** An advancement with all under it. */
export function withChildren(id: string, parents: Map<string, string | undefined>): string[] {
  const out = [id];
  // It grows while it is gone through; one that is there already is in a circle.
  for (const at of out) for (const [child, parent] of parents) if (parent === at && !out.includes(child)) out.push(child);
  return out;
}

/** An ID for a new child, in the folder of its parent; in `namespace` when the parent is one of the game. */
export function childId(parent: string, taken: (id: string) => boolean, namespace: string): string {
  const [ns, path] = parent.split(':', 2);
  const base = `${taken(parent) ? ns : namespace}:${path.includes('/') ? path.slice(0, path.lastIndexOf('/') + 1) : ''}new_advancement`;
  if (!taken(base)) return base;
  for (let i = 2; ; i++) if (!taken(`${base}_${i}`)) return `${base}_${i}`;
}
