import { posix } from 'node:path';
import { highlight, esc } from './highlight.mjs';

const REPO = 'https://github.com/plertube2bd/mcs';
export const SITE_URL = 'https://plertube2bd.github.io/mcs/';
const CH = ['01-first-pack', '02-variables', '03-order', '04-decimals', '05-classes', '06-context', '07-compile-time', '08-testing', '09-waiting', '10-update', '11-speed', '12-later'].map((c) => 'tutorial/' + c + '.md');

const navFor = (t) => [
  { title: t.nStart, items: ['intro.md', 'intro-advanced.md'] },
  { title: t.nTutorial, items: ['tutorial/README.md', ...CH] },
  { title: t.nReference, items: ['language.md', 'libraries.md', 'api.md', 'spec.md'] },
  { title: t.nTools, items: ['compiling.md', 'runtime.md', 'resourcepack.md', 'mpost.md', 'benchmarks.md'] },
  { title: t.nCookbook, items: ['cookbook/README.md'] },
];

const en = {
  t: {
    htmlLang: 'en', siteName: 'MC#', tagline: 'C#-style code that compiles to a vanilla Minecraft datapack',
    docs: 'Docs', tutorial: 'Tutorial', api: 'API', github: 'GitHub', search: 'Search the docs', searchLabel: 'Search',
    noResults: 'Nothing found. Try a shorter word, or a command or type name.', otherLang: '한국어', menu: 'Contents', onThisPage: 'On this page',
    viewOnGithub: 'View on GitHub', editOnGithub: 'Open this page on GitHub', more: 'More', skip: 'Skip to content',
    nStart: 'Start', nTutorial: 'Tutorial', nReference: 'Reference', nTools: 'Build and run', nCookbook: 'Cookbook',
    heroTitle: 'Write C#-style code. Get a vanilla Minecraft datapack.',
    heroLede: 'MC# compiles to plain .mcfunction files for Minecraft Java 1.20.1 – 26.4.1. What it builds runs on a vanilla server, with no mod.',
    demoSource: 'r08_physics.mcs', demoOut: 'Commands from the selected line', demoHint: 'Select a line of code to see the commands it became.',
    demoGame: 'Recorded in Minecraft 26.4.1', demoAlt: 'Twenty-four blocks fly up, fall and bounce off the floor and the walls of an arena.', fullCode: 'Full program', play: 'Play', pause: 'Pause',
    scenesTitle: 'Control the game from code', scenes: [
      ['r09_turret', 'public void Think()', 9, 'Enemies and targeting', 'The turret picks the nearest enemy, turns to it, and shoots when it has reloaded. Each turret keeps its own reload time.', 'Two turrets shoot at husks that walk toward a villager.'],
      ['r10_camera', '[OnTrigger("intro")]', 10, 'Cutscene camera', 'The camera follows a walking character. Wait pauses the scene, not the server, and Reset gives the player their view back.', 'The camera moves around a character who walks to a gate, then a title appears.'],
      ['r11_hitscan', '[OnRightClick(', 11, 'Raycasts and weapons', 'One Ray.Cast tells you what the player is aiming at and exactly where it was hit. The rest is damage, particles and a cooldown.', 'First-person view: the player shoots a row of husks one by one.'],
    ],
    installTitle: 'Install and run', installNote: 'About 60 MB, no questions, nothing else to install: .NET and Python are included. Open a new terminal afterwards.',
    install: [['Linux', 'curl -fsSL https://raw.githubusercontent.com/plertube2bd/mcs/main/install.sh | bash'], ['macOS', 'curl -fsSL https://raw.githubusercontent.com/plertube2bd/mcs/main/install.zsh | zsh'], ['Windows', 'Download install.cmd and double-click it', 'https://github.com/plertube2bd/mcs/releases/latest/download/install.cmd']],
    firstRun: 'echo \'public static void Main() { m.Console.WriteLine("hi"); }\' > hello.mcs && mcs run hello.mcs',
    newsTitle: 'New in MC# 3.9', news: [
      ['libraries.md', 'recipelib-lootlib-advancementlib', 'Recipes, loot tables and advancements in code', 'Describe them in static fields. The compiler writes the JSON for each version and checks every ID.'],
      ['libraries.md', 'testlib', 'Tests for your datapack', 'Write [Test] methods with Assert.Equal, and mcs test runs them in the simulator on every version.'],
    ],
    readTitle: 'Read the docs',
    entries: [
      ['tutorial/README.md', 'Tutorial', 'Twelve chapters, from your first pack to timers and zones. Every example is a test.'],
      ['intro.md', 'Introduction', 'What MC# is and how a program becomes a datapack.'],
      ['language.md', 'Language guide', 'Types, classes, entities, execute chains, waiting.'],
      ['libraries.md', 'Libraries', 'Players, displays, 3D models, cutscenes, text and more.'],
      ['api.md', 'API reference', 'Every method and enum value, generated from the compiler.'],
      ['benchmarks.md', 'Benchmarks', 'Speed on par with JMC and Sandstone, with about half the source code.'],
      ['spec.md', 'Specification', 'The exact rules of the language.'],
      ['compiling.md', 'Compiling and testing', 'Project files, options, the simulator and the test runner.'],
      ['runtime.md', 'Runtime mod', 'The optional mod that makes packs faster on 26.1+.'],
      ['resourcepack.md', 'Resource packs', 'Post effects and shaders from your project.'],
      ['mpost.md', 'M-POST', 'Send scores from the datapack to a shader.'],
      ['cookbook/README.md', 'Cookbook', 'Complete small programs: physics, turrets, cameras, shops, waves.'],
    ],
    communityTitle: 'Recommended tools', community: [['MC# for Claude Code', 'This project\'s plugin for Claude Code: teaches Claude the language and its libraries, so that it writes MC# instead of raw asm commands. /mcs <task> writes code, /mcs check finds asm that has an API.', SITE_URL + 'docs/compiling.html#11-claude-code'], ['MC# Library Support', 'A VS Code extension by commandberry: syntax highlighting, Core API completion and documentation on hover. Made by a community member, not by this project. Needs Microsoft\'s VS Code 1.150 or newer.', 'https://marketplace.visualstudio.com/items?itemName=commandberry.mcsharpsupport']],
    footer: 'MC# is open source.', navLabel: { 'intro.md': 'Introduction', 'intro-advanced.md': 'Technical overview' },
  },
  homeUrl: 'index.html', code: 'en', docsDir: 'docs',
};
en.nav = navFor(en.t);

const ko = {
  t: {
    htmlLang: 'ko', siteName: 'MC#', tagline: 'C#처럼 쓰면 마인크래프트 바닐라 데이터팩이 되는 언어',
    docs: '문서', tutorial: '튜토리얼', api: 'API', github: 'GitHub', search: '문서 검색', searchLabel: '검색',
    noResults: '찾지 못했습니다. 더 짧은 단어나 명령어, 타입 이름으로 찾아 보세요.', otherLang: 'English', menu: '목차', onThisPage: '이 문서에서',
    viewOnGithub: 'GitHub에서 보기', editOnGithub: 'GitHub에서 이 문서 열기', more: '기타', skip: '본문으로 건너뛰기',
    nStart: '시작', nTutorial: '튜토리얼', nReference: '레퍼런스', nTools: '빌드와 실행', nCookbook: '쿡북',
    heroTitle: 'C#처럼 쓰면, 바닐라 마인크래프트 데이터팩이 됩니다.',
    heroLede: 'MC#은 Minecraft Java 1.20.1 – 26.4.1용 평범한 .mcfunction 파일로 컴파일됩니다. 결과물은 모드 없이 바닐라 서버에서 돌아갑니다.',
    demoSource: 'r08_physics.mcs', demoOut: '선택한 줄이 만든 명령어', demoHint: '코드의 한 줄을 선택하면 그 줄이 만든 명령어가 보입니다.',
    demoGame: 'Minecraft 26.4.1에서 녹화', demoAlt: '블록 24개가 솟아올랐다가 떨어지며 경기장 바닥과 벽에 튕깁니다.', fullCode: '전체 코드', play: '재생', pause: '일시정지',
    scenesTitle: '코드로 게임을 조종하기', scenes: [
      ['r09_turret', 'public void Think()', 9, '적과 조준', '포탑이 가장 가까운 적을 골라 몸을 돌리고, 장전이 끝나면 쏩니다. 장전 시간은 포탑마다 따로 셉니다.', '포탑 두 개가 주민에게 다가오는 허스크를 쏩니다.'],
      ['r10_camera', '[OnTrigger("intro")]', 10, '컷신 카메라', '걸어가는 캐릭터를 카메라가 따라갑니다. Wait는 서버가 아니라 장면만 멈추고, Reset은 플레이어의 원래 시점을 돌려줍니다.', '문으로 걸어가는 캐릭터 주위를 카메라가 돌고, 이어서 제목이 나타납니다.'],
      ['r11_hitscan', '[OnRightClick(', 11, '레이캐스트와 무기', 'Ray.Cast 한 번이면 플레이어가 무엇을 겨누는지, 정확히 어디에 맞았는지 알 수 있습니다. 나머지는 피해, 파티클, 쿨다운입니다.', '1인칭 시점에서 줄지어 선 허스크를 하나씩 쏩니다.'],
    ],
    installTitle: '설치하고 실행하기', installNote: '약 60 MB이고, 묻는 것도 따로 설치할 것도 없습니다. .NET과 Python이 들어 있습니다. 설치한 뒤 터미널을 새로 여세요.',
    install: [['Linux', 'curl -fsSL https://raw.githubusercontent.com/plertube2bd/mcs/main/install.sh | bash'], ['macOS', 'curl -fsSL https://raw.githubusercontent.com/plertube2bd/mcs/main/install.zsh | zsh'], ['Windows', 'install.cmd 내려받아 더블 클릭', 'https://github.com/plertube2bd/mcs/releases/latest/download/install.cmd']],
    firstRun: 'echo \'public static void Main() { m.Console.WriteLine("hi"); }\' > hello.mcs && mcs run hello.mcs',
    newsTitle: 'MC# 3.9의 새 기능', news: [
      ['libraries.md', 'recipelib-lootlib-advancementlib', '코드로 쓰는 레시피, 전리품, 발전 과제', '정적 필드로 쓰면 컴파일러가 버전마다 알맞은 JSON을 만들고 모든 ID를 검사합니다.'],
      ['libraries.md', 'testlib', '데이터팩 테스트', '[Test] 메서드에 Assert.Equal을 쓰면 mcs test가 모든 버전에서 시뮬레이터로 실행합니다.'],
    ],
    readTitle: '문서 읽기',
    entries: [
      ['tutorial/README.md', '튜토리얼', '첫 데이터팩부터 타이머와 구역까지 12장. 모든 예제가 테스트입니다.'],
      ['intro.md', '소개', 'MC#이 무엇이고, 프로그램이 어떻게 데이터팩이 되는지.'],
      ['language.md', '언어 가이드', '타입, 클래스, 엔티티, execute 체인, 기다리기.'],
      ['libraries.md', '라이브러리', '플레이어, 디스플레이, 3D 모델, 컷신, 텍스트 등.'],
      ['api.md', 'API 레퍼런스', '모든 메서드와 enum 값. 컴파일러에서 생성합니다.'],
      ['benchmarks.md', '벤치마크', 'JMC, Sandstone과 비슷한 속도, 절반 정도의 소스 코드.'],
      ['spec.md', '명세', '언어의 정확한 규칙.'],
      ['compiling.md', '컴파일과 테스트', '프로젝트 파일, 옵션, 시뮬레이터, 테스트 러너.'],
      ['runtime.md', '런타임 모드', '26.1+에서 팩을 더 빠르게 하는 선택 모드.'],
      ['resourcepack.md', '리소스팩', '프로젝트에서 후처리 효과와 셰이더 만들기.'],
      ['mpost.md', 'M-POST', '데이터팩의 점수를 셰이더로 보내기.'],
      ['cookbook/README.md', '쿡북', '물리, 포탑, 카메라, 상점, 웨이브 같은 작은 완성 프로그램.'],
    ],
    communityTitle: '추천하는 도구', community: [['MC# for Claude Code', '이 프로젝트의 Claude Code 플러그인: Claude에게 MC#과 라이브러리를 가르쳐 asm 대신 MC#으로 쓰게 합니다. /mcs <할 일>은 코드를 작성하고, /mcs check는 API가 있는 asm을 찾습니다.', SITE_URL + 'ko/docs/compiling.html#11-claude-code'], ['MC# Library Support', 'commandberry님이 만든 VS Code 확장: 문법 강조, Core API 자동 완성, 마우스를 올리면 나오는 문서. 이 프로젝트가 아니라 커뮤니티 구성원이 만들었습니다. Microsoft VS Code 1.150 이상이 필요합니다.', 'https://marketplace.visualstudio.com/items?itemName=commandberry.mcsharpsupport']],
    footer: 'MC#은 오픈 소스입니다.', navLabel: { 'intro.md': '소개', 'intro-advanced.md': '기술 개요', 'api.md': 'API (영어)' }, apiNote: '이 문서는 컴파일러가 생성하는 영어 문서입니다. 한국어판은 없습니다.',
  },
  homeUrl: 'ko/index.html', code: 'ko', docsDir: 'docs/ko',
};
ko.nav = navFor(ko.t);

export const LANGS = { en, ko };

const rootOf = (url) => '../'.repeat(url.split('/').length - 1);
const rel = (from, to) => posix.relative(posix.dirname(from), to) || posix.basename(to);

function header({ lang, other, url, counterpart }) {
  const r = rootOf(url);
  const t = lang.t;
  const docsHome = lang.code === 'en' ? 'docs/intro.html' : 'ko/docs/intro.html';
  const tut = lang.code === 'en' ? 'docs/tutorial/index.html' : 'ko/docs/tutorial/index.html';
  const api = lang.code === 'en' ? 'docs/api.html' : 'ko/docs/api.html';   // generated from the compiler: English text, in each language's navigation
  const switchTo = counterpart ?? other.homeUrl;
  return '<header class="top"><div class="top-in">' +
    '<a class="brand" href="' + r + lang.homeUrl + '"><img src="' + r + 'logo.png" alt="" width="32" height="32"><span>MC#</span></a>' +
    '<nav class="top-nav" aria-label="Site"><a href="' + r + docsHome + '">' + t.docs + '</a><a href="' + r + tut + '">' + t.tutorial + '</a><a href="' + r + api + '">' + t.api + '</a><a href="' + REPO + '">' + t.github + '</a></nav>' +
    '<div class="search" role="search"><label class="sr" for="q">' + t.searchLabel + '</label><input id="q" type="search" placeholder="' + esc(t.search) + '" autocomplete="off" data-index="' + r + 'search-' + lang.code + '.json" data-root="' + r + '" data-none="' + esc(t.noResults) + '"><div id="results" class="results" hidden></div></div>' +
    '<a class="lang" hreflang="' + other.t.htmlLang + '" lang="' + other.t.htmlLang + '" href="' + r + switchTo + '">' + t.otherLang + '</a>' +
    '</div></header>';
}

const LOCALES = { en: 'en_US', ko: 'ko_KR' };
const absUrl = (url) => SITE_URL + url.replace(/index\.html$/, '');          // the directory form of an index page

// canonical, language alternates, Open Graph / Twitter card, robots: what search engines and link previews read
function seoTags({ lang, title, description, url, canonicalUrl, alternates, type, noindex }) {
  const m = (k, v, attr = 'property') => '<meta ' + attr + '="' + k + '" content="' + esc(v) + '">';
  let s = '<link rel="canonical" href="' + absUrl(canonicalUrl) + '">';
  if (alternates) {
    for (const [code, u] of Object.entries(alternates)) s += '<link rel="alternate" hreflang="' + code + '" href="' + absUrl(u) + '">';
    s += '<link rel="alternate" hreflang="x-default" href="' + absUrl(alternates.en) + '">';
  }
  s += m('og:type', type) + m('og:site_name', 'MC#') + m('og:title', title) + m('og:description', description) +
    m('og:url', absUrl(canonicalUrl)) + m('og:image', SITE_URL + 'logo.png') + m('og:locale', LOCALES[lang.code]) +
    m('twitter:card', 'summary', 'name') + m('twitter:title', title, 'name') + m('twitter:description', description, 'name') + m('twitter:image', SITE_URL + 'logo.png', 'name');
  if (noindex) s += '<meta name="robots" content="noindex,follow">';
  return s;
}

function head({ lang, title, url, description, canonicalUrl = url, alternates = null, type = 'article', noindex = false, extra = '' }) {
  const r = rootOf(url);
  return '<!doctype html><html lang="' + lang.t.htmlLang + '"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<title>' + esc(title) + '</title><meta name="description" content="' + esc(description) + '">' +
    seoTags({ lang, title, description, url, canonicalUrl, alternates, type, noindex }) + extra +
    '<meta name="color-scheme" content="light dark"><link rel="icon" type="image/png" href="' + r + 'logo.png"><link rel="stylesheet" href="' + r + 'style.css"></head>';
}

export function pageShell({ lang, other, page, nav, counterpart }) {
  const t = lang.t;
  const r = rootOf(page.url);
  const link = (relDoc) => r + (lang.code === 'en' ? 'docs/' : 'ko/docs/') + (relDoc.endsWith('README.md') ? relDoc.slice(0, -9) + 'index.html' : relDoc.replace(/\.md$/, '.html'));
  const side = nav.map((g) => g.items.length ? '<div class="nav-group"><p class="nav-title">' + esc(g.title) + '</p><ul>' + g.items.map((i) => {
    const here = i.rel === page.rel;
    const label = i.rel === 'tutorial/README.md' ? t.tutorial : i.rel === 'cookbook/README.md' ? t.nCookbook : t.navLabel?.[i.rel] ?? i.title;
    return '<li><a href="' + link(i.rel) + '"' + (here ? ' aria-current="page"' : '') + '>' + esc(label) + '</a></li>';
  }).join('') + '</ul></div>' : '').join('');
  const toc = page.toc.length > 1 ? '<aside class="toc" aria-label="' + esc(t.onThisPage) + '"><p class="nav-title">' + esc(t.onThisPage) + '</p><ul>' +
    page.toc.map((h) => '<li class="d' + h.depth + '"><a href="#' + h.id + '">' + esc(h.text) + '</a></li>').join('') + '</ul></aside>' : '<aside class="toc"></aside>';
  const gh = REPO + '/blob/main/' + (page.rel === 'api.md' ? 'docs' : lang.docsDir) + '/' + page.rel;
  const alternates = counterpart ? { [lang.code]: page.url, [other.code]: counterpart } : null;
  // the generated API reference is English only: the Korean copy points at the English page
  const canonicalUrl = page.rel === 'api.md' && lang.code !== 'en' && counterpart ? counterpart : page.url;
  return head({ lang, title: page.title + ' — MC#', url: page.url, description: page.description || t.tagline,
    canonicalUrl, alternates, noindex: !!page.example }) +
    '<body><a class="skip" href="#main">' + esc(t.skip) + '</a>' + header({ lang, other, url: page.url, counterpart }) +
    '<div class="doc"><details class="side" open><summary>' + esc(t.menu) + '</summary><nav aria-label="' + esc(t.menu) + '">' + side + '</nav></details>' +
    '<main id="main" class="article" tabindex="-1">' + page.html + '<footer class="page-foot"><a href="' + gh + '">' + esc(t.editOnGithub) + '</a></footer></main>' + toc + '</div>' +
    '<script src="' + r + 'app.js" defer></script></body></html>';
}

export function notFoundPage() {
  const a = (path, text) => '<a href="' + SITE_URL + path + '">' + esc(text) + '</a>';
  return '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<title>Page not found — MC#</title><meta name="robots" content="noindex"><meta name="color-scheme" content="light dark">' +
    '<link rel="icon" type="image/png" href="' + SITE_URL + 'logo.png"><link rel="stylesheet" href="' + SITE_URL + 'style.css"></head>' +
    '<body><main id="main" class="article" style="max-width:40rem;margin:4rem auto;padding:0 1rem"><h1>Page not found</h1>' +
    '<p>This page does not exist (any more). Try ' + a('', 'the MC# home page') + ', ' + a('docs/intro.html', 'the documentation') + ' or ' + a('docs/tutorial/index.html', 'the tutorial') + '.</p>' +
    '<p>페이지를 찾을 수 없습니다. ' + a('ko/', 'MC# 홈') + ', ' + a('ko/docs/intro.html', '문서') + ', ' + a('ko/docs/tutorial/index.html', '튜토리얼') + '로 가 보세요.</p></main></body></html>';
}

// a looping recording from the game; app.js pauses it off screen and when the system asks for less motion
const video = (r, t, name, alt, eager) => '<div class="shot"><video src="' + r + 'media/' + name + '.mp4" poster="' + r + 'media/' + name + '.jpg" width="960" height="540" muted loop playsinline preload="' + (eager ? 'auto' : 'none') + '" aria-label="' + esc(alt) + '"></video>' +
  '<button type="button" class="playpause" data-play="' + esc(t.play) + '" data-pause="' + esc(t.pause) + '" hidden>' + esc(t.play) + '</button></div>';

export function homePage({ lang, other, demo, nav, excerpt }) {
  const t = lang.t;
  const url = lang.homeUrl;
  const r = rootOf(url);
  const groupOf = new Map();
  demo.groups.forEach((g, k) => g.src.forEach((i) => groupOf.set(i, k)));
  const code = demo.source.map((line, i) => {
    const k = groupOf.get(i);
    return '<span class="ln"' + (k !== undefined ? ' data-g="' + k + '" tabindex="0"' : '') + '>' + highlight(line, 'csharp') + '\n</span>';
  }).join('');
  const cmds = demo.groups.map((g, k) => {
    const files = [...new Set(g.cmds.map((c) => c.file))];
    return '<div class="cmd-group" data-g="' + k + '">' + files.map((f) => '<p class="cmd-file">' + esc(f) + '</p>' +
      '<pre class="cmds">' + g.cmds.filter((c) => c.file === f).map((c) => highlight(c.line, 'mcfunction')).join('\n') + '</pre>').join('') + '</div>';
  }).join('');
  const docLink = (relDoc) => r + (lang.code === 'en' ? 'docs/' : 'ko/docs/') + (relDoc.endsWith('README.md') ? relDoc.slice(0, -9) + 'index.html' : relDoc.replace(/\.md$/, '.html'));
  const entries = t.entries.map(([relDoc, title, desc]) => '<li><a href="' + docLink(relDoc) + '">' + esc(title) + '</a><span>' + esc(desc) + '</span></li>').join('');
  const news = t.news.map(([relDoc, anchor, title, desc]) => '<li><a href="' + docLink(relDoc) + (anchor ? '#' + anchor : '') + '">' + esc(title) + '</a><span>' + esc(desc) + '</span></li>').join('');
  const scenes = t.scenes.map(([file, start, anchor, title, text, alt]) => '<article class="scene">' + video(r, t, file.slice(4), alt, false) +
    '<div class="scene-text"><h3>' + esc(title) + '</h3><p>' + esc(text) + '</p><p><a href="' + docLink('cookbook/README.md') + '#' + anchor + '">' + esc(t.fullCode) + '</a></p></div>' +
    '<pre class="code"><code>' + highlight(excerpt(lang, file, start, file === 'r09_turret' ? 2 : 1), 'csharp') + '</code></pre></article>').join('');
  const installs = t.install.map(([os, cmd, href]) => '<div class="install-row"><span class="os">' + esc(os) + '</span>' + (href ? '<a href="' + esc(href) + '">' + esc(cmd) + '</a>' : '<code>' + esc(cmd) + '</code>') + '</div>').join('');
  const ld = JSON.stringify({
    '@context': 'https://schema.org', '@type': 'SoftwareApplication', name: 'MC#', description: t.heroLede,
    url: SITE_URL + (lang.code === 'en' ? '' : 'ko/'), inLanguage: t.htmlLang, applicationCategory: 'DeveloperApplication',
    operatingSystem: 'Linux, macOS, Windows', license: 'https://opensource.org/licenses/MIT', codeRepository: REPO,
    programmingLanguage: 'C#', offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
  }).replace(/</g, '\\' + 'u003c');
  return head({ lang, title: 'MC# — ' + t.tagline, url, description: t.heroLede, type: 'website',
    alternates: { [lang.code]: url, [other.code]: other.homeUrl }, extra: '<script type="application/ld+json">' + ld + '</script>' }) +
    '<body class="home"><a class="skip" href="#main">' + esc(t.skip) + '</a>' + header({ lang, other, url, counterpart: null }) +
    '<main id="main" tabindex="-1"><section class="hero"><h1>' + esc(t.heroTitle) + '</h1><p class="lede">' + esc(t.heroLede) + '</p>' +
    '<div class="demo"><div class="demo-game">' + video(r, t, 'physics', t.demoAlt, true) + '<p class="demo-head">' + esc(t.demoGame) + '</p></div>' +
    '<div class="demo-code"><p class="demo-head"><a href="' + docLink('cookbook/README.md') + '#8">' + esc(t.demoSource) + '</a></p><pre class="code src"><code>' + code + '</code></pre><p class="hint">' + esc(t.demoHint) + '</p></div>' +
    '<div class="demo-out"><p class="demo-head">' + esc(t.demoOut) + '</p><div class="out">' + cmds + '</div></div></div></section>' +
    '<section class="scenes"><h2>' + esc(t.scenesTitle) + '</h2>' + scenes + '</section>' +
    '<section class="install" id="install"><h2>' + esc(t.installTitle) + '</h2>' + installs + '<p class="note">' + esc(t.installNote) + '</p><pre class="code first"><code>' + highlight(t.firstRun, 'sh') + '</code></pre></section>' +
    '<section class="read"><h2>' + esc(t.readTitle) + '</h2><ul class="entries">' + entries + '</ul></section>' +
    '<section class="read"><h2>' + esc(t.communityTitle) + '</h2><ul class="entries">' + t.community.map(([name, desc, href]) => '<li><a href="' + href + '">' + esc(name) + '</a><span>' + esc(desc) + '</span></li>').join('') + '</ul></section>' +
    '<section class="read"><h2>' + esc(t.newsTitle) + '</h2><ul class="entries">' + news + '</ul></section></main>' +
    '<footer class="site-foot"><span>' + esc(t.footer) + '</span><a href="' + REPO + '">GitHub</a></footer><script src="' + r + 'app.js" defer></script></body></html>';
}
