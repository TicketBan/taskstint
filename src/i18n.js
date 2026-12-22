// Interface languages. The English text is the key, translations are in locales/*.json.
// test/i18n.test.js checks that they are complete and that the placeholders match.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(Object.fromEntries(['uk', 'ru', 'de', 'es', 'fr', 'pl', 'zh'].map((l) => [l, require(`../locales/${l}.json`)])));
  else root.I18N = factory(root.api.locales);
})(typeof self !== 'undefined' ? self : this, function (DICT) {
  'use strict';
  const LANGS = [
    { id: 'en', name: 'English' }, { id: 'uk', name: 'Українська' }, { id: 'ru', name: 'Русский' }, { id: 'de', name: 'Deutsch' },
    { id: 'es', name: 'Español' }, { id: 'fr', name: 'Français' }, { id: 'pl', name: 'Polski' }, { id: 'zh', name: '中文' },
  ];
  const known = (l) => LANGS.some((x) => x.id === l);
  const own = (l, s) => (DICT[l] && Object.prototype.hasOwnProperty.call(DICT[l], s) ? DICT[l][s] : s);
  let lang = 'en';
  const fill = (s, p) => (p ? s.replace(/\{(\w+)\}/g, (m, k) => (Object.prototype.hasOwnProperty.call(p, k) ? p[k] : m)) : s);
  return {
    LANGS, DICT, fill,
    t: (s, p) => fill(own(lang, s), p),
    all: (s) => LANGS.map((l) => own(l.id, s)),
    lang: () => lang,
    set(l) { lang = known(l) ? l : 'en'; },
    locale: () => ({ en: 'en-GB', zh: 'zh-CN' }[lang] || lang),
    match(system) {
      const l = String(system || '').toLowerCase().slice(0, 2);
      return known(l) ? l : 'en';
    },
  };
});
