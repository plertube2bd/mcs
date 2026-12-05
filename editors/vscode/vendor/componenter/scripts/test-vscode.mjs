// Runs test/integration.ts in an installed VS Code with a throw-away profile.
//   node scripts/test-vscode.mjs [path to Code executable]
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as esbuild from 'esbuild';

const candidates = [process.argv[2], process.env.VSCODE_EXE, path.join(process.env.LOCALAPPDATA ?? '', 'Programs/Microsoft VS Code/Code.exe'), 'C:/Program Files/Microsoft VS Code/Code.exe', '/usr/share/code/code', '/Applications/Visual Studio Code.app/Contents/MacOS/Electron'];
const exe = candidates.find((c) => c && fs.existsSync(c));
if (!exe) throw new Error('VS Code not found: pass its path');
await esbuild.build({ entryPoints: ['test/integration.ts'], bundle: true, platform: 'node', format: 'cjs', outfile: 'out-test/integration.js', external: ['vscode'], sourcemap: 'inline', logLevel: 'warning' });

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'icer-'));
const ws = path.join(tmp, 'pack');
const write = (f, s) => { fs.mkdirSync(path.dirname(path.join(ws, f)), { recursive: true }); fs.writeFileSync(path.join(ws, f), s); };
write('pack.mcmeta', JSON.stringify({ pack: { description: 'x', min_format: [94, 0], max_format: [94, 1] } }));
write('data/test/function/a.mcfunction', 'give @s minecraft:stick[food={nutrition:1}] 3\ngive @s apple\n');
write('data/test/recipe/r.json', '{\n  "type": "minecraft:crafting_shapeless",\n  "ingredients": ["minecraft:stick"],\n  "result": {\n    "id": "minecraft:apple"\n  }\n}\n');
write('data/test/enchantment/zap.json', '{}');
const log = path.join(tmp, 'log.txt');
const env = { ...process.env, ITEM_COMPONENTER_LOG: log };
delete env.ELECTRON_RUN_AS_NODE;
for (const k of Object.keys(env)) if (k.startsWith('VSCODE_')) delete env[k];
const r = spawnSync(exe, [ws, `--extensionDevelopmentPath=${process.cwd()}`, `--extensionTestsPath=${path.resolve('out-test/integration.js')}`, `--user-data-dir=${path.join(tmp, 'user')}`, `--extensions-dir=${path.join(tmp, 'ext')}`,
	'--disable-extensions', '--disable-workspace-trust', '--skip-welcome', '--skip-release-notes', '--disable-gpu', '--disable-updates'], { env, encoding: 'utf8', timeout: 120000 });
console.log(fs.existsSync(log) ? fs.readFileSync(log, 'utf8') : `no log\n${r.stdout}\n${r.stderr}`);
try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* VS Code may still hold files */ }
process.exit(r.status ?? 1);
