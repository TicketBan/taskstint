const test = require('node:test');
const assert = require('node:assert');
const { createHash, randomBytes } = require('node:crypto');
const C = require('../src/core.js');
const { createShare, encodeInvite, decodeInvite } = require('../src/share.js');
const { Net } = require('../net.js');

// In-memory network: messages go through JSON, like the real ones.
class Hub {
  constructor() { this.nodes = new Map(); this.links = new Set(); }
  add(name) {
    const hub = this, key = createHash('sha256').update(name).digest('hex');
    const n = { key, name, state: C.emptyState(), notes: [], up: true, allowed: new Set(), door: false, skew: 0, google: null };
    n.state.me = name;
    n.net = {
      key, setPeers(k, door) { n.allowed = new Set(k); n.door = door; hub.relink(); },
      send(peer, msg) { const to = hub.nodes.get(peer), text = JSON.stringify(msg); if (hub.links.has(hub.id(n, to))) { n.sent = (n.sent || 0) + 1; to.share.message(key, JSON.parse(text)); } },
      drop() {}, sign: async (t) => createHash('sha256').update(key + t).digest('hex'), verify: async (t, s, k) => s === createHash('sha256').update(k + t).digest('hex'),
      random: async (b) => randomBytes(b).toString('hex'), googleToken: async () => n.google, verifyGoogle: async (t) => (t === 'good' ? { email: 'a@example.com' } : null),
    };
    n.share = createShare({ getState: () => n.state, net: n.net, now: () => Date.now() + n.skew, on: { remote() {}, requests() {}, note: (t) => n.notes.push(t) } });
    this.nodes.set(key, n);
    n.share.start();
    return n;
  }
  id(a, b) { return [a.key, b.key].sort().join(); }
  relink() {
    const list = [...this.nodes.values()];
    for (const a of list) for (const b of list) {
      if (a.key >= b.key) continue;
      const lets = (x, y) => x.allowed.has(y.key) || x.door;
      const on = a.up && b.up && lets(a, b) && lets(b, a) && (a.allowed.has(b.key) || b.allowed.has(a.key));
      const id = this.id(a, b);
      if (on && !this.links.has(id)) { this.links.add(id); a.share.open(b.key); b.share.open(a.key); }
      if (!on && this.links.has(id)) { this.links.delete(id); a.share.close(b.key); b.share.close(a.key); }
    }
  }
  power(n, up) { n.up = up; this.relink(); }
  async settle() { for (let k = 0; k < 60; k++) { for (const n of this.nodes.values()) await n.share.idle(); await new Promise(setImmediate); } }
}
const task = (n, title) => n.state.issues.find((i) => i.title === title);
const view = (n) => n.state.issues.map(({ timerStart, live, ...i }) => ({ ...i, worklog: [...i.worklog].sort((a, b) => a.start - b.start || (a.id < b.id ? -1 : 1)) })).sort((a, b) => (a.id < b.id ? -1 : 1));
const edit = (n, id, patch) => { C.updateIssue(n.state, id, patch); n.share.changed(); };

async function pair(names = ['Anna', 'Ben']) {
  const hub = new Hub(), a = hub.add(names[0]);
  C.createProject(a.state, { key: 'WEB', name: 'Site' });
  C.createIssue(a.state, { project: 'WEB', title: 'First' });
  const sh = await a.share.share('WEB');
  const others = [];
  for (const name of names.slice(1)) {
    const b = hub.add(name);
    b.share.join(await a.share.invite(sh));
    await hub.settle();
    a.share.approve(a.share.requests()[0]);
    await hub.settle();
    others.push(b);
  }
  return [hub, a, ...others];
}

test('invitation code', () => {
  const v = { owner: 'ab'.repeat(32), pid: '01'.repeat(16), secret: 'ff'.repeat(16) };
  const code = encodeInvite(v);
  assert.deepEqual(decodeInvite(` ${code.slice(0, 30)}\n${code.slice(30)} `), v);
  for (const bad of ['', 'TS1.', code.slice(0, -1), code.slice(0, 20) + (code[20] === 'A' ? 'B' : 'A') + code.slice(21)]) assert.throws(() => decodeInvite(bad));
});

test('joining, edits both ways, comments and time', async () => {
  const [hub, a, b] = await pair();
  assert.equal(b.state.projects[0].name, 'Site');
  assert.deepEqual(view(b), view(a));
  const id = task(a, 'First').id;
  edit(b, id, { status: 'review', labels: ['x'] });
  C.addComment(a.state, id, 'Hello'); a.share.changed();
  C.addWorklog(b.state, id, { seconds: 600 }); b.share.changed();
  await hub.settle();
  assert.deepEqual(view(b), view(a));
  assert.equal(task(a, 'First').status, 'review');
  assert.equal(task(b, 'First').comments[0].author, 'Anna');
  C.deleteWorklog(a.state, id, task(a, 'First').worklog[0].id); a.share.changed();
  await hub.settle();
  assert.equal(task(b, 'First').worklog.length, 0);
});

test('offline: edits of different fields merge, the later edit of one field wins', async () => {
  const [hub, a, b] = await pair();
  const id = task(a, 'First').id;
  hub.power(b, false); await hub.settle();
  edit(a, id, { title: 'Title A', priority: 'high' });
  await new Promise((r) => setTimeout(r, 5));
  edit(b, id, { priority: 'low', assignee: 'Ben' });
  hub.power(b, true); await hub.settle();
  assert.deepEqual(view(b), view(a));
  const i = a.state.issues[0];
  assert.deepEqual([i.title, i.priority, i.assignee], ['Title A', 'low', 'Ben']);
});

test('offline: equal numbers are separated, deletion beats an edit', async () => {
  const [hub, a, b] = await pair();
  const id = task(a, 'First').id;
  hub.power(b, false); await hub.settle();
  C.createIssue(a.state, { project: 'WEB', title: 'From A' }, 1000); a.share.changed();
  C.createIssue(b.state, { project: 'WEB', title: 'From B' }, 2000); b.share.changed();
  C.deleteIssue(a.state, id); a.share.changed();
  edit(b, id, { title: 'Edit of a deleted one' });
  hub.power(b, true); await hub.settle();
  assert.deepEqual(view(b), view(a));
  assert.deepEqual([task(a, 'From A').key, task(a, 'From B').key, a.state.issues.length], ['WEB-2', 'WEB-3', 2]);
  assert.equal(C.createIssue(a.state, { project: 'WEB', title: 'New' }).key, 'WEB-4');
});

test('everyone has their own timer', async () => {
  const [hub, a, b] = await pair();
  const id = task(a, 'First').id;
  C.startTimer(a.state, id); a.share.changed(); await hub.settle();
  assert.equal(b.state.issues[0].timerStart, null);
  assert.equal(b.state.issues[0].live[0].by, 'Anna');
  C.startTimer(b.state, id, Date.now() - 5000); b.share.changed(); await hub.settle();
  assert.ok(a.state.issues[0].timerStart);
  C.stopTimer(a.state, id, Date.now() + 9000); a.share.changed(); await hub.settle();
  assert.equal(b.state.issues[0].live.length, 0);
  assert.ok(b.state.issues[0].timerStart);
  edit(a, id, { status: 'done' }); await hub.settle();
  assert.equal(b.state.issues[0].timerStart, null);
  assert.deepEqual(view(b), view(a));
  assert.deepEqual(a.state.issues[0].worklog.map((w) => w.author).sort(), ['Anna', 'Ben']);
});

test('three members: edits arrive through a third one while the author is offline', async () => {
  const [hub, a, b, c] = await pair(['Anna', 'Ben', 'Vera']);
  hub.power(c, false); await hub.settle();
  edit(a, a.state.issues[0].id, { title: 'Via Ben' }); await hub.settle();
  hub.power(a, false); hub.power(c, true); await hub.settle();
  assert.equal(c.state.issues[0].title, 'Via Ben');
  assert.deepEqual(view(c), view(b));
});

test('an invitation works once; a stale code or a refusal does not let anyone in', async () => {
  const [hub, a] = await pair();
  const sh = a.share.byKey('WEB'), v = hub.add('Vera'), g = hub.add('Greg');
  const code = await a.share.invite(sh);
  v.share.join(code); await hub.settle();
  a.share.approve(a.share.requests()[0]); await hub.settle();
  assert.equal(v.state.projects.length, 1);
  await a.share.invite(sh); // the door is open, but the secret is stale
  g.share.join(code); await hub.settle();
  assert.equal(a.share.requests().length, 0);
  assert.equal(g.state.projects.length + g.state.joins.length, 0);
  assert.match(g.notes[0], /already used/);
  g.share.join(await a.share.invite(sh)); await hub.settle();
  a.share.deny(a.share.requests()[0]); await hub.settle();
  assert.match(g.notes[1], /declined/);
  assert.throws(() => a.share.join(code), /your own/);
});

test('a removed member receives nothing more', async () => {
  const [hub, a, b] = await pair();
  const sh = a.share.byKey('WEB');
  a.share.remove(sh, b.key); await hub.settle();
  edit(a, a.state.issues[0].id, { title: 'Secret' }); await hub.settle();
  assert.equal(b.state.issues[0].title, 'First');
  assert.deepEqual(b.state.shared, {});
  assert.match(b.notes.join(), /ended your access/);
  assert.equal(hub.links.size, 0);
});

test('leaving a project: own copy stays, the owner has a shorter list', async () => {
  const [hub, a, b] = await pair();
  C.deleteProject(b.state, 'WEB'); // deleting it here does not delete it for others
  b.share.changed(); await hub.settle();
  assert.equal(a.state.issues.length, 1);
  const [hub2, x, y] = await pair();
  y.share.leave(y.share.byKey('WEB')); await hub2.settle();
  assert.equal(x.share.members(x.share.byKey('WEB')).length, 1);
  assert.equal(y.state.issues.length, 1);
});

test('taken key: the project gets the next one, edits still flow', async () => {
  const hub = new Hub(), a = hub.add('Anna'), b = hub.add('Ben');
  for (const n of [a, b]) { C.createProject(n.state, { key: 'WEB', name: n.name }); C.createIssue(n.state, { project: 'WEB', title: 'Task ' + n.name }); }
  const sh = await a.share.share('WEB');
  b.share.join(await a.share.invite(sh)); await hub.settle();
  a.share.approve(a.share.requests()[0]); await hub.settle();
  assert.deepEqual(b.state.projects.map((p) => p.key), ['WEB', 'WEB2']);
  assert.equal(task(b, 'Task Anna').key, 'WEB2-1');
  edit(b, task(b, 'Task Anna').id, { title: 'Finished' }); await hub.settle();
  assert.equal(task(a, 'Finished').key, 'WEB-1');
  assert.equal(a.state.issues.length, 1);
});

test('malicious data is rejected', async () => {
  const [hub, a, b] = await pair();
  C.createProject(b.state, { key: 'MY', name: 'Private' });
  const mine = C.createIssue(b.state, { project: 'MY', title: 'Private task' });
  const pid = Object.keys(a.state.shared)[0], id = b.state.issues[0].id, dev = a.key.slice(0, 16), at = Date.now() + 1000;
  const before = JSON.stringify(view(b));
  b.share.message(a.key, { t: 'delta', id: pid, entries: [
    [mine.id, 'f:title', 'Hacked', at, dev], [mine.id, 'del', true, at, dev], [id, 'f:status', '"><img>', at, dev], [id, 'f:key', 'X', at, dev], [id, 'f:__proto__', {}, at, dev],
    ['__proto__', 'f:title', 'x', at, dev], ['constructor', 'del', true, at, dev], [id, 'f:estimate', 'a lot', at, dev], [id, 'c:1', { text: 5 }, at, dev], [id, 'f:title', '', at, dev], null, 5, [id],
  ], vv: { __proto__: 5 } });
  await hub.settle();
  assert.equal(JSON.stringify(view(b)), before);
  assert.equal({}.title, undefined);
  b.share.message(a.key, { t: 'delta', id: pid, entries: [[id, 'f:title', 'From the future', Date.now() + 9e8, dev]] });
  await hub.settle();
  assert.equal(JSON.stringify(view(b)), before);
  assert.match(b.notes.join(), /date or time/);
  // A forged member list without the owner's signature
  const sh = b.state.shared[pid];
  b.share.message(a.key, { t: 'hello', v: 1, name: 'Anna', projects: [{ id: pid, owner: sh.owner, vv: {}, list: { n: 99, members: [sh.list.members[0]], sig: 'aa' } }] });
  await hub.settle();
  assert.equal(b.state.shared[pid].list.members.length, 2);
});

test('the email is listed only when the sign-in is confirmed', async () => {
  const hub = new Hub(), a = hub.add('Anna'), b = hub.add('Ben'), c = hub.add('Vera');
  C.createProject(a.state, { key: 'WEB', name: 'Site' });
  const sh = await a.share.share('WEB');
  b.google = 'good'; c.google = 'fake';
  for (const n of [b, c]) { n.share.join(await a.share.invite(sh)); await hub.settle(); a.share.approve(a.share.requests()[0]); await hub.settle(); }
  assert.deepEqual(a.share.members(a.share.byKey('WEB')).map((m) => m.email), ['', 'a@example.com', '']);
});

test('random edits of three members with interruptions converge', async () => {
  const [hub, ...n] = await pair(['Anna', 'Ben', 'Vera']);
  let seed = 7;
  const rnd = (k) => { seed = (seed * 48271) % 2147483647; return seed % k; };
  for (let step = 0; step < 250; step++) {
    const x = n[rnd(3)], list = x.state.issues, i = list[rnd(list.length || 1)];
    const op = rnd(9);
    if (op === 0) hub.power(x, !x.up);
    else if (op === 1 || !i) C.createIssue(x.state, { project: 'WEB', title: 'T' + step, type: ['task', 'epic', 'subtask'][rnd(3)] });
    else if (op === 2 && list.length > 3) C.deleteIssue(x.state, i.id);
    else if (op === 3) C.addComment(x.state, i.id, 'c' + step);
    else if (op === 4) C.moveIssue(x.state, i.id, C.STATUSES[rnd(5)].id, null);
    else if (op === 5) { const p = list[rnd(list.length)]; if (C.canBeParent(x.state, i, p)) C.updateIssue(x.state, i.id, { parent: p.id }); }
    else if (op === 6) C.updateIssue(x.state, i.id, { type: ['task', 'epic', 'subtask', 'bug'][rnd(4)] });
    else C.updateIssue(x.state, i.id, { title: 'E' + step, estimate: step });
    x.share.changed();
    if (rnd(3) === 0) await hub.settle();
  }
  for (const x of n) hub.power(x, true);
  await hub.settle();
  assert.deepEqual(view(n[1]), view(n[0]));
  assert.deepEqual(view(n[2]), view(n[0]));
  const keys = n[0].state.issues.map((i) => i.key);
  assert.equal(new Set(keys).size, keys.length);
  const sent = n.map((x) => x.sent); await hub.settle();
  assert.deepEqual(n.map((x) => x.sent), sent, 'traffic stops after convergence');
});

test('real connections: invitation, exchange, an unknown key is refused', { timeout: 60000 }, async () => {
  const testnet = await require('hyperdht/testnet')(3);
  const crypto = require('hypercore-crypto');
  const make = (name) => {
    const net = new Net(crypto.keyPair(), testnet.bootstrap), n = { name, state: C.emptyState(), notes: [] };
    n.state.me = name;
    n.net = net;
    n.share = createShare({ getState: () => n.state, on: { remote() {}, requests() {}, note: (t) => n.notes.push(t) }, net: {
      key: net.key, setPeers: (k, d) => net.setPeers(k, d), send: (p, m) => net.send(p, m), sign: async (t) => net.sign(t), verify: async (t, s, k) => net.verify(t, s, k),
      random: async (b) => net.random(b), googleToken: async () => null, verifyGoogle: async () => null } });
    net.on('open', (p) => n.share.open(p)); net.on('close', (p) => n.share.close(p)); net.on('message', (p, m) => n.share.message(p, m));
    n.share.start();
    return n;
  };
  const until = async (f) => { for (let k = 0; k < 300; k++) { if (f()) return; await new Promise((r) => setTimeout(r, 50)); } throw new Error('timed out: ' + f); };
  const a = make('Anna'), b = make('Ben'), x = make('Stranger');
  try {
    assert.equal(a.net.swarm, null); // no network access without shared projects
    C.createProject(a.state, { key: 'WEB', name: 'Site' });
    for (let k = 0; k < 1500; k++) C.createIssue(a.state, { project: 'WEB', title: 'Task ' + k, description: 'text '.repeat(400) });
    const sh = await a.share.share('WEB');
    b.share.join(await a.share.invite(sh));
    await until(() => a.share.requests().length);
    a.share.approve(a.share.requests()[0]);
    await until(() => b.state.issues.length === 1500);
    assert.deepEqual(view(b), view(a));
    edit(b, b.state.issues[0].id, { title: 'Over the network' });
    await until(() => task(a, 'Over the network'));
    // No invitations are left: an unknown key cannot even connect
    let met = false;
    x.net.on('open', () => { met = true; });
    x.net.setPeers([a.net.key], false);
    await new Promise((r) => setTimeout(r, 2500));
    assert.equal(met, false);
    a.share.remove(sh, b.net.key);
    await until(() => !Object.keys(b.state.shared).length);
    await until(() => !a.net.conns.size);
  } finally { for (const n of [a, b, x]) await n.net.destroy(); await testnet.destroy(); }
});
