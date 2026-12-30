/** What a datapack declares or uses, gathered from its files: offered when completing. */

export interface ProjectFacts {
  objectives: string[];
  holders: string[];
  tags: string[];
  teams: string[];
  storages: string[];
  /** Paths used under each storage. */
  storagePaths: Record<string, string[]>;
  functions: string[];
  dialogs: string[];
  /** Translation keys of the pack's own language files. */
  lang: string[];
  /** The sounds of its resource packs, by the names in their sounds.json. */
  sounds: string[];
}

export const NO_FACTS: ProjectFacts = { objectives: [], holders: [], tags: [], teams: [], storages: [], storagePaths: {}, functions: [], dialogs: [], lang: [], sounds: [] };

const ID = '[a-z0-9_.-]+:[a-z0-9_./-]*';
const NAME = '[^\\s@*$][^\\s]*';
const isSelector = (s: string) => s.startsWith('@') || s === '*' || s.includes('$(');

/** What a function says, line by line. */
export function factsOfFunction(source: string): ProjectFacts {
  const facts = emptyFacts();
  // Lines that go on with a backslash are one command.
  const text = source.replace(/\\\s*\r?\n\s*/g, '');
  const all = (pattern: string, each: (m: RegExpExecArray) => void) => {
    for (const m of text.matchAll(new RegExp(pattern, 'gm'))) each(m);
  };
  const holder = (name: string | undefined) => { if (name && !isSelector(name)) facts.holders.push(name); };
  const objective = (name: string | undefined) => { if (name && !name.includes('$(')) facts.objectives.push(name); };
  all('scoreboard objectives add (\\S+)', m => objective(m[1]));
  all('scoreboard players (?:set|add|remove|get|enable|reset|display (?:name|numberformat)) (\\S+)(?: (\\S+))?', m => { holder(m[1]); if (m[2] && !/^-?\d/.test(m[2])) objective(m[2]); });
  all('scoreboard players operation (\\S+) (\\S+) \\S+ (\\S+) (\\S+)', m => { holder(m[1]); objective(m[2]); holder(m[3]); objective(m[4]); });
  all('(?:if|unless) score (\\S+) (\\S+)', m => { holder(m[1]); objective(m[2]); });
  all('(?:result|success) score (\\S+) (\\S+)', m => { holder(m[1]); objective(m[2]); });
  all('(?:if|unless) score \\S+ \\S+ (?:[<>=]+) (\\S+) (\\S+)', m => { holder(m[1]); objective(m[2]); });
  all(`\\btag \\S+ add (${NAME})`, m => facts.tags.push(m[1]));
  all('[[,]\\s*tag\\s*=\\s*!?\\s*([\\w.+-]+)', m => facts.tags.push(m[1]));
  all('\\bteam add (\\S+)', m => facts.teams.push(m[1]));
  all('[[,]\\s*team\\s*=\\s*!?\\s*([\\w.+-]+)', m => facts.teams.push(m[1]));
  all(`\\bstorage (${ID})(?: ([^\\s]+))?`, m => {
    facts.storages.push(m[1]);
    const path = m[2];
    if (path && /^[^\s{\[]/.test(path) && !/^(set|merge|append|prepend|insert|remove|value|from|string)$/.test(path)) (facts.storagePaths[m[1]] ??= []).push(path);
  });
  return facts;
}

/** The ID of a file of a datapack, for those that are offered: functions and dialogs. */
export function idOfFile(path: string): { kind: 'functions' | 'dialogs'; id: string } | undefined {
  const m = /(?:^|\/)data\/([^/]+)\/(functions?|dialog)\/(.+)\.(mcfunction|json)$/.exec(path);
  if (!m) return undefined;
  if (m[2] === 'dialog' && m[4] === 'json') return { kind: 'dialogs', id: `${m[1]}:${m[3]}` };
  if (m[2] !== 'dialog' && m[4] === 'mcfunction') return { kind: 'functions', id: `${m[1]}:${m[3]}` };
  return undefined;
}

export function emptyFacts(): ProjectFacts {
  return { objectives: [], holders: [], tags: [], teams: [], storages: [], storagePaths: {}, functions: [], dialogs: [], lang: [], sounds: [] };
}

/** All of them together, each once. */
export function mergeFacts(all: Iterable<ProjectFacts>): ProjectFacts {
  const sets = new Map<keyof ProjectFacts, Set<string>>();
  const paths = new Map<string, Set<string>>();
  for (const f of all) {
    for (const [key, value] of Object.entries(f) as [keyof ProjectFacts, unknown][]) {
      if (Array.isArray(value)) {
        let set = sets.get(key);
        if (!set) sets.set(key, set = new Set());
        for (const v of value) set.add(v);
      }
    }
    for (const [storage, list] of Object.entries(f.storagePaths)) {
      let set = paths.get(storage);
      if (!set) paths.set(storage, set = new Set());
      for (const p of list) set.add(p);
    }
  }
  const list = (key: keyof ProjectFacts) => [...(sets.get(key) ?? [])].sort();
  return {
    objectives: list('objectives'), holders: list('holders'), tags: list('tags'), teams: list('teams'), storages: list('storages'),
    storagePaths: Object.fromEntries([...paths].map(([k, v]) => [k, [...v]])), functions: list('functions'), dialogs: list('dialogs'), lang: list('lang'), sounds: list('sounds'),
  };
}
