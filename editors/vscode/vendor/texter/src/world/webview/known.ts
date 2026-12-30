/** Short names for what the pages draw, to see whether it is the same as before: a large file is written out once for each change, and not each time that is asked. */
const names = new WeakMap<object, string>(), last: { text: string; name: string }[] = [];
let count = 0;
/** The same for values that are the same. They are not changed in place. */
export function nameFor(v: unknown): string {
  if (typeof v !== 'object' || v === null) return JSON.stringify(v) ?? '';
  let name = names.get(v);
  if (name !== undefined) return name;
  const text = JSON.stringify(v);
  if (text.length < 200) name = text;
  else {
    const known = last.find((x) => x.text === text);
    name = known?.name ?? `#${++count}`;
    if (!known) { last.unshift({ text, name }); last.length = Math.min(last.length, 24); }
  }
  names.set(v, name);
  return name;
}
