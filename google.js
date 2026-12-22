// Google sign-in without a server of our own: OAuth for desktop apps (PKCE, 127.0.0.1).
// Google signs a token that also contains our device key (nonce). Any other member can therefore
// check that this computer belongs to the owner of the email address.
const http = require('node:http');
const { createHash, createPublicKey, createVerify, randomBytes } = require('node:crypto');

const GOOGLE = {
  auth: 'https://accounts.google.com/o/oauth2/v2/auth',
  token: 'https://oauth2.googleapis.com/token',
  certs: 'https://www.googleapis.com/oauth2/v3/certs',
  issuers: ['https://accounts.google.com', 'accounts.google.com'],
};
const nonceOf = (deviceKey) => createHash('sha256').update('taskstint-device:' + deviceKey).digest('hex');
const fail = (code) => Object.assign(new Error(code), { code });

class Google {
  constructor({ config, fetch, openUrl, endpoints = GOOGLE }) {
    Object.assign(this, { config, fetch, openUrl, ep: endpoints, certs: null, certsAt: 0, cancel: null });
  }
  get ready() { return !!(this.config && this.config.clientId); }

  async keys(refresh) {
    if (!this.certs || refresh || Date.now() - this.certsAt > 3600e3) {
      const r = await this.fetch(this.ep.certs);
      if (!r.ok) throw fail('network');
      this.certs = (await r.json()).keys;
      this.certsAt = Date.now();
    }
    return this.certs;
  }

  // Expiry is deliberately ignored: the token proves who owns the device key, it does not grant access.
  // Old tokens stop working by themselves when Google rotates its signing keys.
  async verify(token, deviceKey) {
    if (!this.ready) return null;
    const [h, p, s, extra] = String(token).split('.');
    if (!s || extra !== undefined) return null;
    let head, body;
    try { head = JSON.parse(Buffer.from(h, 'base64url')); body = JSON.parse(Buffer.from(p, 'base64url')); } catch { return null; }
    if (head.alg !== 'RS256') return null;
    const find = (list) => list.find((k) => k.kid === head.kid && k.kty === 'RSA');
    const jwk = find(await this.keys()) || (Date.now() - this.certsAt > 60e3 && find(await this.keys(true)));
    if (!jwk) return null;
    const ok = createVerify('RSA-SHA256').update(`${h}.${p}`).verify(createPublicKey({ key: jwk, format: 'jwk' }), Buffer.from(s, 'base64url'));
    if (!ok || !this.ep.issuers.includes(body.iss) || body.aud !== this.config.clientId || body.nonce !== nonceOf(deviceKey)) return null;
    if (!(body.iat * 1000 < Date.now() + 600e3) || !body.email || body.email_verified !== true) return null;
    return { email: String(body.email), name: String(body.name || body.email.split('@')[0]) };
  }

  // page: texts of the page shown in the browser after signing in.
  async signIn(deviceKey, page) {
    if (!this.ready) throw fail('setup');
    if (this.cancel) this.cancel();
    const verifier = randomBytes(32).toString('base64url'), state = randomBytes(16).toString('hex');
    const server = http.createServer();
    await new Promise((ok, no) => { server.once('error', no); server.listen(0, '127.0.0.1', ok); });
    const redirect = `http://127.0.0.1:${server.address().port}`;
    let timer;
    try {
      const code = await new Promise((ok, no) => {
        this.cancel = () => no(fail('cancelled'));
        timer = setTimeout(() => no(fail('timeout')), 5 * 60e3);
        server.on('request', (req, res) => {
          const q = new URL(req.url, redirect).searchParams;
          if (q.get('state') !== state) { res.writeHead(404).end(); return; }
          const good = q.has('code');
          const esc = (v) => String(v).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
          res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'", connection: 'close' });
          res.end(`<!doctype html><title>Taskstint</title><body style="font:18px 'Segoe UI',sans-serif;display:grid;place-items:center;height:90vh;color:#1d1c1d"><p>${esc(good ? page.done : page.failed)}</p>`);
          if (good) ok(q.get('code')); else no(fail('cancelled'));
        });
        const url = new URL(this.ep.auth);
        url.search = new URLSearchParams({
          client_id: this.config.clientId, redirect_uri: redirect, response_type: 'code', scope: 'openid email profile', state,
          nonce: nonceOf(deviceKey), code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256', prompt: 'select_account',
        });
        Promise.resolve(this.openUrl(url.href)).catch(no);
      });
      const r = await this.fetch(this.ep.token, {
        method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ client_id: this.config.clientId, client_secret: this.config.clientSecret || '', code, code_verifier: verifier, grant_type: 'authorization_code', redirect_uri: redirect }).toString(),
      });
      if (!r.ok) throw fail('token');
      const token = (await r.json()).id_token;
      const who = await this.verify(token, deviceKey);
      if (!who) throw fail('token');
      return { ...who, token };
    } finally {
      clearTimeout(timer);
      this.cancel = null;
      server.close();
    }
  }
}

module.exports = { Google, nonceOf };
