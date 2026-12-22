// Takes the README screenshots with made-up data: node tools/screenshots.js
const fs = require('node:fs');
const path = require('node:path');
const { root, tempData, launch, run } = require('../test/e2e/helper.js');

run('screenshots', async ({ at, open }) => {
  const x = await launch(tempData(), { TASKSTINT_DHT: '127.0.0.1:9' }, ['--lang=en-GB']);
  open.push(x);
  const { app, p } = x;
  const shot = async (n) => { await p.mouse.move(0, 0); await p.waitForTimeout(250); await p.screenshot({ path: path.join(root, 'docs/screenshots', n + '.png') }); };
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1320, 800));
  await p.evaluate((tasks) => {
    modal.close();
    const r = C.importIssues(C.emptyState(), tasks);
    S = r.state; S.me = 'Emma Clark'; S.settings.lang = 'en'; applyLang();
    const monday = new Date(); monday.setHours(9, 0, 0, 0); monday.setDate(monday.getDate() - (monday.getDay() + 6) % 7 - 7); // last week, so that no entry is in the future
    const log = [['WEB-2', 0, 0, 2], ['WEB-5', 0, 3, 3], ['WEB-2', 1, 0, 1.75], ['MOB-2', 1, 4, 1.5], ['WEB-5', 2, 0, 2.75], ['WEB-6', 2, 3, 2], ['MOB-2', 3, 0, 1.25], ['WEB-3', 3, 5, 1.25], ['WEB-2', 4, 1, 1.5]];
    for (const i of S.issues) i.worklog = [];
    for (const [key, day, hour, h] of log) S.issues.find((i) => i.key === key).worklog.push({ id: C.uid('w'), author: 'Emma Clark', start: monday.getTime() + (day * 24 + hour) * 3600e3, seconds: h * 3600, note: '' });
    S.issues.find((i) => i.key === 'WEB-2').timerStart = Date.now() - 2537e3;
    ui.view = { kind: 'project', id: 'WEB' }; ui.page = 'tasks'; ui.tab = 'board'; ui.open = null; render();
  }, JSON.parse(fs.readFileSync(path.join(root, 'examples/tasks.json'), 'utf8')));
  at('board'); await p.waitForSelector('[data-card]'); await shot('board');
  at('task'); await p.locator('[data-card]:has-text("Build the profile page") .t').click(); await p.waitForSelector('#thread.open'); await shot('task');
  at('timesheet'); await p.evaluate(() => { ui.open = null; render(); }); await p.click('[data-act=page-report]'); await p.waitForSelector('.sheet'); await p.click('[title="Previous week"], [aria-label="Previous week"]'); await shot('timesheet');
  at('dark'); await p.evaluate(() => { S.settings.theme = 'dark'; ui.page = 'tasks'; ui.tab = 'list'; render(); }); await p.waitForTimeout(300); await shot('dark');
  at('share'); await p.evaluate(() => { S.settings.theme = 'light'; ui.tab = 'board'; render(); }); await p.click('[data-act=share]'); await p.waitForSelector('dialog[open]'); await shot('share');
  at('languages'); await p.evaluate(() => { modal.close(); S.settings.lang = 'es'; applyLang(); render(); }); await shot('spanish');
});
