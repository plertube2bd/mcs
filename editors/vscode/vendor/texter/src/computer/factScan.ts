/** Names for the calculator's Score and Storage dialogs. */
export interface Facts {
  objectives: string[];
  holders: string[];
  storages: string[];
  storagePaths: Record<string, string[]>;
}

/** The score and storage providers already written in a context provider file. */
export function factsOfProvider(json: unknown): Facts {
  const f: Facts = { objectives: [], holders: [], storages: [], storagePaths: {} };
  const visit = (v: unknown) => {
    if (Array.isArray(v)) { v.forEach(visit); return; }
    if (!v || typeof v !== 'object') return;
    const o = v as Record<string, unknown>;
    const t = typeof o.type === 'string' ? o.type.replace(/^minecraft:/, '') : '';
    if (t === 'score' && typeof o.score === 'string') {
      f.objectives.push(o.score);
      const tg = o.target as Record<string, unknown> | string;
      if (tg && typeof tg === 'object' && typeof tg.name === 'string') f.holders.push(tg.name);
    }
    if (t === 'storage' && typeof o.storage === 'string') {
      f.storages.push(o.storage);
      if (typeof o.path === 'string') (f.storagePaths[o.storage] ??= []).push(o.path);
    }
    Object.values(o).forEach(visit);
  };
  visit(json);
  return f;
}
