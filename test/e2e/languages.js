// Opens the main screens in every language and fails if a text does not fit.
const { tempData, launch, run } = require('./helper.js');

// Task titles and epic names are user content and may be shortened.
// Runs in the page: elements whose own text is cut off or sticks out.
function clipped(skipNames) {
  const out = [], seen = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
  const root = document.querySelector('dialog[open]') || document.body;
  const pen = document.createElement('canvas').getContext('2d');
  for (const el of root.querySelectorAll('*')) {
    if (!seen(el) || el.closest('svg, .toast, .chip, td.title')) continue;
    const css = getComputedStyle(el), text = (el.innerText || '').trim().slice(0, 60);
    const say = (why) => out.push(`${why}: <${el.tagName.toLowerCase()} class="${el.className}"> ${text || el.placeholder}`);
    if (el.tagName === 'SELECT') {
      pen.font = css.font;
      const need = pen.measureText(el.selectedOptions[0]?.text || '').width + parseFloat(css.paddingLeft) + parseFloat(css.paddingRight) + 16; // and the arrow
      if (need > el.clientWidth + 1 && !el.closest('#thread')) say('select');
      continue;
    }
    if (el.placeholder && !el.value && el.tagName === 'INPUT') {
      pen.font = css.font;
      if (pen.measureText(el.placeholder).width > el.clientWidth - parseFloat(css.paddingLeft) - parseFloat(css.paddingRight) + 1) say('placeholder');
    }
    const own = [...el.childNodes].some((n) => n.nodeType === 3 && n.data.trim());
    if (!own || skipNames.some((n) => text.includes(n))) continue;
    if (el.scrollWidth > el.clientWidth + 1 && css.display !== 'inline') say('cut');
    const range = document.createRange(); range.selectNodeContents(el);
    const t = range.getBoundingClientRect();
    if (el.closest('#rail') && (t.left < 0 || t.right > 70)) say('rail');
    if ((el.closest('button') && !el.closest('.board, .body')) && (t.left < el.closest('button').getBoundingClientRect().left - 1 || t.right > el.closest('button').getBoundingClientRect().right + 1)) say('button');
    if (el.closest('dialog') && t.right > el.closest('dialog').getBoundingClientRect().right - 8) say('dialog');
    if (t.right > innerWidth + 1 && !el.closest('.body')) say('window');
  }
  return out;
}

run('languages', async ({ at, open }) => {
  const x = await launch(tempData());
  open.push(x);
  const { app, p, shot } = x;
  let bad = 0;
  const check = async (lang, where) => {
    const list = await p.evaluate(clipped, ['Boris', 'Example']);
    if (list.length) { bad += list.length; console.log(`  ${lang} / ${where}\n    ${[...new Set(list)].slice(0, 6).join('\n    ')}`); await shot(`clip-${lang}-${where}`); }
  };
  const langs = await p.evaluate(() => I18N.LANGS.map((l) => l.id));
  for (const lang of langs) {
    at(lang);
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(900, 640));
    await p.evaluate((l) => { modal.close(); S = C.emptyState(); S.settings.lang = l; applyLang(); ui.open = null; ui.page = 'tasks'; ui.view = { kind: 'all' }; ui.tab = 'board'; welcomeDialog(); render(); }, lang);
    await p.waitForSelector('dialog[open]');
    await check(lang, 'welcome');
    await p.evaluate(() => modal.close());
    await check(lang, 'empty');
    await p.click('#main [data-act=sample]');
    await p.click('[data-view=project]');
    for (const tab of ['board', 'backlog', 'list', 'feed']) { await p.click(`[data-tab=${tab}]`); await check(lang, tab); }
    await p.click('[data-tab=board]');
    await p.locator('[data-card]').first().locator('.t').click();
    await p.waitForSelector('#thread.open');
    await check(lang, 'task');
    for (const act of ['log', 'del-issue', 'settings', 'import', 'new-project', 'new-issue', 'join', 'share', 'del-project']) {
      if (act === 'settings') await p.evaluate(() => { ui.open = null; render(); }); // the task panel covers the header in a narrow window
      await p.locator(`[data-act=${act}]`).first().click();
      await p.waitForSelector('dialog[open]');
      await check(lang, act);
      if (act === 'share') {
        await p.fill('dialog [name=me]', 'Boris');
        await p.click('dialog .btn.primary');
        await p.waitForSelector('textarea.code');
        await check(lang, 'members');
        await p.click('dialog [data-act=leave]');
        await p.waitForSelector('dialog .btn.danger');
        await check(lang, 'leave');
        await p.click('dialog .btn.danger');
        await p.waitForFunction(() => !Object.keys(S.shared).length);
      } else await p.keyboard.press('Escape');
      await p.waitForSelector('dialog', { state: 'hidden' });
    }
    await p.click('[data-act=page-report]');
    await p.waitForSelector('.sheet');
    await check(lang, 'report');
  }
  if (bad) throw new Error(`${bad} texts do not fit`);
});
