// Builds the MC# website into site/dist from docs/ (English) and docs/ko/ (Korean).
//   node build.mjs        (run from site/, after npm ci)
import { Marked } from 'marked';
import { readFileSync, writeFileSync, mkdirSync, readdirSync, statSync, existsSync, rmSync, copyFileSync, cpSync } from 'node:fs';
import { join, dirname, relative, posix, basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { highlight, esc } from './lib/highlight.mjs';
import { LANGS, SITE_URL, homePage, pageShell, notFoundPage } from './lib/templates.mjs';

const SITE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(SITE, '..');
const DIST = join(SITE, 'dist');
const REPO = 'https://github.com/plertube2bd/mcs';
const BRANCH = 'main';

rmSync(DIST, { recursive: true, force: true });
mkdirSync(DIST, { recursive: true });

const write = (url, content) => {
  const p = join(DIST, url);
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, content);
};

// ---------------------------------------------------------------- the pages of one language
function listFiles(dir, base = dir) {
  const out = [];
  for (const name of readdirSync(dir).sort()) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) { if (name !== 'ko') out.push(...listFiles(p, base)); } else out.push(relative(base, p).split('\\').join('/'));
  }
  return out;
}

function outUrl(lang, rel) {            // rel: path inside the docs folder ("tutorial/README.md")
  const prefix = lang.code === 'en' ? 'docs/' : 'ko/docs/';
  if (rel.endsWith('README.md')) return prefix + rel.slice(0, -'README.md'.length) + 'index.html';
  if (rel.endsWith('.md')) return prefix + rel.slice(0, -3) + '.html';
  return prefix + rel + '.html';         // viewer page of an example (.mcs / .out)
}

const slugger = () => {
  const seen = new Map();
  return (text) => {
    // GitHub's rule: drop tags, decode the entities marked wrote, drop punctuation, spaces become hyphens (a trailing one stays)
    const plain = text;
    const s = plain.toLowerCase().replace(/[^\p{L}\p{N}\- _]/gu, '').replace(/ /g, '-');
    const n = seen.get(s) ?? 0;
    seen.set(s, n + 1);
    return n ? s + '-' + n : s;
  };
};

// the first paragraph of a page as plain text (for <meta name="description"> and the link preview), at most 160 characters
function describe(src) {
  const lines = src.split('\n');
  let para = [], fence = false;
  for (const raw of lines) {
    const l = raw.trim();
    if (l.startsWith('```')) { fence = !fence; continue; }
    if (fence) continue;
    const skip = !l || l.startsWith('#') || l.startsWith('|') || l.startsWith('<') || l.startsWith('- ') || l.startsWith('>') || /^\d+\. /.test(l);
    if (skip) { if (para.length) break; continue; }
    para.push(l);
  }
  const text = para.join(' ').replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[`*_]/g, '').replace(/\s+/g, ' ').trim();
  if (text.length <= 160) return text;
  const cut = text.slice(0, 157);
  return cut.slice(0, cut.lastIndexOf(' ') > 80 ? cut.lastIndexOf(' ') : 157) + '…';
}

const SAFE_TAGS = new Set(['details', 'summary', 'kbd', 'sub', 'sup', 'br']);
function safeHtml(text) {
  const tags = [...text.matchAll(/<(\/?)([A-Za-z][\w-]*)([^<>]*)>/g)];
  if (!tags.length) return false;
  // everything that looks like a tag must be allowed, and a tag may carry no attributes (an a tag only an id or name)
  if (/<[A-Za-z\/]/.test(text.replace(/<(\/?)([A-Za-z][\w-]*)([^<>]*)>/g, ''))) return false;
  return tags.every(([, , name, attrs]) => {
    const n = name.toLowerCase();
    if (SAFE_TAGS.has(n)) return /^\s*\/?$/.test(attrs);
    if (n === 'a') return /^\s+(id|name)="[\w-]+"\s*$/.test(attrs) || /^$/.test(attrs.trim());
    return false;
  });
}

function pageFor(lang) {
  const docsDir = join(ROOT, lang.docsDir);
  const files = listFiles(docsDir);
  const mds = files.filter((f) => f.endsWith('.md'));
  const examples = files.filter((f) => /(^|\/)examples\/[^/]+\.(mcs|out)$/.test(f));
  const pages = new Map();             // rel → { rel, url, title, html, toc, sections }

  // links: relative to the page, rewritten for the site
  function resolveLink(href, rel, fromUrl) {
    if (/^(https?:|mailto:|tel:)/.test(href) || href.startsWith('#')) return href;
    const [pathPart, anchor] = href.split('#');
    const hash = anchor ? '#' + anchor : '';
    const target = posix.normalize(posix.join(lang.docsDir, posix.dirname(rel), pathPart));
    const relUrl = (u) => posix.relative(posix.dirname(fromUrl), u);
    const base = lang.docsDir + '/';
    if (target.startsWith(base)) {
      const r = target.slice(base.length);
      if (r.endsWith('.md') && pages.has(r)) return relUrl(outUrl(lang, r)) + hash;
      if (examples.includes(r)) return relUrl(outUrl(lang, r)) + hash;
    } else if (lang.code === 'en' && target.startsWith('docs/ko/') && target.endsWith('.md')) {
      return relUrl(outUrl(LANGS.ko, target.slice('docs/ko/'.length))) + hash;
    } else if (lang.code === 'ko' && target === 'docs/api.md') {
      return relUrl(outUrl(lang, 'api.md')) + hash;                           // shown inside the Korean navigation
    } else if (lang.code === 'ko' && target.startsWith('docs/') && target.endsWith('.md')) {
      return relUrl(outUrl(LANGS.en, target.slice('docs/'.length))) + hash;   // an English-only page
    }
    const isDir = pathPart.endsWith('/') || !/\.[A-Za-z0-9]+$/.test(pathPart);
    return REPO + '/' + (isDir ? 'tree' : 'blob') + '/' + BRANCH + '/' + target.replace(/\/$/, '') + hash;
  }

  // pass 1: titles (links need to know which pages exist)
  // the API reference is generated from the compiler and exists in English only: the Korean site shows it too,
  // inside the Korean navigation, so that reading it does not switch the site to English
  const sources = new Map(mds.map((rel) => [rel, join(docsDir, rel)]));
  if (lang.code !== 'en' && !sources.has('api.md')) sources.set('api.md', join(ROOT, 'docs', 'api.md'));
  for (const [rel, file] of sources) {
    const src = readFileSync(file, 'utf8');
    const title = (/^#\s+(.+)$/m.exec(src)?.[1] ?? basename(rel, '.md')).replace(/[\x60*_]/g, '');
    pages.set(rel, { rel, url: outUrl(lang, rel), title, description: describe(src), src, html: '', toc: [], sections: [] });
  }
  // pass 2: render
  for (const p of pages.values()) {
    const slug = slugger();
    let cur = null;
    const renderer = {
      heading({ tokens, depth, text }) {
        const inner = this.parser.parseInline(tokens);
        const id = slug(text.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[\x60*]/g, ''));
        const plain = inner.replace(/<[^>]+>/g, '');
        if (depth === 2 || depth === 3) p.toc.push({ depth, id, text: plain });
        if (depth <= 3) { cur = { heading: plain, id, text: '' }; p.sections.push(cur); }
        return '<h' + depth + ' id="' + id + '"><a class="anchor" href="#' + id + '" aria-label="link to this section">#</a>' + inner + '</h' + depth + '>\n';
      },
      code({ text, lang: l }) {
        const language = (l || '').split(/\s/)[0];
        if (cur) cur.text += ' ' + text;
        return '<pre class="code" data-lang="' + esc(language) + '"><code>' + highlight(text, language) + '</code></pre>\n';
      },
      link({ href, title, tokens }) {
        const inner = this.parser.parseInline(tokens);
        const t = title ? ' title="' + esc(title) + '"' : '';
        return '<a href="' + esc(resolveLink(href, p.rel, p.url)) + '"' + t + '>' + inner + '</a>';
      },
      // recordings and pictures: docs/media is copied to dist/media
      image({ href, text }) {
        const target = posix.normalize(posix.join(lang.docsDir, posix.dirname(p.rel), href));
        if (!target.startsWith('docs/media/')) throw new Error(p.rel + ': pictures belong in docs/media (' + href + ')');
        const data = readFileSync(join(ROOT, target));       // the size from the GIF header keeps the text from jumping when it loads
        const size = data.toString('latin1', 0, 3) === 'GIF' ? ' width="' + data.readUInt16LE(6) + '" height="' + data.readUInt16LE(8) + '"' : '';
        return '<img src="' + esc(posix.relative(posix.dirname(p.url), target.slice('docs/'.length))) + '" alt="' + esc(text) + '"' + size + ' loading="lazy">';
      },
      // raw HTML: only <details>, <summary>, <kbd>, <sub>, <sup>, <br> and <a id="…"></a> anchors pass through;
      // anything else ("<T>" in a heading, a stray tag) is shown as text
      html({ text }) { return safeHtml(text) ? text : esc(text); },
      table(token) {
        const al = (i) => (token.align[i] ? ' style="text-align:' + token.align[i] + '"' : '');
        const head = token.header.map((c, i) => '<th' + al(i) + '>' + this.parser.parseInline(c.tokens) + '</th>').join('');
        const rows = token.rows.map((r) => '<tr>' + r.map((c, i) => '<td' + al(i) + '>' + this.parser.parseInline(c.tokens) + '</td>').join('') + '</tr>').join('\n');
        return '<div class="table-wrap"><table><thead><tr>' + head + '</tr></thead><tbody>\n' + rows + '\n</tbody></table></div>\n';
      },
      text(token) {
        const t = token.tokens ? this.parser.parseInline(token.tokens) : esc(token.text);
        if (cur) cur.text += ' ' + t.replace(/<[^>]+>/g, '');
        return t;
      },
    };
    p.html = new Marked({ gfm: true, renderer }).parse(p.src);
    if (p.rel === 'api.md' && lang.code !== 'en') p.html = '<p class="file-note">' + esc(lang.t.apiNote) + '</p>' + p.html;
    delete p.src;
  }

  // example viewer pages
  const exampleViews = examples.map((rel) => {
    const code = readFileSync(join(docsDir, rel), 'utf8');
    const isMcs = rel.endsWith('.mcs');
    const html = '<p class="file-note">' + esc(lang.docsDir + '/' + rel) + '</p><pre class="code" data-lang="' + (isMcs ? 'mcs' : 'output') + '"><code>' + highlight(code, isMcs ? 'csharp' : '') + '</code></pre>' +
      '<p><a href="' + REPO + '/blob/' + BRANCH + '/' + lang.docsDir + '/' + rel + '">' + lang.t.viewOnGithub + '</a></p>';
    return { rel, url: outUrl(lang, rel), title: basename(rel), html, toc: [], sections: [], example: true };
  });
  return { pages, exampleViews };
}

// ---------------------------------------------------------------- navigation
function navFor(lang, pages) {
  const groups = lang.nav.map((g) => ({ title: g.title, items: g.items.filter((r) => pages.has(r)).map((r) => ({ rel: r, title: pages.get(r).title })) }));
  const used = new Set(groups.flatMap((g) => g.items.map((i) => i.rel)));
  const rest = [...pages.keys()].filter((r) => !used.has(r));
  if (rest.length) groups.push({ title: lang.t.more, items: rest.map((r) => ({ rel: r, title: pages.get(r).title })) });
  return groups;
}

// ---------------------------------------------------------------- build both languages
const built = {};
for (const lang of Object.values(LANGS)) built[lang.code] = { lang, ...pageFor(lang) };

const demo = JSON.parse(readFileSync(join(SITE, 'data/home-demo.json'), 'utf8'));
const searchIndex = { en: [], ko: [] };

// `methods` methods in a row of a cookbook program: from the line that starts with `start` to the last closing brace, without the indentation
function excerpt(lang, file, start, methods = 1) {
  const lines = readFileSync(join(ROOT, lang.docsDir, 'cookbook/examples', file + '.mcs'), 'utf8').split('\n');
  const from = lines.findIndex((l) => l.trim().startsWith(start));
  if (from < 0) throw new Error(file + '.mcs: no line starts with ' + start);
  const pad = lines[from].match(/^ */)[0];
  let to = from;
  for (let i = 0; i < methods; i++) to = lines.indexOf(pad + '}', to + 1);
  return lines.slice(from, to + 1).map((l) => l.slice(pad.length)).join('\n');
}

for (const code of Object.keys(built)) {
  const { lang, pages, exampleViews } = built[code];
  const nav = navFor(lang, pages);
  const other = built[code === 'en' ? 'ko' : 'en'];
  for (const p of [...pages.values(), ...exampleViews]) {
    const has = other.pages.has(p.rel) || other.exampleViews.some((e) => e.rel === p.rel);
    const counterpart = has ? outUrl(other.lang, p.rel) : null;
    write(p.url, pageShell({ lang, other: other.lang, page: p, nav, counterpart }));
  }
  for (const p of pages.values()) {
    for (const s of p.sections) {
      searchIndex[code].push({ t: p.title, h: s.heading, u: p.url + '#' + s.id, x: s.text.replace(/\s+/g, ' ').trim().slice(0, 1200) });
    }
  }
  write(lang.homeUrl, homePage({ lang, other: other.lang, demo, nav, excerpt }));
}
write('search-en.json', JSON.stringify(searchIndex.en));
write('search-ko.json', JSON.stringify(searchIndex.ko));

// ---------------------------------------------------------------- for crawlers: sitemap.xml, robots.txt, 404.html
{
  const abs = (url) => SITE_URL + url.replace(/index\.html$/, '');
  const entries = [];
  for (const code of Object.keys(built)) {
    const { pages } = built[code];
    const otherB = built[code === 'en' ? 'ko' : 'en'];
    entries.push({ code, url: built[code].lang.homeUrl, alt: { en: 'index.html', ko: 'ko/index.html' } });
    for (const p of pages.values()) {
      // the Korean copy of the English-only API reference is not listed: its canonical page is the English one
      if (p.rel === 'api.md' && code !== 'en') continue;
      const alt = otherB.pages.has(p.rel) && !(p.rel === 'api.md') ? { [code]: p.url, [otherB.lang.code]: otherB.pages.get(p.rel).url } : null;
      entries.push({ code, url: p.url, alt });
    }
  }
  const xml = ['<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">'];
  for (const e of entries.sort((a, b) => a.url.localeCompare(b.url))) {
    xml.push('  <url><loc>' + abs(e.url) + '</loc>' + (e.alt
      ? [...Object.entries(e.alt), ['x-default', e.alt.en]].map(([c, u]) => '<xhtml:link rel="alternate" hreflang="' + c + '" href="' + abs(u) + '"/>').join('') : '') + '</url>');
  }
  xml.push('</urlset>', '');
  write('sitemap.xml', xml.join('\n'));
  write('robots.txt', 'User-agent: *\nAllow: /\n\nSitemap: ' + SITE_URL + 'sitemap.xml\n');
  write('404.html', notFoundPage());
}

// ---------------------------------------------------------------- assets
for (const f of ['style.css', 'app.js', 'logo.png']) copyFileSync(join(SITE, 'src', f), join(DIST, f));
cpSync(join(ROOT, 'docs/media'), join(DIST, 'media'), { recursive: true });
write('.nojekyll', '');
const count = Object.values(built).reduce((n, b) => n + b.pages.size + b.exampleViews.length, 0);
console.log('built ' + count + ' pages into ' + relative(process.cwd(), DIST));
