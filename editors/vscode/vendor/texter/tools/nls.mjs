/**
 * Every language of the extension is one file in lang/ (en_us.json, ko_kr.json, …), named as in
 * Minecraft. VS Code reads the texts of package.json (command names, settings, the description)
 * only from package.nls.json and package.nls.<locale>.json, so the build writes those from the
 * `package.` keys of each file, and lists the files as the choices of the language setting.
 * Adding lang/<code>.json and building is all it takes to add a language.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ENGLISH = 'en_us';
const SETTING = 'mcsTexter.language';
const FILE = /^[a-z]{2,3}_[a-z0-9]{2,4}\.json$/;
/** VS Code's locales that keep their region; the others are the language alone (ja_jp → ja). */
const REGIONAL = new Set(['zh_cn', 'zh_tw', 'pt_br']);

export function vscodeLocale(code) {
  return REGIONAL.has(code) ? code.replace('_', '-') : code.split('_')[0];
}

export function languageCodes(root) {
  const codes = fs.readdirSync(path.join(root, 'lang')).filter(f => FILE.test(f)).map(f => f.slice(0, -5)).sort();
  return [ENGLISH, ...codes.filter(c => c !== ENGLISH)];
}

function writeIfChanged(file, text) {
  if (!fs.existsSync(file) || fs.readFileSync(file, 'utf8') !== text) fs.writeFileSync(file, text);
}

export function writeNls(root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')) {
  const codes = languageCodes(root);
  const names = [];
  const written = new Set();
  for (const code of codes) {
    const all = JSON.parse(fs.readFileSync(path.join(root, 'lang', code + '.json'), 'utf8'));
    names.push(all['language.name'] ?? code);
    const own = Object.fromEntries(Object.entries(all).filter(([k]) => k.startsWith('package.')).map(([k, v]) => [k.slice('package.'.length), v]));
    const out = code === ENGLISH ? 'package.nls.json' : `package.nls.${vscodeLocale(code)}.json`;
    written.add(out);
    writeIfChanged(path.join(root, out), JSON.stringify(own, null, 2) + '\n');
  }
  // Files of a language whose lang file was removed.
  for (const f of fs.readdirSync(root)) if (/^package\.nls\.[a-z-]+\.json$/.test(f) && !written.has(f)) fs.unlinkSync(path.join(root, f));

  // The language setting offers every file.
  const manifest = path.join(root, 'package.json');
  const text = fs.readFileSync(manifest, 'utf8');
  const pkg = JSON.parse(text);
  const setting = pkg.contributes.configuration.properties?.[SETTING]
    ?? [].concat(pkg.contributes.configuration).map(c => c.properties?.[SETTING]).find(Boolean);
  setting.enum = ['auto', ...codes];
  setting.enumItemLabels = ['Auto', ...names];
  setting.enumDescriptions = ['%cfg.language.auto%', ...codes.map(c => c)];
  const indent = /^\{\r?\n(\s+)/.exec(text)?.[1] ?? '  ';
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  writeIfChanged(manifest, JSON.stringify(pkg, null, indent).replace(/\n/g, eol) + eol);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) writeNls();
