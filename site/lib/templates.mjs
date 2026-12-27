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
    demoSource: 'hello.mcs', demoOut: 'Generated commands', demoHint: 'Select a line of code to see the commands it became.', demoRun: 'mcs run prints',
    installTitle: 'Install and run', installNote: 'The installer builds MC# from source and sets up the .NET 8 SDK if it is missing. Python 3 is only needed for mcs run.',
    install: [['Linux', 'git clone https://github.com/plertube2bd/mcs && cd mcs && ./install.sh'], ['macOS', 'git clone https://github.com/plertube2bd/mcs && cd mcs && ./install.zsh'], ['Windows', 'git clone https://github.com/plertube2bd/mcs && cd mcs && install.cmd']],
    firstRun: 'echo \'public static void Main() { m.Console.WriteLine("hi"); }\' > hello.mcs && mcs run hello.mcs',
    newsTitle: 'New in MC# 3.9', news: [
      ['libraries.md', 'recipelib-lootlib-advancementlib', 'Recipes, loot tables and advancements in code', 'Describe them in static fields. The compiler writes the JSON for each version and checks every ID.'],
      ['libraries.md', 'testlib', 'Tests for your datapack', 'Write [Test] methods with Assert.Equal, and mcs test runs them in the simulator on every version.'],
      ['libraries.md', 'fontlib', 'Since 3.8: animated GIFs as text', 'AnimatedFont.Load("x.gif") plays in chat, titles, boss bars, text displays, dialogs and item lore, without a command per frame (26.3+).'],
      ['compiling.md', 'optimization', 'Since 3.7: fewer commands for arithmetic', 'The compiler looks for the cheapest way to write int expressions: a * b + a * c takes 3 commands instead of 5.'],
      ['compiling.md', 'optimization', 'Since 3.7: unused variables cost nothing', 'Local variables that nothing reads are left out of the datapack. Build with -O0 to see them while debugging.'],
      ['language.md', 'classes', '3.7.2: structs and returned objects work as in C#', 'Assigning a struct copies it, and v.Add(1).Add(2) changes v itself when Add returns this.'],
      ['libraries.md', 'timelib', '3.7.2: timers do not hold each other up', 'Starting a cooldown, tween or zone every tick no longer stops the ones that are already running.'],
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
      ['cookbook/README.md', 'Cookbook', 'Complete small programs: countdowns, shops, waves.'],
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
    demoSource: 'hello.mcs', demoOut: '생성된 명령어', demoHint: '코드의 한 줄을 선택하면 그 줄이 만든 명령어가 강조됩니다.', demoRun: 'mcs run 출력',
    installTitle: '설치하고 실행하기', installNote: '설치 스크립트가 소스에서 MC#을 빌드하고, .NET 8 SDK가 없으면 함께 설치합니다. Python 3은 mcs run에만 필요합니다.',
    install: [['Linux', 'git clone https://github.com/plertube2bd/mcs && cd mcs && ./install.sh'], ['macOS', 'git clone https://github.com/plertube2bd/mcs && cd mcs && ./install.zsh'], ['Windows', 'git clone https://github.com/plertube2bd/mcs && cd mcs && install.cmd']],
    firstRun: 'echo \'public static void Main() { m.Console.WriteLine("hi"); }\' > hello.mcs && mcs run hello.mcs',
    newsTitle: 'MC# 3.9의 새 기능', news: [
      ['libraries.md', 'recipelib-lootlib-advancementlib', '코드로 쓰는 레시피, 전리품, 발전 과제', '정적 필드로 쓰면 컴파일러가 버전마다 알맞은 JSON을 만들고 모든 ID를 검사합니다.'],
      ['libraries.md', 'testlib', '데이터팩 테스트', '[Test] 메서드에 Assert.Equal을 쓰면 mcs test가 모든 버전에서 시뮬레이터로 실행합니다.'],
      ['libraries.md', 'fontlib', '3.8부터: 글자처럼 쓰는 움직이는 GIF', 'AnimatedFont.Load("x.gif")가 채팅, 타이틀, 보스바, 텍스트 디스플레이, 다이얼로그, 아이템 설명에서 재생됩니다. 프레임마다 실행되는 명령은 없습니다 (26.3+).'],
      ['compiling.md', '최적화', '3.7부터: 더 적은 명령으로 하는 계산', '컴파일러가 int 식을 가장 적은 명령으로 쓰는 방법을 찾습니다. a * b + a * c는 명령 5개가 아니라 3개입니다.'],
      ['compiling.md', '최적화', '3.7부터: 안 쓰는 변수는 비용이 없습니다', '아무도 읽지 않는 지역 변수는 데이터팩에 쓰지 않습니다. 디버깅할 때 값을 보려면 -O0으로 빌드하세요.'],
      ['language.md', '클래스', '3.7.2: C#처럼 동작하는 구조체와 돌려받은 객체', '구조체는 대입하면 복사되고, Add가 this를 돌려주면 v.Add(1).Add(2)가 v 자체를 바꿉니다.'],
      ['libraries.md', 'timelib', '3.7.2: 서로 멈추지 않는 타이머', '쿨다운, 트윈, 구역을 매 틱 시작해도 이미 진행 중인 것이 멈추지 않습니다.'],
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
      ['cookbook/README.md', '쿡북', '카운트다운, 상점, 웨이브 같은 작은 완성 프로그램.'],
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

export function homePage({ lang, other, demo, nav }) {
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
  const installs = t.install.map(([os, cmd]) => '<div class="install-row"><span class="os">' + esc(os) + '</span><code>' + esc(cmd) + '</code></div>').join('');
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
    '<div class="demo" aria-label="' + esc(t.demoHint) + '"><div class="demo-col"><p class="demo-head">' + esc(t.demoSource) + '</p><pre class="code src"><code>' + code + '</code></pre></div>' +
    '<div class="demo-col"><p class="demo-head">' + esc(t.demoOut) + '</p><div class="out">' + cmds + '</div></div></div>' +
    '<p class="demo-foot"><span class="hint">' + esc(t.demoHint) + '</span><span class="run">' + esc(t.demoRun) + ' <code>' + esc(demo.result) + '</code></span></p></section>' +
    '<section class="install" id="install"><h2>' + esc(t.installTitle) + '</h2>' + installs + '<p class="note">' + esc(t.installNote) + '</p><pre class="code first"><code>' + highlight(t.firstRun, 'sh') + '</code></pre></section>' +
    '<section class="read"><h2>' + esc(t.newsTitle) + '</h2><ul class="entries">' + news + '</ul></section>' +
    '<section class="read"><h2>' + esc(t.readTitle) + '</h2><ul class="entries">' + entries + '</ul></section>' +
    '<section class="read"><h2>' + esc(t.communityTitle) + '</h2><ul class="entries">' + t.community.map(([name, desc, href]) => '<li><a href="' + href + '">' + esc(name) + '</a><span>' + esc(desc) + '</span></li>').join('') + '</ul></section></main>' +
    '<footer class="site-foot"><span>' + esc(t.footer) + '</span><a href="' + REPO + '">GitHub</a></footer><script src="' + r + 'app.js" defer></script></body></html>';
}
