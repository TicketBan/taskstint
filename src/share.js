// Shared projects without a server: merging edits, members and invitations.
// Network and cryptography come from outside (net.js), so the module can be tested in Node.
//
// Each task field is a cell [value, clock, device]: the later edit wins,
// and edits of different fields do not conflict. vv holds how far we have seen the edits of each device.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./core.js'), require('./i18n.js'));
  else root.Share = factory(root.Core, root.I18N);
})(typeof self !== 'undefined' ? self : this, function (C, I18N) {
  'use strict';
  const T = I18N.t;
  const DAY = 864e5, PROTO = 1, MAX_MEMBERS = 50;
  const ID = /^i[a-z0-9]{5,40}$/, DEV = /^[0-9a-f]{16}$/, KEY = /^[0-9a-f]{64}$/, PID = /^[0-9a-f]{32}$/;
  const own = (o, k) => (Object.prototype.hasOwnProperty.call(o, k) ? o[k] : undefined);
  const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
  const devOf = (key) => key.slice(0, 16);
  const same = (a, b) => a === b || JSON.stringify(a) === JSON.stringify(b);

  // ---------- Validation ----------
  // Everything sent or received goes through it: a peer cannot slip in data of another shape.
  const text = (max) => (v) => (typeof v === 'string' ? v.slice(0, max) : undefined);
  const filled = (max) => (v) => (typeof v === 'string' && v.trim() ? v.slice(0, max) : undefined);
  const num = (min, max) => (v) => (Number.isFinite(v) && v >= min && v <= max ? v : undefined);
  const int = (min, max) => (v) => (Number.isInteger(v) && v >= min && v <= max ? v : undefined);
  const oneOf = (list) => (v) => (list.some((x) => x.id === v) ? v : undefined);
  const orNull = (f) => (v) => (v === null || v === undefined ? null : f(v));
  const time = num(0, 8.64e15);
  const FIELDS = {
    num: int(1, 999999999), type: oneOf(C.TYPES), title: filled(1000), description: text(100000),
    status: oneOf(C.STATUSES), priority: oneOf(C.PRIORITIES), assignee: text(200), reporter: text(200),
    labels: (v) => (Array.isArray(v) ? v.filter((x) => typeof x === 'string').slice(0, 100).map((x) => x.slice(0, 200)) : undefined),
    parent: orNull((v) => (typeof v === 'string' && ID.test(v) ? v : undefined)), estimate: num(0, 1e10),
    due: (v) => (v === '' || (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)) ? v : undefined),
    created: time, updated: time, resolved: orNull(time), rank: num(-1e15, 1e15), extId: orNull(text(200)),
  };
  const shape = (spec) => (v) => {
    if (!isObj(v)) return undefined;
    const out = {};
    for (const [k, f] of Object.entries(spec)) {
      out[k] = f(v[k]);
      if (out[k] === undefined) return undefined;
    }
    return out;
  };
  const loose = (v) => text(200)(v === null || v === undefined ? '' : v);
  const LISTS = {
    c: { name: 'comments', at: 'created', clean: shape({ author: loose, created: time, text: text(50000) }) },
    w: { name: 'worklog', at: 'start', clean: shape({ author: loose, start: time, seconds: num(0, 1e8), note: (v) => text(5000)(v || ''), manual: (v) => !!v }) },
    h: { name: 'history', at: 'at', clean: shape({ at: time, by: loose, field: (v) => (['status', 'assignee', 'priority'].includes(v) ? v : undefined), from: loose, to: loose }) },
  };
  const cleanTimer = shape({ by: loose, start: time });
  function clean(id, path, v) {
    if (id === 'p') return path === 'f:name' ? filled(60)(v) : undefined;
    if (path === 'del') return v === true ? true : undefined;
    const kind = path[0], rest = path.slice(2);
    if (path[1] !== ':' || !rest || rest.length > 200) return undefined;
    if (kind === 'f') { const f = own(FIELDS, rest); return f && f(v); }
    if (kind === 't') return DEV.test(rest) ? (v === null ? null : cleanTimer(v)) : undefined;
    const list = own(LISTS, kind);
    return list && (v === null ? null : list.clean(v));
  }
  function cleanVV(v, limit) {
    const out = {};
    if (isObj(v)) for (const [d, c] of Object.entries(v).slice(0, 1000)) if (DEV.test(d) && Number.isInteger(c) && c > 0 && c <= limit) out[d] = c;
    return out;
  }

  // ---------- Invitation code: owner + project + one-time secret ----------
  const hexBytes = (h) => h.match(/../g).map((x) => parseInt(x, 16));
  const toHex = (b) => b.map((x) => x.toString(16).padStart(2, '0')).join('');
  function checksum(b) {
    let x = 1, y = 0;
    for (const n of b) { x = (x + n) % 251; y = (y + x) % 251; }
    return [x, y];
  }
  function encodeInvite({ owner, pid, secret }) {
    const b = hexBytes(owner + pid + secret);
    return 'TS1.' + btoa(String.fromCharCode(...b, ...checksum(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  function decodeInvite(code) {
    const m = String(code).replace(/\s+/g, '').match(/^TS1\.([\w-]+)$/);
    try {
      const b = [...atob(m[1].replace(/-/g, '+').replace(/_/g, '/'))].map((c) => c.charCodeAt(0));
      const body = b.slice(0, 64);
      if (b.length !== 66 || checksum(body).join() !== b.slice(64).join()) throw 0;
      const h = toHex(body);
      return { owner: h.slice(0, 64), pid: h.slice(64, 96), secret: h.slice(96) };
    } catch { throw new Error(T('This code does not work. Copy the whole invitation.')); }
  }

  const listText = (pid, l) => JSON.stringify(['taskstint-members', PROTO, pid, l.n, l.members.map((m) => [m.key, m.name, m.email])]);
  const isMember = (sh, key) => sh.list.members.some((m) => m.key === key);

  // net: { key, setPeers(keys, door), send(peer, msg), drop(peer), sign(text), verify(text, sig, key), random(bytes), googleToken(), verifyGoogle(token, peer) }
  // on: { remote(): data changed, requests(): new join request, note(text, bad) }
  function createShare({ getState, net, on, now = Date.now }) {
    const me = net.key, dev = devOf(me);
    const live = new Map(); // pid → ids of tasks present in the state: those that vanish are treated as deleted
    const sessions = new Map(); // peer → { vv: { pid: vv }, name }
    let requests = [];
    let chain = Promise.resolve();
    const S = () => getState();
    const all = () => Object.values(S().shared);
    const byKey = (key) => all().find((x) => x.key === key);
    const get = (pid) => own(S().shared, pid);
    const issuesOf = (sh) => S().issues.filter((i) => i.project === sh.key);

    // ---------- Local edits → cells ----------
    function capture(sh) {
      const s = S(), seen = live.get(sh.id) || new Set();
      let stamp = 0;
      const tick = () => {
        if (!stamp) { stamp = sh.clock = Math.max(now(), sh.clock + 1); sh.vv[dev] = stamp; }
        return stamp;
      };
      const put = (id, path, raw) => {
        const v = clean(id, path, raw);
        if (v === undefined) return;
        const r = sh.reg[id] || (sh.reg[id] = {}), cur = own(r, path);
        if (cur ? same(cur[0], v) : v === null && path[0] !== 'f') return;
        r[path] = [v, tick(), dev];
      };
      const project = C.getProject(s, sh.key);
      if (project) put('p', 'f:name', project.name);
      const present = new Set();
      for (const i of issuesOf(sh)) {
        if (!ID.test(i.id)) continue;
        present.add(i.id);
        for (const f of Object.keys(FIELDS)) put(i.id, 'f:' + f, f === 'num' ? +i.key.split('-').pop() : i[f]);
        for (const [k, l] of Object.entries(LISTS)) {
          const ids = new Set();
          for (const x of i[l.name]) {
            if (!x.id) x.id = C.uid('h'); // history entries from older versions
            ids.add(String(x.id));
            put(i.id, `${k}:${x.id}`, x);
          }
          for (const path of Object.keys(sh.reg[i.id] || {})) if (path[0] === k && path[1] === ':' && !ids.has(path.slice(2))) put(i.id, path, null);
        }
        put(i.id, 't:' + dev, i.timerStart ? { by: s.me, start: i.timerStart } : null);
      }
      for (const id of seen) if (!present.has(id) && sh.reg[id] && !sh.reg[id].del) bury(sh.reg[id], sh.reg, id, [true, tick(), dev]);
      live.set(sh.id, present);
      return !!stamp;
    }
    // A deleted task leaves a mark and its number, so that the number is not reused.
    function bury(r, reg, id, cell) { reg[id] = r['f:num'] ? { del: cell, 'f:num': r['f:num'] } : { del: cell }; }

    // ---------- Remote cells → state ----------
    function apply(sh, entries) {
      const touched = new Set();
      for (const e of entries) {
        if (!Array.isArray(e) || e.length !== 5) continue;
        const [id, path, raw, c, d] = e;
        if (typeof id !== 'string' || (id !== 'p' && !ID.test(id)) || typeof path !== 'string' || !Number.isInteger(c) || c <= 0 || typeof d !== 'string' || !DEV.test(d)) continue;
        const v = clean(id, path, raw);
        if (v === undefined) continue;
        sh.clock = Math.max(sh.clock, c);
        const r = sh.reg[id] || (sh.reg[id] = {}), cur = own(r, path);
        if (cur && (cur[1] > c || (cur[1] === c && cur[2] >= d))) continue;
        if (r.del && path !== 'f:num') continue;
        if (path === 'del') bury(r, sh.reg, id, [true, c, d]); else r[path] = [v, c, d];
        touched.add(id);
      }
      if (touched.size) materialize(sh, touched);
    }
    function materialize(sh, ids) {
      const s = S(), project = C.getProject(s, sh.key), seen = live.get(sh.id);
      const index = new Map(s.issues.map((i) => [i.id, i]));
      const fresh = [];
      for (const id of ids) {
        const r = sh.reg[id];
        if (id === 'p') { if (r['f:name']) project.name = r['f:name'][0]; continue; }
        let i = index.get(id);
        if (i && i.project !== sh.key) continue; // a shared project cannot change our other tasks
        if (r.del) { if (i) C.deleteIssue(s, id); index.delete(id); seen.delete(id); continue; }
        if (!['num', 'type', 'title', 'status'].every((f) => r['f:' + f])) continue; // the task has not arrived completely yet
        if (!i) {
          i = { id, extId: null, key: '', project: sh.key, type: 'task', title: '', description: '', status: 'todo', priority: 'medium', assignee: '', reporter: '', labels: [], parent: null, estimate: 0, due: '', created: 0, updated: 0, resolved: null, rank: 0, timerStart: null, worklog: [], comments: [], history: [] };
          s.issues.push(i);
          index.set(id, i);
          seen.add(id);
        }
        for (const f of Object.keys(FIELDS)) if (f !== 'num' && r['f:' + f]) i[f] = structuredClone(r['f:' + f][0]);
        i.key = `${sh.key}-${r['f:num'][0]}`;
        const lists = { c: [], w: [], h: [] };
        i.live = [];
        for (const [path, cell] of Object.entries(r)) {
          if (!cell[0]) continue;
          if (path[0] === 't' && path.slice(2) !== dev) i.live.push({ dev: path.slice(2), ...cell[0] });
          else if (lists[path[0]] && path[1] === ':') lists[path[0]].push({ id: path.slice(2), ...cell[0] });
        }
        for (const [k, l] of Object.entries(LISTS)) i[l.name] = lists[k].sort((a, b) => a[l.at] - b[l.at]);
        fresh.push(i);
      }
      for (const i of fresh) if (i.timerStart && i.status === 'done') C.stopTimer(s, i.id, now());
      for (const i of issuesOf(sh)) {
        const parent = i.parent && index.get(i.parent);
        if (parent && !C.canBeParent(s, i, parent)) i.parent = null;
      }
      for (const r of Object.values(sh.reg)) if (r['f:num']) project.seq = Math.max(project.seq, r['f:num'][0]);
      fixNumbers(sh, project);
    }
    // Two people created WEB-13 offline: the earlier task keeps the number, the author of the other one renumbers it.
    function fixNumbers(sh, project) {
      const taken = new Map();
      for (const i of issuesOf(sh).sort((a, b) => a.created - b.created || (a.id < b.id ? -1 : 1))) {
        if (!taken.has(i.key)) { taken.set(i.key, i); continue; }
        const cell = sh.reg[i.id] && sh.reg[i.id]['f:num'];
        const author = cell ? cell[2] : dev;
        if (author !== dev && (sh.owner !== me || sh.list.members.some((m) => devOf(m.key) === author))) continue;
        const old = i.key;
        i.key = `${sh.key}-${++project.seq}`;
        taken.set(i.key, i);
        on.note(T('{old} is taken by another task, “{title}” is now {key}', { old, title: i.title, key: i.key }));
      }
    }

    // ---------- Exchange ----------
    function sendMissing(peer, sh) {
      const sess = sessions.get(peer), vv = sess && sess.vv[sh.id];
      if (!vv) return;
      let out = [], size = 0, any = false;
      const flush = (last) => { net.send(peer, { t: 'delta', id: sh.id, entries: out, vv: last ? { ...sh.vv } : undefined }); out = []; size = 0; };
      for (const [id, r] of Object.entries(sh.reg)) {
        for (const [path, [v, c, d]] of Object.entries(r)) {
          // Newer than our vv: a transfer was cut halfway. The source will resend it; relaying it would loop between members forever.
          if (c <= (vv[d] || 0) || c > (sh.vv[d] || 0)) continue;
          const e = [id, path, v, c, d];
          any = true;
          out.push(e);
          size += JSON.stringify(e).length;
          if (size > 2e6) flush(false);
        }
      }
      if (!any) return;
      flush(true); // vv goes only with the last part: an interrupted transfer loses no edits
      for (const [d, c] of Object.entries(sh.vv)) vv[d] = Math.max(vv[d] || 0, c);
    }
    const spread = (sh) => { for (const peer of sessions.keys()) if (isMember(sh, peer)) sendMissing(peer, sh); };
    // Call after every edit made by the user.
    function changed() { for (const sh of all()) if (capture(sh)) spread(sh); }

    const pack = (sh) => ({ id: sh.id, key: sh.key, name: (C.getProject(S(), sh.key) || {}).name, owner: sh.owner, list: sh.list, vv: sh.vv });
    function hello(peer) {
      const list = all().filter((sh) => isMember(sh, peer));
      if (list.length) net.send(peer, { t: 'hello', v: PROTO, name: S().me, projects: list.map(pack) });
    }
    const helloAll = () => [...sessions.keys()].forEach(hello);
    function refresh() {
      const keys = new Set(S().joins.map((j) => j.owner));
      let door = false;
      for (const sh of all()) {
        sh.list.members.forEach((m) => keys.add(m.key));
        sh.invites = sh.invites.filter((x) => x.exp > now());
        door = door || sh.invites.length > 0;
      }
      keys.delete(me);
      net.setPeers([...keys], door);
    }
    async function checkList(pid, owner, l) {
      if (!isObj(l) || !Number.isInteger(l.n) || !Array.isArray(l.members) || !l.members.length || l.members.length > MAX_MEMBERS || typeof l.sig !== 'string') return null;
      if (!l.members.every((m) => isObj(m) && KEY.test(m.key) && typeof m.name === 'string' && m.name.length <= 80 && typeof m.email === 'string' && m.email.length <= 200)) return null;
      const out = { n: l.n, members: l.members.map(({ key, name, email }) => ({ key, name, email })), sig: l.sig };
      return out.members[0].key === owner && await net.verify(listText(pid, out), l.sig, owner) ? out : null;
    }
    async function setMembers(sh, members) {
      const l = { n: sh.list.n + 1, members };
      l.sig = await net.sign(listText(sh.id, l));
      sh.list = l;
      refresh();
      helloAll();
      on.remote();
    }
    function detach(sh) {
      issuesOf(sh).forEach((i) => { delete i.live; });
      delete S().shared[sh.id];
      live.delete(sh.id);
      requests = requests.filter((r) => r.pid !== sh.id);
    }

    async function onHello(peer, sess, msg) {
      if (msg.v !== PROTO) { on.note(T('The other member has a different Taskstint version. Update the app on both computers.'), true); return; }
      const name = String(msg.name || '').trim().slice(0, 80);
      sess.name = name;
      for (const p of (Array.isArray(msg.projects) ? msg.projects : []).slice(0, 200)) {
        if (!isObj(p) || typeof p.id !== 'string' || !PID.test(p.id)) continue;
        const known = get(p.id);
        const owner = known ? known.owner : peer;
        if (p.owner !== owner) continue;
        const list = !known || (isObj(p.list) && p.list.n > known.list.n) ? await checkList(p.id, owner, p.list) : null;
        let sh = get(p.id);
        if (!sh) {
          const join = S().joins.find((j) => j.owner === peer && j.pid === p.id);
          if (!join) { if (list) net.send(peer, { t: 'leave', id: p.id }); continue; } // we left while the owner was offline
          if (!list || !list.members.some((m) => m.key === me)) continue;
          sh = adopt(p, list);
        } else if (list && list.n > sh.list.n) {
          sh.list = list;
          if (!isMember(sh, me)) {
            detach(sh);
            on.note(T('The owner ended your access to “{name}”. You keep your copy.', { name: (C.getProject(S(), sh.key) || {}).name || sh.key }), true);
            refresh();
            on.remote();
            continue;
          }
          refresh();
          helloAll();
        }
        const m = sh.list.members.find((x) => x.key === peer);
        if (!m) continue;
        sess.vv[sh.id] = cleanVV(p.vv, now() + DAY);
        sendMissing(peer, sh);
        if (sh.owner === me && name && m.name !== name) await setMembers(sh, sh.list.members.map((x) => (x.key === peer ? { ...x, name } : x)));
      }
      on.remote();
    }
    // The invitation is accepted: create the project here. If the key is taken, use the next free one.
    function adopt(p, list) {
      const s = S();
      let key = /^[A-Z][A-Z0-9_]{0,19}$/.test(p.key) ? p.key : 'TASK';
      const name = filled(60)(p.name) || key;
      if (C.getProject(s, key)) {
        const base = key.slice(0, 17);
        let n = 2;
        while (C.getProject(s, base + n)) n++;
        on.note(T('You already use the key {key}, so the shared project got the key {next}', { key, next: base + n }));
        key = base + n;
      }
      C.createProject(s, { key, name });
      s.joins = s.joins.filter((j) => j.pid !== p.id);
      const sh = s.shared[p.id] = { id: p.id, key, owner: p.owner, list, clock: 0, vv: {}, reg: {}, invites: [] };
      live.set(sh.id, new Set());
      refresh();
      helloAll();
      on.note(T('Project “{name}” is connected', { name }));
      return sh;
    }
    function onDelta(peer, sess, msg) {
      const sh = typeof msg.id === 'string' && get(msg.id);
      if (!sh || !isMember(sh, peer) || !sess.vv[sh.id] || !Array.isArray(msg.entries)) return;
      const limit = now() + DAY;
      if (msg.entries.some((e) => Array.isArray(e) && e[3] > limit)) {
        on.note(T('The date or time on {name}’s computer is wrong. Changes from it are not accepted for now.', { name: sess.name }), true);
        return;
      }
      capture(sh); // our own edits first, otherwise the remote ones would overwrite them
      apply(sh, msg.entries);
      if (msg.vv) {
        const vv = cleanVV(msg.vv, limit), theirs = sess.vv[sh.id];
        for (const [d, c] of Object.entries(vv)) { sh.vv[d] = Math.max(sh.vv[d] || 0, c); theirs[d] = Math.max(theirs[d] || 0, c); }
      }
      capture(sh);
      spread(sh);
      on.remote();
    }
    async function onJoin(peer, msg) {
      const sh = typeof msg.id === 'string' && get(msg.id);
      if (sh && isMember(sh, peer)) { hello(peer); return; }
      if (!sh || sh.owner !== me || !sh.invites.some((x) => x.secret === msg.secret && x.exp > now())) {
        net.send(peer, { t: 'denied', id: msg.id, why: 'code' });
        return;
      }
      const name = String(msg.name || '').trim().slice(0, 80) || T('Unknown');
      const google = typeof msg.token === 'string' && msg.token.length < 8000 ? await net.verifyGoogle(msg.token, peer) : null;
      requests = requests.filter((r) => r.peer !== peer || r.pid !== sh.id);
      requests.push({ peer, pid: sh.id, secret: msg.secret, name, email: google ? String(google.email).slice(0, 200) : '' });
      on.requests();
    }
    async function handle(peer, msg) {
      const sess = sessions.get(peer);
      if (!sess || !isObj(msg)) return;
      if (msg.t === 'hello') await onHello(peer, sess, msg);
      else if (msg.t === 'delta') onDelta(peer, sess, msg);
      else if (msg.t === 'join') await onJoin(peer, msg);
      else if (msg.t === 'leave') {
        const sh = typeof msg.id === 'string' && get(msg.id);
        if (sh && sh.owner === me && isMember(sh, peer)) await setMembers(sh, sh.list.members.filter((m) => m.key !== peer));
      } else if (msg.t === 'denied') {
        const s = S(), n = s.joins.length;
        s.joins = s.joins.filter((j) => j.owner !== peer || j.pid !== msg.id);
        if (s.joins.length === n) return;
        on.note(msg.why === 'code' ? T('The invitation was already used or has expired. Ask for a new one.') : T('The project owner declined your request'), true);
        refresh();
        on.remote();
      }
    }
    async function ask(peer) {
      const token = await net.googleToken() || undefined;
      for (const j of S().joins) if (j.owner === peer) net.send(peer, { t: 'join', id: j.pid, secret: j.secret, name: S().me, token });
    }
    const queue = (fn) => { chain = chain.then(fn).catch((e) => console.error(e)); return chain; };

    return {
      // Network events are handled strictly one at a time.
      open: (peer) => queue(async () => {
        sessions.set(peer, { vv: {}, name: '' });
        if (S().joins.some((j) => j.owner === peer)) await ask(peer);
        hello(peer);
      }),
      close: (peer) => queue(() => {
        sessions.delete(peer);
        requests = requests.filter((r) => r.peer !== peer);
        on.requests();
        on.remote();
      }),
      message: (peer, msg) => queue(() => handle(peer, msg)),
      idle: () => chain,
      start() {
        for (const sh of all()) live.set(sh.id, new Set(issuesOf(sh).map((i) => i.id)));
        changed();
        refresh();
      },
      changed,
      helloAll,
      byKey,
      requests: () => requests,
      isOwner: (sh) => sh.owner === me,
      members: (sh) => sh.list.members.map((m) => ({ ...m, me: m.key === me, owner: m.key === sh.owner, online: m.key === me || !!(sessions.get(m.key) && sessions.get(m.key).vv[sh.id]) })),
      memberDevs: (sh) => new Set(sh.list.members.map((m) => devOf(m.key))),
      async share(key) {
        if (byKey(key)) return byKey(key);
        const id = await net.random(16);
        const l = { n: 1, members: [{ key: me, name: S().me.slice(0, 80), email: '' }] };
        l.sig = await net.sign(listText(id, l));
        const sh = S().shared[id] = { id, key, owner: me, list: l, clock: 0, vv: {}, reg: {}, invites: [] };
        capture(sh);
        refresh();
        return sh;
      },
      async invite(sh) {
        const secret = await net.random(16), exp = now() + DAY;
        sh.invites.push({ secret, exp });
        refresh();
        return encodeInvite({ owner: me, pid: sh.id, secret });
      },
      join(code) {
        const v = decodeInvite(code), s = S();
        if (v.owner === me) throw new Error(T('This is your own invitation. Send it to a colleague.'));
        if (get(v.pid)) throw new Error(T('You are already connected to this project'));
        s.joins = [...s.joins.filter((j) => j.pid !== v.pid), { ...v, at: now() }];
        refresh();
        queue(() => (sessions.has(v.owner) ? ask(v.owner) : null)); // a connection may already exist because of another project
      },
      cancelJoin(pid) { const s = S(); s.joins = s.joins.filter((j) => j.pid !== pid); refresh(); },
      approve: (r) => queue(async () => {
        const sh = get(r.pid);
        requests = requests.filter((x) => x !== r);
        if (!sh || !sessions.has(r.peer)) return;
        if (sh.list.members.length >= MAX_MEMBERS) { on.note(T('The project already has the maximum number of members'), true); return; }
        sh.invites = sh.invites.filter((x) => x.secret !== r.secret);
        await setMembers(sh, [...sh.list.members, { key: r.peer, name: r.name, email: r.email }]);
      }),
      deny: (r) => queue(() => {
        const sh = get(r.pid);
        requests = requests.filter((x) => x !== r);
        if (sh) sh.invites = sh.invites.filter((x) => x.secret !== r.secret);
        net.send(r.peer, { t: 'denied', id: r.pid, why: 'owner' });
        refresh();
      }),
      remove: (sh, key) => queue(async () => {
        const members = sh.list.members.filter((m) => m.key !== key);
        const l = { n: sh.list.n + 1, members };
        l.sig = await net.sign(listText(sh.id, l));
        sh.list = l;
        // The removed member gets only the new list, without new edits.
        if (sessions.has(key)) net.send(key, { t: 'hello', v: PROTO, name: S().me, projects: [{ ...pack(sh), vv: {} }] });
        const s = sessions.get(key);
        if (s) delete s.vv[sh.id];
        refresh();
        helloAll();
        on.remote();
      }),
      // The project stays with us but is no longer shared. If the owner leaves, access ends for everyone.
      leave: (sh) => queue(async () => {
        if (sh.owner === me) {
          const l = { n: sh.list.n + 1, members: sh.list.members.slice(0, 1) };
          l.sig = await net.sign(listText(sh.id, l));
          const others = sh.list.members.slice(1);
          sh.list = l;
          for (const m of others) if (sessions.has(m.key)) net.send(m.key, { t: 'hello', v: PROTO, name: S().me, projects: [{ ...pack(sh), vv: {} }] });
        } else if (sessions.has(sh.owner)) net.send(sh.owner, { t: 'leave', id: sh.id });
        detach(sh);
        refresh();
        on.remote();
      }),
    };
  }

  return { createShare, encodeInvite, decodeInvite, clean };
});
