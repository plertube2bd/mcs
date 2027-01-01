(() => {
  // ---- "update your compiler" notice: a new commit on main, or a critical problem listed in ADVISORIES.json
  const here = document.currentScript && document.currentScript.src;
  const ko = document.documentElement.lang === 'ko';
  const say = ko
    ? { title: '새 MC# 컴파일러가 나왔습니다', crit: '지금 MC# 컴파일러를 업데이트하세요', body: (v) => 'GitHub 최신 버전은 ' + v + '입니다. 터미널에서 아래 명령으로 내 컴파일러가 뒤처졌는지 확인하세요.', how: '업데이트 방법', close: '닫기' }
    : { title: 'A newer MC# compiler is out', crit: 'Update your MC# compiler now', body: (v) => 'The latest version on GitHub is ' + v + '. Run this in a terminal to see whether yours is behind.', how: 'How to update', close: 'Dismiss' };
  const REPO = 'plertube2bd/mcs';
  const seen = (k) => { try { return localStorage.getItem('mcs-update-' + k); } catch { return null; } };
  const remember = (k) => { try { localStorage.setItem('mcs-update-' + k, '1'); } catch { /* private mode */ } };
  async function updateNotice() {
    const get = (url, accept) => fetch(url, accept ? { headers: { Accept: accept } } : undefined).then((r) => (r.ok ? r : Promise.reject(r.status)));
    const [sha, adv] = await Promise.all([
      get('https://api.github.com/repos/' + REPO + '/commits/main', 'application/vnd.github.sha').then((r) => r.text()).then((s) => s.trim()).catch(() => null),
      get('https://raw.githubusercontent.com/' + REPO + '/main/ADVISORIES.json').then((r) => r.json()).catch(() => null),
    ]);
    const critical = ((adv && adv.advisories) || []).filter((a) => a && a.message && !seen('adv-' + a.id));
    const fresh = sha && /^[0-9a-f]{40}$/.test(sha) && !seen(sha);
    if (!critical.length && !fresh) return;
    const crit = critical.length > 0;
    const box = document.createElement('aside');
    box.className = 'upd' + (crit ? ' crit' : '');
    box.setAttribute('role', crit ? 'alert' : 'status');
    const h = document.createElement('h2'); h.textContent = crit ? say.crit : say.title;
    const p = document.createElement('p'); p.textContent = crit ? critical.map((a) => a.message).join(' ') : say.body(sha.slice(0, 7));
    const code = document.createElement('code'); code.textContent = 'mcs update-check';
    const row = document.createElement('div'); row.className = 'upd-row';
    const a = document.createElement('a'); a.textContent = say.how;
    a.href = here ? new URL((ko ? 'ko/' : './') + '#install', here).href : 'https://github.com/' + REPO;
    const x = document.createElement('button'); x.type = 'button'; x.textContent = say.close;
    x.addEventListener('click', () => { if (fresh) remember(sha); critical.forEach((c) => remember('adv-' + c.id)); box.remove(); });
    row.append(a, x);
    box.append(h, p, code, row);
    document.body.append(box);
  }
  updateNotice().catch(() => {});

  // ---- the code ↔ commands demo on the home page
  const demo = document.querySelector('.demo');
  if (demo) {
    const groups = [...demo.querySelectorAll('[data-g]')];
    const select = (g) => groups.forEach((el) => el.classList.toggle('on', el.dataset.g === g));
    groups.forEach((el) => {
      el.addEventListener('click', () => select(el.dataset.g));
      el.addEventListener('mouseenter', () => select(el.dataset.g));
      el.addEventListener('focus', () => select(el.dataset.g));
    });
    document.documentElement.classList.add('js');
    select('2');
  }

  // ---- recordings: play while visible, a button to stop them, no autoplay when the system asks for less motion
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  document.querySelectorAll('.shot').forEach((shot) => {
    const v = shot.querySelector('video'), b = shot.querySelector('button');
    let wanted = !calm;
    const label = () => { b.textContent = v.paused ? b.dataset.play : b.dataset.pause; };
    v.addEventListener('play', label);
    v.addEventListener('pause', label);
    b.addEventListener('click', () => { wanted = v.paused; if (wanted) v.play().catch(() => {}); else v.pause(); });
    b.hidden = false;
    new IntersectionObserver(([e]) => { if (!e.isIntersecting) v.pause(); else if (wanted) v.play().catch(() => {}); }, { threshold: 0.25 }).observe(v);
  });

  // ---- the contents box is open on wide screens, closed on small ones
  const side = document.querySelector('details.side');
  if (side && matchMedia('(max-width: 62rem)').matches) side.removeAttribute('open');

  // ---- search
  const input = document.getElementById('q');
  const box = document.getElementById('results');
  if (!input || !box) return;
  let index = null, loading = null, items = [], active = -1;
  const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const load = () => loading || (loading = fetch(input.dataset.index).then((r) => r.json()).then((d) => (index = d.map((e) => ({ ...e, lt: e.t.toLowerCase(), lh: e.h.toLowerCase(), lx: e.x.toLowerCase() })))));

  function search(q) {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    if (!words.length) return [];
    const hits = [];
    for (const e of index) {
      let score = 0, ok = true;
      for (const w of words) {
        const inH = e.lh.includes(w), inT = e.lt.includes(w), inX = e.lx.includes(w);
        if (!inH && !inT && !inX) { ok = false; break; }
        score += (inH ? 10 : 0) + (inT ? 4 : 0) + (inX ? 2 : 0);
        if (e.lh === w) score += 8;
      }
      if (ok) hits.push([score, e]);
    }
    return hits.sort((a, b) => b[0] - a[0]).slice(0, 8).map((h) => h[1]);
  }

  function snippet(e, words) {
    const at = words.map((w) => e.lx.indexOf(w)).filter((i) => i >= 0).sort((a, b) => a - b)[0] ?? 0;
    const from = Math.max(0, at - 40);
    return (from ? '… ' : '') + e.x.slice(from, from + 110) + (e.x.length > from + 110 ? ' …' : '');
  }

  function mark(text, words) {
    let out = esc(text);
    for (const w of words) out = out.replace(new RegExp(esc(w).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'), (m) => '<mark>' + m + '</mark>');
    return out;
  }

  function render() {
    const q = input.value.trim();
    if (!q) { box.hidden = true; box.innerHTML = ''; items = []; return; }
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    items = search(q);
    active = -1;
    box.innerHTML = items.length
      ? items.map((e, i) => '<a href="' + input.dataset.root + e.u + '" role="option" id="r' + i + '"><b>' + mark(e.h, words) + '</b><small>' + esc(e.t) + '</small><small>' + mark(snippet(e, words), words) + '</small></a>').join('')
      : '<p class="none">' + esc(input.dataset.none) + '</p>';
    box.hidden = false;
  }

  const setActive = (n) => {
    const links = [...box.querySelectorAll('a')];
    if (!links.length) return;
    active = (n + links.length) % links.length;
    links.forEach((a, i) => a.setAttribute('aria-selected', i === active ? 'true' : 'false'));
    links[active].scrollIntoView({ block: 'nearest' });
  };

  input.addEventListener('focus', load);
  input.addEventListener('input', () => load().then(render));
  input.addEventListener('keydown', (ev) => {
    if (ev.key === 'ArrowDown') { ev.preventDefault(); setActive(active + 1); }
    else if (ev.key === 'ArrowUp') { ev.preventDefault(); setActive(active - 1); }
    else if (ev.key === 'Enter') { const a = box.querySelectorAll('a')[Math.max(active, 0)]; if (a) location.href = a.href; }
    else if (ev.key === 'Escape') { box.hidden = true; input.blur(); }
  });
  document.addEventListener('click', (ev) => { if (!ev.target.closest('.search')) box.hidden = true; });
  document.addEventListener('keydown', (ev) => {
    if (ev.key === '/' && !/^(INPUT|TEXTAREA)$/.test(document.activeElement.tagName)) { ev.preventDefault(); input.focus(); }
  });
})();
