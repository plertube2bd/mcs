/**
 * A provider inside of another JSON file, such as a score of a predicate, or a condition in one: where it is, followed through what else
 * changes in the file.
 */
export type JsonPath = (string | number)[];

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
/** What the calculator can edit: a number, the ID of a provider, or a provider written out. */
export const isProviderValue = (v: unknown) => typeof v === 'number' || typeof v === 'string' || (isObject(v) && typeof v.type === 'string');

export function valueAt(root: unknown, path: JsonPath): unknown {
  let v = root;
  for (const key of path) {
    if (Array.isArray(v) ? typeof key !== 'number' : !isObject(v)) return undefined;
    v = Object.prototype.hasOwnProperty.call(v, key) ? (v as Record<string | number, unknown>)[key] : undefined;
  }
  return v;
}

/** `root` with another value at a path that is there. */
export function withValue(root: unknown, path: JsonPath, value: unknown): unknown {
  if (!path.length) return value;
  const [key, ...rest] = path;
  const copy = (Array.isArray(root) ? [...root] : { ...(root as object) }) as Record<string | number, unknown>;
  copy[key] = withValue(copy[key], rest, value);
  return copy;
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/**
 * Where the provider is now that was `before` at `path`; undefined when it is gone. Something put in front of it in a
 * list moves it: then it is found by what it is, if only one is like it. A bare number or ID is too common for that.
 */
export function followPart(root: unknown, path: JsonPath, before: unknown, valid: (v: unknown) => boolean = isProviderValue): JsonPath | undefined {
  const at = valueAt(root, path);
  if (before === undefined || same(at, before)) return valid(at) ? path : undefined;
  if (typeof before === 'object' && before !== null) {
    const name = path.filter((k) => typeof k === 'string').at(-1);
    const found: JsonPath[] = [];
    const look = (v: unknown, p: JsonPath) => {
      if (same(v, before) && p.filter((k) => typeof k === 'string').at(-1) === name) { found.push(p); return; }
      if (Array.isArray(v)) v.forEach((x, i) => look(x, [...p, i]));
      else if (isObject(v)) for (const [k, x] of Object.entries(v)) look(x, [...p, k]);
    };
    look(root, []);
    if (found.length === 1) return found[0];
  }
  return valid(at) ? path : undefined;
}

/** In a few words, for a title: "scores.hello". */
export const partName = (path: JsonPath) => path.filter((k) => typeof k === 'string').slice(-2).join('.');
