/** What text components can do in each version of the game. */

/** The release each of these came with. */
export const SINCE = {
  /** shadow_color */
  shadow: '1.21.4',
  /** click_event and hover_event in place of clickEvent and hoverEvent, and SNBT in place of (strings of) JSON. */
  snbt: '1.21.5',
  /** The click events show_dialog and custom. */
  dialogs: '1.21.6',
  /** Sprites and player heads. */
  objects: '1.21.9',
  /** The fallback of sprites and player heads, and "plain" for NBT. */
  fallbacks: '26.1',
  /** Click events on signs need allow_op_features: true on the sign. */
  signPermission: '26.3',
};
export type Feature = keyof typeof SINCE;

/** The newest version; used where none is given. */
export const LATEST = '26.4';

export function compareVersions(a: string, b: string): number {
  const x = a.split('.').map(Number), y = b.split('.').map(Number);
  for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) - (y[i] ?? 0);
  return 0;
}

/** The setting that takes the version from the pack. */
export const AUTO = 'Auto';

/** The data pack format of each release, newest first. Of those that share one, the newest is meant. */
export const FORMATS: Record<string, number> = {
  '26.4': 129, '26.3': 121, '26.2': 107, '26.1.2': 101, '26.1.1': 101, '26.1': 101, '1.21.11': 94, '1.21.10': 88, '1.21.9': 88, '1.21.8': 81, '1.21.7': 81,
  '1.21.6': 80, '1.21.5': 71, '1.21.4': 61, '1.21.3': 57, '1.21.2': 57, '1.21.1': 48, '1.21': 48, '1.20.6': 41, '1.20.5': 41,
};
export const VERSIONS = Object.keys(FORMATS).sort((a, b) => compareVersions(b, a));

/** The release a pack.mcmeta is for; undefined when it does not say, or is for none of these. */
export function packVersion(meta: unknown, folder?: string): string | undefined {
  const member = (o: unknown, key: string): unknown => (typeof o === 'object' && o !== null ? (o as Record<string, unknown>)[key] : undefined);
  const pack = member(meta, 'pack');
  // An overlay has formats of its own.
  const entries = member(member(meta, 'overlays'), 'entries');
  const overlay = Array.isArray(entries) ? entries.find(e => folder !== undefined && member(e, 'directory') === folder) : undefined;
  if (overlay !== undefined) {
    const version = inRange(member(overlay, 'min_format') ?? rangeEnd(member(overlay, 'formats'), 0), member(overlay, 'max_format') ?? rangeEnd(member(overlay, 'formats'), 1));
    if (version) return version;
  }
  const format = major(member(pack, 'pack_format'));
  if (format !== undefined) return VERSIONS.find(v => FORMATS[v] === format);
  // Since 1.21.9, a pack may only say from which to which.
  return inRange(member(pack, 'min_format'), member(pack, 'max_format'));
}

/** Formats are numbers, or lists of a major and a minor one. */
function major(format: unknown): number | undefined {
  const n: unknown = Array.isArray(format) ? format[0] : format;
  return typeof n === 'number' && Number.isFinite(n) ? Math.floor(n) : undefined;
}

/** The end of [from, to], of {min_inclusive, max_inclusive}, or of a single format. */
function rangeEnd(range: unknown, end: 0 | 1): unknown {
  if (Array.isArray(range)) return range[end];
  if (typeof range === 'object' && range !== null) return (range as Record<string, unknown>)[end ? 'max_inclusive' : 'min_inclusive'];
  return range;
}

/** The oldest release of a range, so that what works there works in all of them. */
function inRange(min: unknown, max: unknown): string | undefined {
  const from = major(min), to = major(max) ?? Infinity;
  if (from === undefined || from < FORMATS[VERSIONS[VERSIONS.length - 1]]) return undefined;
  const format = Math.min(...Object.values(FORMATS).filter(f => f >= from && f <= to));
  return VERSIONS.find(v => FORMATS[v] === format);
}

export const supports = (version: string, feature: Feature) => compareVersions(version, SINCE[feature]) >= 0;
