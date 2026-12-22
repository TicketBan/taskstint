const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const I18N = require('../src/i18n.js');
const C = require('../src/core.js');
const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const LANGS = I18N.LANGS.map((l) => l.id);

test('every interface text is translated and the placeholders match', () => {
  const used = new Set();
  for (const f of ['core', 'share', 'app']) {
    const code = read(`src/${f}.js`);
    for (const m of code.matchAll(/\bT\(((?:[^'()]*'(?:[^'\\]|\\.)*')+)/g)) {
      const args = m[1].split(/', \{/)[0] + "'";
      for (const s of args.matchAll(/'((?:[^'\\]|\\.)*)'/g)) used.add(s[1]);
    }
    for (const m of code.matchAll(/named\('\w+', '([^']+)'\)/g)) used.add(m[1]);
  }
  const marks = (s) => (s.match(/\{\w+\}/g) || []).sort().join();
  for (const l of LANGS.filter((x) => x !== 'en')) {
    const d = I18N.DICT[l];
    assert.deepEqual(Object.keys(d).filter((k) => !d[k] || marks(d[k]) !== marks(k)), [], l);
    assert.deepEqual(Object.keys(d), Object.keys(I18N.DICT.uk), l);
    assert.deepEqual([...used].filter((k) => !(k in d) && k !== 'backlog'), [], `missing in ${l}`);
    assert.deepEqual(Object.keys(d).filter((k) => !used.has(k)), [], `unused in ${l}`);
  }
});
test('the installer is translated into the same languages', () => {
  const rows = read('installer/strings.txt').trim().split('\n').map((r) => r.split('|'));
  assert.ok(rows.every((r) => r.length === LANGS.length && r.every((s) => s.trim())));
  assert.ok(read('installer/Setup.cs').includes(`{ ${LANGS.map((l) => `"${l}"`).join(', ')} }`));
  const keys = rows.map((r) => r[0]);
  const used = [...read('installer/Setup.cs').matchAll(/L\.T\("((?:[^"\\]|\\.)*)"\)/g)].map((m) => m[1].replace(/\\\\/g, '\\'));
  assert.deepEqual(used.filter((k) => !keys.includes(k)), []);
  // The setup window is translated by replacing attribute values, so a control must not be named like a text.
  const names = [...read('installer/Window.xaml').matchAll(/(?:x:Name|x:Key|TargetName|ElementName)="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(names.filter((n) => keys.includes(n)), []);
  for (const r of rows) assert.deepEqual(r.map((s) => (s.match(/\{\d\}/g) || []).sort().join()), r.map(() => (r[0].match(/\{\d\}/g) || []).sort().join()), r[0]);
});
test('durations and task names are understood in every language', () => {
  for (const [text, sec] of [['2 год 30 хв', 9000], ['2 Std 30 Min', 9000], ['1 Tag', 28800], ['1 week', 144000], ['45 сек', 45], ['1 semana', 144000], ['1 jour 2 heures', 36000], ['1 día', 28800], ['1 tydzień', 144000], ['2 godz. 5 min', 7500], ['2小时30分', 9000], ['1周', 144000], ['30 seg', 30]]) assert.equal(C.parseDuration(text), sec, text);
  for (const lang of LANGS) {
    I18N.set(lang);
    assert.equal(C.parseDuration(C.fmtDur(9045)), 9000, lang);
    assert.equal(C.parseDuration(C.fmtDur(45)), 45, lang);
    const all = (field, list) => C.importIssues(C.emptyState(), list.map((x) => ({ title: 't', [field]: x.name })));
    for (const [field, list] of [['status', C.STATUSES], ['type', C.TYPES], ['priority', C.PRIORITIES]]) {
      const r = all(field, list);
      assert.deepEqual(r.state.issues.map((i) => i[field]), list.map((x) => x.id), `${lang} ${field}`);
      assert.deepEqual(r.report.warnings, [], lang);
    }
  }
  I18N.set('en');
});
test('the language follows the system, English by default', () => {
  assert.deepEqual(['de-AT', 'uk', 'zh-Hans-CN', 'pt-BR', 'be', '', undefined].map(I18N.match), ['de', 'uk', 'zh', 'en', 'en', 'en', 'en']);
});
test('project keys from names in different alphabets', () => {
  const key = (n) => C.suggestKey(C.emptyState(), n);
  assert.deepEqual(['Website', 'Służba zdrowia', 'Équipe', '网站', 'Служба поддержки'].map(key), ['WEBS', 'SZ', 'EQUI', 'TASK', 'SP']);
});
