/** pack.mcmeta for a version of the game: the formats of data packs and resource packs. Nothing of VS Code here. */
import * as jsonc from 'jsonc-parser';

export type Kind = 'data' | 'resource';
/** A major and a minor format; there are no minor ones before 1.21.9. */
export type Format = [number, number];
/** A release or a snapshot, as [id, data pack format, resource pack format, 1 for a snapshot]. */
export type Version = [string, Format, Format, 0 | 1];

/** The first formats (25w31a, for 1.21.9) that the game takes only with min_format and max_format. */
const RANGED: Record<Kind, number> = { data: 82, resource: 65 };

export const formatOf = (v: Version, kind: Kind): Format => (kind === 'data' ? v[1] : v[2]);
export const formatText = ([major, minor]: Format) => (minor ? `${major}.${minor}` : String(major));

const isFormat = (v: unknown): v is Format => Array.isArray(v) && v.length === 2 && v.every((n) => Number.isInteger(n) && n >= 0);
/** The versions in the summary of misode/mcmeta, newest first; undefined when it is something else. */
export function readSummary(json: unknown): Version[] | undefined {
  if (!Array.isArray(json)) return undefined;
  const out = json.map((v): Version => [v?.id, [v?.data_pack_version, v?.data_pack_version_minor ?? 0], [v?.resource_pack_version, v?.resource_pack_version_minor ?? 0], v?.type === 'release' ? 0 : 1]);
  return isVersions(out) ? out : undefined;
}
export const isVersions = (v: unknown): v is Version[] => Array.isArray(v) && v.length > 0 && v.every((x) => Array.isArray(x) && typeof x[0] === 'string' && isFormat(x[1]) && isFormat(x[2]));

/** The versions to offer for what was typed: that one first, then those that start with it, then those that have it. */
export function matching(versions: Version[], typed: string): Version[] {
  const q = typed.trim().toLowerCase();
  const rank = ([id]: Version) => { const x = id.toLowerCase(); return x === q ? 0 : x.startsWith(q) ? 1 : x.includes(q) ? 2 : 3; };
  return q ? versions.map((v) => [rank(v), v] as const).filter(([r]) => r < 3).sort((a, b) => a[0] - b[0]).map(([, v]) => v) : versions;
}

/**
 * The text of a pack.mcmeta that is for this format. A description, and all else that is there, stays; formats of
 * another version go. Undefined when the text is not JSON.
 */
export function fill(text: string, kind: Kind, format: Format, indent = 2, eol = '\n'): string | undefined {
  const errors: jsonc.ParseError[] = [];
  const blank = !text.trim();
  const root: unknown = blank ? {} : jsonc.parse(text, errors, { allowTrailingComma: true });
  if (errors.length || typeof root !== 'object' || root === null || Array.isArray(root)) return undefined;
  const old = (root as Record<string, unknown>).pack;
  const { pack_format: _a, min_format: _b, max_format: _c, supported_formats: _d, description = '', ...rest } = (typeof old === 'object' && old !== null && !Array.isArray(old) ? old : {}) as Record<string, unknown>;
  const [major, minor] = format;
  const pack = {
    pack_format: major,
    // Up to a major format means all of its minor ones.
    ...(major >= RANGED[kind] ? { min_format: minor ? [major, minor] : major, max_format: major } : {}),
    description,
    ...rest,
  };
  const formattingOptions = { insertSpaces: true, tabSize: indent, eol };
  if (blank) return JSON.stringify({ pack }, null, indent).replace(/\n/g, eol) + eol;
  return jsonc.applyEdits(text, jsonc.modify(text, ['pack'], pack, { formattingOptions, getInsertionIndex: () => 0 }));
}
