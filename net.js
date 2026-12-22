// Direct encrypted connections between members (Hyperswarm, Noise protocol).
// A peer is identified by its public key, which cannot be forged without the private key.
const { EventEmitter } = require('node:events');
const { randomBytes } = require('node:crypto');

const MAX_FRAME = 16 << 20, MAX_STRANGER_FRAME = 32 << 10, MAX_STRANGERS = 20;

class Net extends EventEmitter {
  constructor(keyPair, bootstrap) {
    super();
    this.keyPair = keyPair;
    this.key = keyPair.publicKey.toString('hex');
    this.bootstrap = bootstrap;
    this.allowed = new Set();
    this.door = false; // there are valid invitations: let strangers in so that they can present a code
    this.conns = new Map();
    this.swarm = null;
    this.starting = null;
  }

  // No network access until there is a shared project.
  async setPeers(keys, door) {
    const before = this.allowed;
    this.allowed = new Set(keys);
    this.door = door;
    if (!this.swarm) {
      if (!keys.length && !door) return;
      const Hyperswarm = require('hyperswarm');
      this.swarm = new Hyperswarm({ keyPair: this.keyPair, bootstrap: this.bootstrap, firewall: (k) => !this.door && !this.allowed.has(k.toString('hex')) });
      this.swarm.on('connection', (c) => this.accept(c));
      this.swarm.listen().then(() => this.emit('status', 'online'), (e) => this.emit('status', 'error', e.message));
    }
    for (const k of this.allowed) if (!before.has(k)) this.swarm.joinPeer(Buffer.from(k, 'hex'));
    for (const k of before) {
      if (this.allowed.has(k)) continue;
      this.swarm.leavePeer(Buffer.from(k, 'hex'));
      const c = this.conns.get(k);
      if (c) c.end(); // flush what was sent, then close
    }
  }

  accept(conn) {
    const peer = conn.remotePublicKey.toString('hex');
    const known = () => this.allowed.has(peer);
    conn.on('error', () => {});
    if (!known() && (!this.door || [...this.conns.keys()].filter((k) => !this.allowed.has(k)).length >= MAX_STRANGERS)) { conn.destroy(); return; }
    conn.setKeepAlive(5000);
    const old = this.conns.get(peer);
    this.conns.set(peer, conn);
    if (old) old.destroy();
    const silent = known() ? null : setTimeout(() => conn.destroy(), 15000);

    let parts = [], have = 0, need = -1;
    conn.on('data', (d) => {
      parts.push(d);
      have += d.length;
      for (;;) {
        if (need < 0) {
          if (have < 4) return;
          const b = Buffer.concat(parts);
          need = b.readUInt32BE(0);
          parts = [b.subarray(4)];
          have -= 4;
          if (need > (known() ? MAX_FRAME : MAX_STRANGER_FRAME)) { conn.destroy(); return; }
        }
        if (have < need) return;
        const b = Buffer.concat(parts);
        let msg;
        try { msg = JSON.parse(b.subarray(0, need).toString('utf8')); } catch { conn.destroy(); return; }
        parts = [b.subarray(need)];
        have -= need;
        need = -1;
        clearTimeout(silent);
        if (this.conns.get(peer) === conn) this.emit('message', peer, msg);
      }
    });
    conn.on('close', () => {
      clearTimeout(silent);
      if (this.conns.get(peer) !== conn) return;
      this.conns.delete(peer);
      this.emit('close', peer);
    });
    this.emit('open', peer);
  }

  send(peer, msg) {
    const c = this.conns.get(peer);
    if (!c) return;
    const b = Buffer.from(JSON.stringify(msg), 'utf8');
    const head = Buffer.alloc(4);
    head.writeUInt32BE(b.length);
    c.write(Buffer.concat([head, b]));
  }

  sign(text) { return require('hypercore-crypto').sign(Buffer.from(text), this.keyPair.secretKey).toString('hex'); }
  verify(text, sig, key) {
    try { return require('hypercore-crypto').verify(Buffer.from(text), Buffer.from(sig, 'hex'), Buffer.from(key, 'hex')); } catch { return false; }
  }
  random(n) { return randomBytes(n).toString('hex'); }
  async destroy() { if (this.swarm) await this.swarm.destroy(); }
}

module.exports = { Net };
