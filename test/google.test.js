const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const { generateKeyPairSync, createSign, createHash } = require('node:crypto');
const { Google, nonceOf } = require('../google.js');

const DEV = 'ab'.repeat(32), config = { clientId: 'id-1', clientSecret: 's-1' };
const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
function sign(claims, { head = {}, key = privateKey } = {}) {
  const now = Math.floor(Date.now() / 1000);
  const t = `${b64({ alg: 'RS256', kid: 'k1', ...head })}.${b64({ iss: 'https://accounts.google.com', aud: 'id-1', iat: now, exp: now + 3600, email: 'anna@example.com', email_verified: true, name: 'Anna', nonce: nonceOf(DEV), ...claims })}`;
  return `${t}.${createSign('RSA-SHA256').update(t).sign(key).toString('base64url')}`;
}
// Mock Google: checks PKCE and the one-time code.
async function fake(claims = {}) {
  let saved;
  const server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    if (u.pathname === '/certs') return res.end(JSON.stringify({ keys: [{ ...publicKey.export({ format: 'jwk' }), kid: 'k1', alg: 'RS256' }] }));
    let body = '';
    req.on('data', (d) => { body += d; }).on('end', () => {
      const q = new URLSearchParams(body);
      const ok = q.get('code') === 'c0de' && q.get('client_secret') === 's-1' && q.get('redirect_uri') === saved.get('redirect_uri')
        && createHash('sha256').update(q.get('code_verifier')).digest('base64url') === saved.get('code_challenge');
      res.writeHead(ok ? 200 : 400).end(JSON.stringify({ id_token: sign({ nonce: saved.get('nonce'), ...claims }) }));
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const at = `http://127.0.0.1:${server.address().port}`;
  const g = new Google({ config, fetch, endpoints: { auth: at + '/auth', token: at + '/token', certs: at + '/certs', issuers: ['https://accounts.google.com'] }, openUrl: () => {} });
  const back = async (url, extra) => { saved = new URL(url).searchParams; return fetch(`${saved.get('redirect_uri')}/?${new URLSearchParams({ state: saved.get('state'), code: 'c0de', ...extra })}`); };
  return { g, back, server };
}
const page = { done: 'Done', failed: 'No' };

test('sign-in: code, PKCE, token check', async () => {
  const { g, back, server } = await fake();
  let html;
  g.openUrl = async (u) => { assert.equal((await back(u, { state: 'foreign' })).status, 404); html = await (await back(u)).text(); };
  const r = await g.signIn(DEV, page);
  assert.equal(r.email, 'anna@example.com');
  assert.match(html, /Done/);
  assert.ok(await g.verify(r.token, DEV));
  server.close();
});
test('a token of another device, another app or with a forged signature is rejected', async () => {
  const { g, server } = await fake();
  assert.ok(await g.verify(sign({}), DEV));
  assert.equal(await g.verify(sign({}), 'cd'.repeat(32)), null);
  assert.equal(await g.verify(sign({ aud: 'another' }), DEV), null);
  assert.equal(await g.verify(sign({ iss: 'https://evil.example' }), DEV), null);
  assert.equal(await g.verify(sign({ email_verified: false }), DEV), null);
  assert.equal(await g.verify(sign({}, { key: generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey }), DEV), null);
  assert.equal(await g.verify(sign({}, { head: { alg: 'none' } }), DEV), null);
  const [h, , s] = sign({}).split('.');
  assert.equal(await g.verify(`${h}.${b64({ email: 'boss@example.com' })}.${s}`, DEV), null);
  for (const bad of ['', 'a.b.c', 'x', null]) assert.equal(await g.verify(bad, DEV), null);
  server.close();
});
test('refusal in the browser and missing setup', async () => {
  const { g, server } = await fake();
  g.openUrl = async (u) => { const q = new URL(u).searchParams; await fetch(`${q.get('redirect_uri')}/?state=${q.get('state')}&error=access_denied`); };
  await assert.rejects(g.signIn(DEV, page), { code: 'cancelled' });
  g.config = null;
  await assert.rejects(g.signIn(DEV, page), { code: 'setup' });
  server.close();
});
