/*
 * Datapack ComputER — UI text, from the files of lang/ (en_us.json, ko_kr.json, …) under computer.<key>.
 * The language is Datapack EditER's `mcsTexter.language` setting, a file of lang/ or auto.
 * Used by the extension host (CommonJS) and the webview (global `CalcI18n`).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.CalcI18n = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const PREFIX = 'computer.';
  const ENGLISH = 'en_us';
  const node = typeof module === 'object' && module.exports;
  // The extension reads the files; the page gets the texts of its language and English, as CalcL10n.
  const page = !node && typeof self !== 'undefined' && self.CalcL10n;
  const files = new Map();
  function textsOf(code) {
    // In English, there are no texts of its own beside the English ones.
    if (page) return code === ENGLISH ? page.english : code === page.lang ? page.own : {};
    if (!files.has(code)) {
      let all = {};
      try { all = JSON.parse(require('fs').readFileSync(require('path').join(__dirname, '..', '..', 'lang', `${code}.json`), 'utf8')); } catch { /* no such language */ }
      files.set(code, all);
    }
    return files.get(code);
  }
  /** en and ko, as the calculator named them, are the files en_us and ko_kr. */
  function codeOf(l) {
    if (typeof l !== 'string' || !l) return ENGLISH;
    if (l.includes('_')) return l.toLowerCase();
    return { en: 'en_us', ko: 'ko_kr' }[l] ?? l;
  }

  let lang = page ? page.lang : ENGLISH;
  function setLang(l) { lang = codeOf(l); }
  function getLang() { return lang; }
  function has(key) { return Object.prototype.hasOwnProperty.call(textsOf(ENGLISH), PREFIX + key); }
  /** The text of a key in the language set; {0}, {1}, … are replaced by arguments. */
  function t(key, ...args) {
    let s = (lang !== ENGLISH ? textsOf(lang)[PREFIX + key] : undefined) ?? textsOf(ENGLISH)[PREFIX + key] ?? key;
    args.forEach((a, i) => { s = s.split(`{${i}}`).join(String(a)); });
    return s;
  }
  return { t, has, setLang, getLang };
});
