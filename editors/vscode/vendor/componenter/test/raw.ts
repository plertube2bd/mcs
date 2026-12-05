import fs from 'node:fs';
import path from 'node:path';
import type { RawData } from '../src/core/data.ts';

const load = (n: string) => JSON.parse(fs.readFileSync(path.join(process.cwd(), 'data', `${n}.json`), 'utf8'));
export const raw: RawData = { schema: load('schema'), registries: load('registries'), items: load('items'), blocks: load('blocks') };
