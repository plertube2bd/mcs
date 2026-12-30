// The versions of the text component editor (src/text/versions.ts), and what advancements need of them.
import { compareVersions } from '../../text/versions.ts';
export { AUTO, FORMATS, LATEST, VERSIONS, compareVersions, packVersion } from '../../text/versions.ts';

/** True when `version` is `since` or newer. */
export const atLeast = (version: string, since: string) => compareVersions(version, since) >= 0;

/** Folder names of advancements: plural before 1.21. */
export const advancementFolder = (version: string) => (atLeast(version, '1.21') ? 'advancement' : 'advancements');
