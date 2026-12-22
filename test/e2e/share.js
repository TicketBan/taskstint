// Two copies of the app share a project: invitation, edits both ways, offline merge, removal. Google is a mock.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert');
const http = require('node:http');
const cr = require('node:crypto');
const { spawn } = require('node:child_process');
const { exe, electron, tempData, launch, run } = require('./helper.js');

run('share', async ({ at, open }) => {
  const tn = spawn(electron, [path.join(__dirname, 'testnet.js')], { env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' } });
  tn.stderr.on('data', (d) => console.log('testnet', String(d).slice(0, 300)));
  process.on('exit', () => tn.kill());
  const boot = await new Promise((r) => tn.stdout.on('data', (d) => { const m = String(d).match(/BOOT (\S+)/); if (m) r(m[1]); }));
  // Mock Google
  const { publicKey, privateKey } = cr.generateKeyPairSync('rsa', { modulusLength: 2048 });
  let nonce; const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const srv = http.createServer((q, r) => {
    r.setHeader('content-type', 'application/json');
    if (q.url === '/certs') return r.end(JSON.stringify({ keys: [{ ...publicKey.export({ format: 'jwk' }), kid: 'k', alg: 'RS256' }] }));
    const body = b64({ alg: 'RS256', kid: 'k' }) + '.' + b64({ iss: 'https://mock', aud: 'test', nonce, iat: Math.floor(Date.now() / 1000), email: 'boris@example.com', email_verified: true, name: 'Boris Example' });
    r.end(JSON.stringify({ id_token: body + '.' + cr.sign('RSA-SHA256', Buffer.from(body), privateKey).toString('base64url') }));
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const g = `http://127.0.0.1:${srv.address().port}`;
  const GOOGLE = JSON.stringify({ config: { clientId: 'test' }, endpoints: { auth: g + '/auth', token: g + '/token', certs: g + '/certs', issuers: ['https://mock'] } });
  const has = (x, f, arg) => x.p.waitForFunction(f, arg);
  const env = { TASKSTINT_DHT: boot, TASKSTINT_GOOGLE: GOOGLE };
  let [a, b] = await Promise.all([launch(tempData(), env), launch(tempData(), env)]);
  open.push(a, b);
  at('welcome');
  await a.p.selectOption('[name=lang]', 'en'); await a.p.click('dialog .btn.primary');
  await b.p.selectOption('[name=lang]', 'en'); await b.p.waitForSelector('text=Welcome to Taskstint');
  if (!exe) {
    at('google');
    await b.app.evaluate(({ shell }) => { shell.openExternal = async (u) => { globalThis.__url = u; }; });
    await b.p.click('[data-act=google-in]'); await b.p.waitForSelector('[data-act=google-cancel]');
    let u; while (!(u = await b.app.evaluate(() => globalThis.__url))) await new Promise((r) => setTimeout(r, 50));
    u = new URL(u); nonce = u.searchParams.get('nonce');
    const page = await (await fetch(`${u.searchParams.get('redirect_uri')}/?code=1&state=${u.searchParams.get('state')}`)).text();
    assert.match(page, /Go back to Taskstint/);
    await b.p.waitForSelector('.gbox:has-text("boris@example.com")');
    assert.equal(await b.p.inputValue('[name=me]'), 'Boris Example');
  } else { assert.equal(await b.p.locator('[data-act=google-in]').count(), 0); await b.p.fill('[name=me]', 'Boris Example'); }
  await b.shot('t1-welcome-en'); await b.p.click('dialog .btn.primary');
  at('share');
  await a.p.click('[data-act=sample]'); await a.p.click('[data-view=project]'); await a.p.click('[data-act=share]'); await a.shot('t2-share');
  await a.p.click('dialog .btn.primary'); await a.p.waitForSelector('.err:has-text("Enter a name")');
  await a.p.fill('dialog [name=me]', 'Anna'); await a.p.click('dialog .btn.primary');
  await a.p.waitForSelector('textarea.code'); const code = await a.p.inputValue('textarea.code'); await a.shot('t3-invite');
  await a.p.click('[data-act=copy]');
  at('join');
  await b.p.click('#main [data-act=join]'); await b.p.fill('[name=code]', 'TS1.abc'); await b.p.click('dialog .btn.primary'); await b.p.waitForSelector('.err:has-text("does not work")');
  await b.p.fill('[name=code]', code); await b.shot('t4-join'); await b.p.click('dialog .btn.primary');
  await b.p.waitForSelector('.side-item.wait');
  await a.p.waitForSelector('.member.ask'); await a.shot('t5-request');
  if (!exe) await a.p.waitForSelector('.member.ask:has-text("boris@example.com")');
  await a.p.click('.member.ask [data-act=approve]');
  at('synced');
  await has(b, () => S.issues.length === 6); await b.p.click('[data-view=project]'); await b.p.waitForSelector('[data-card]');
  await a.p.waitForSelector('.member:has-text("Boris Example") .net.on'); await a.shot('t6-members');
  assert.equal(await a.p.locator('dialog [data-act=copy]').count(), 0); await a.p.keyboard.press('Escape');
  at('typing survives remote edit');
  const id = await a.p.evaluate(() => S.issues.find((i) => i.key === 'DEMO-3').id);
  await b.p.click(`[data-card="${id}"] .t`); await b.p.fill('[data-f=description]', 'typing'); await b.p.focus('[data-f=description]');
  await a.p.click(`[data-card="${id}"] .t`); await a.p.selectOption('[data-f=priority]', 'low');
  await has(b, (x) => S.issues.find((i) => i.id === x).priority === 'low', id);
  assert.equal(await b.p.inputValue('[data-f=description]'), 'typing');
  await b.p.keyboard.type(' more'); await b.p.keyboard.press('Tab');
  await has(a, (x) => /typing.*more|more.*typing/.test(S.issues.find((i) => i.id === x).description), id);
  at('timer visible');
  await b.p.click('#thread .go'); await a.p.waitForSelector('#thread .others:has-text("Boris")'); await a.shot('t7-live');
  await b.p.fill('#comment', 'Hello from B'); await b.p.keyboard.press('Enter'); await a.p.waitForSelector('#thread .msg:has-text("Hello from B")');
  await b.shot('t8-board-en');
  at('offline');
  await b.app.close();
  await a.p.click('[data-act=share]'); await a.p.waitForSelector('.member:has-text("Boris Example") .net:not(.on)'); await a.p.keyboard.press('Escape');
  await a.p.fill('#quick', 'Added while Boris is offline'); await a.p.keyboard.press('Enter');
  b = await launch(b.data, env); open[1] = b;
  await has(b, () => S.issues.some((i) => i.title === 'Added while Boris is offline')); assert.equal(await b.p.evaluate(() => document.documentElement.lang), 'en');
  at('languages');
  for (const l of ['zh', 'de']) {
    await b.p.click('[data-act=settings]'); await b.p.selectOption('dialog [name=lang]', l); await b.shot('t9-settings-' + l); await b.p.click('dialog .btn.primary');
    await b.p.click('[data-view=project]'); await b.p.click(`[data-card="${id}"] .t`); await b.p.waitForSelector('#thread.open'); await b.shot('t9-board-' + l);
  }
  await b.p.click('[data-act=page-report]'); await b.p.waitForSelector('.sheet, .empty'); await b.shot('t9-report-de');
  at('kick');
  await a.p.click('[data-act=share]'); await a.p.click('[data-act=kick]'); await a.p.click('dialog .btn.danger');
  await b.p.waitForSelector('.toast:has-text("beendet")'); await b.shot('t10-kicked');
  await a.p.fill('#quick', 'Secret'); await a.p.keyboard.press('Enter'); await a.p.waitForTimeout(700);
  assert.equal(await b.p.evaluate(() => S.issues.some((i) => i.title === 'Secret')), false);
  assert.equal(await b.p.evaluate(() => Object.keys(S.shared).length), 0);
  const key = fs.readFileSync(path.join(a.data, 'device.key')); assert.ok(!/^[\x20-\x7e]+$/.test(key.toString('latin1')));
});
