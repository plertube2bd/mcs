(() => {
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
    select('1');
  }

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
