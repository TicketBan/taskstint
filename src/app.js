'use strict';
/* global Core, Share, I18N, api */
const C = Core, T = I18N.t;
const $ = (id) => document.getElementById(id);
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

let S = C.emptyState();
const ui = {
  page: 'tasks', view: { kind: 'all' }, tab: 'board', open: null, week: 0,
  filter: { type: '', priority: '', assignee: '' }, query: '', hit: 0, searching: false, drafts: {}, quick: '',
};
let dragId = null;

// ---------- Icons ----------
const P = {
  board: '<rect x="3" y="4" width="5" height="16" rx="1"/><rect x="10" y="4" width="5" height="11" rx="1"/><rect x="17" y="4" width="4" height="7" rx="1"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>', plus: '<path d="M12 5v14M5 12h14"/>', x: '<path d="M6 6l12 12M18 6L6 18"/>',
  import: '<path d="M12 3v12M7 10l5 5 5-5M4 20h16"/>', export: '<path d="M12 16V4M7 9l5-5 5 5M4 20h16"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4M5 5l2.8 2.8M16.2 16.2L19 19M19 5l-2.8 2.8M7.8 16.2L5 19"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="M16 16l5 5"/>', trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>',
  send: '<path d="M4 12l16-8-6 16-3-7z"/>', left: '<path d="M15 5l-7 7 7 7"/>', right: '<path d="M9 5l7 7-7 7"/>',
  people: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.6-4 3-6 6.5-6s5.900 2 6.500 6M16 5a3.500 3.500 0 010 6.500M18 14.500c2 .8 3.200 2.700 3.500 5.500"/>', all: '<path d="M4 6h16M4 12h16M4 18h10"/>', me: '<circle cx="12" cy="8" r="4"/><path d="M4 21c1-5 4-7 8-7s7 2 8 7"/>', late: '<path d="M5 21V4h12l-2 4 2 4H5"/>',
  task: '<path d="M5 12l5 5 9-10"/>', story: '<path d="M6 3h12v18l-6-5-6 5z"/>', bug: '<circle cx="12" cy="12" r="6"/>', epic: '<path d="M13 2L5 14h6l-1 8 9-13h-6z"/>', subtask: '<path d="M6 4v10h12M14 10l4 4-4 4"/>',
  highest: '<path d="M5 12l7-7 7 7M5 19l7-7 7 7"/>', high: '<path d="M5 15l7-7 7 7"/>', medium: '<path d="M5 9h14M5 15h14"/>', low: '<path d="M5 9l7 7 7-7"/>', lowest: '<path d="M5 5l7 7 7-7M5 12l7 7 7-7"/>',
};
const ic = (n) => `<svg viewBox="0 0 24 24" aria-hidden="true">${P[n]}</svg>`;
const PLAY = '<svg class="solid" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4l13 8-13 8z"/></svg>';
const PAUSE = '<svg class="solid" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 4h4v16H6zM14 4h4v16h-4z"/></svg>';

const COLORS = ['#1264a3', '#2e8b57', '#b8562a', '#7d3fb5', '#c2185b', '#00798c', '#8a6d00', '#51606e'];
function avatar(name) {
  if (!name) return `<span class="ava none" title="${T('No assignee')}">?</span>`;
  let h = 0;
  for (const c of name) h = (h * 31 + c.codePointAt(0)) >>> 0;
  const ini = name.trim().split(/\s+/).slice(0, 2).map((w) => [...w][0]).join('').toUpperCase();
  return `<span class="ava" style="background:${COLORS[h % COLORS.length]}" title="${esc(name)}">${esc(ini)}</span>`;
}
const typeIc = (t) => `<span class="ty ty-${t}" title="${C.nameOf(C.TYPES, t)}">${ic(t)}</span>`;
const prioIc = (p) => `<span class="pr pr-${p}" title="${T('Priority')}: ${C.nameOf(C.PRIORITIES, p)}">${ic(p)}</span>`;
const statusChip = (s) => `<span class="st st-${s}">${C.nameOf(C.STATUSES, s)}</span>`;
const options = (list, cur) => list.map((o) => `<option value="${esc(o.id)}"${o.id === cur ? ' selected' : ''}>${esc(o.name)}</option>`).join('');
const fmtDate = (d) => (d ? new Date(d + 'T12:00').toLocaleDateString(I18N.locale(), { day: 'numeric', month: 'short' }) : '');
const fmtTime = (t) => new Date(t).toLocaleTimeString(I18N.locale(), { hour: '2-digit', minute: '2-digit' });
const isLate = (i) => i.due && i.status !== 'done' && i.due < C.dayKey(Date.now());

// ---------- Saving ----------
let saveTimer = null;
function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(async () => {
    saveTimer = null;
    const err = await api.save(JSON.stringify(S));
    if (err) toast(T('Could not save your data: {err}', { err }), true);
  }, 200);
}
let loaded = false;
addEventListener('beforeunload', () => {
  if (!loaded) return;
  if (document.activeElement) document.activeElement.blur(); // commit an unfinished edit
  clearTimeout(saveTimer);
  api.saveSync(JSON.stringify(S));
});

function toast(text, bad) {
  const el = document.createElement('div');
  el.className = 'toast' + (bad ? ' bad' : '');
  el.textContent = text;
  $('toasts').append(el);
  setTimeout(() => el.remove(), bad ? 9000 : 4000);
}

// ---------- Queries ----------
function people() {
  const set = new Set([S.me]);
  S.issues.forEach((i) => i.assignee && set.add(i.assignee));
  if (share) S.projects.forEach((p) => { const sh = share.byKey(p.key); if (sh) sh.list.members.forEach((m) => set.add(m.name)); });
  return [...set].sort((a, b) => (b === S.me) - (a === S.me) || a.localeCompare(b, I18N.locale()));
}
const VIEWS = {
  all: { get title() { return T('All tasks'); }, icon: 'all', test: () => true },
  mine: { get title() { return T('Assigned to me'); }, icon: 'me', test: (i) => i.assignee === S.me },
  late: { get title() { return T('Overdue'); }, icon: 'late', test: isLate },
};
function viewTest(v) {
  if (v.kind === 'project') return (i) => i.project === v.id;
  if (v.kind === 'user') return (i) => i.assignee === v.id;
  return VIEWS[v.kind].test;
}
function viewIssues() {
  const f = ui.filter, test = viewTest(ui.view);
  return S.issues.filter((i) => test(i) && (!f.type || i.type === f.type) && (!f.priority || i.priority === f.priority)
    && (!f.assignee || (f.assignee === '-' ? !i.assignee : i.assignee === f.assignee.slice(1))))
    .sort((a, b) => a.rank - b.rank);
}
function searchHits() {
  const words = ui.query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  return S.issues.filter((i) => {
    const hay = [i.key, i.title, i.description, i.assignee, ...i.labels].join(' ').toLowerCase();
    return words.every((w) => hay.includes(w));
  }).sort((a, b) => b.updated - a.updated).slice(0, 12);
}

// ---------- Rendering ----------
// Rendering waits while the mouse button is down: otherwise a blur edit would swallow the click.
// While someone types in a task field, remote edits do not recreate that field.
let pointerDown = false, queued = false, keepThread = false, editing = false, shown = null;
function render() {
  if (queued) return;
  queued = true;
  if (!pointerDown) setTimeout(flush, 0);
}
function release() {
  if (!pointerDown) return;
  pointerDown = false;
  if (queued) setTimeout(flush, 0);
}
addEventListener('pointerdown', () => { pointerDown = true; }, true);
for (const e of ['pointerup', 'dragend', 'drop']) addEventListener(e, release, true);
addEventListener('blur', (e) => { if (e.target === window) release(); });
// A select list or a system window may take pointerup for itself.
addEventListener('pointermove', (e) => { if (!e.buttons && !dragId) release(); }, true);

function focusSelector(el) {
  if (!el || el === document.body || el.closest('dialog')) return null;
  if (el.id) return '#' + el.id;
  const parts = ['f', 'act', 'id', 'open', 'filter', 'view', 'tab'].filter((k) => el.dataset[k] !== undefined).map((k) => `[data-${k}="${CSS.escape(el.dataset[k])}"]`);
  const box = el.closest('#main,#sidebar,#thread,#rail,#topbar');
  return parts.length && box ? `#${box.id} ${parts.join('')}` : null;
}
function flush() {
  if (!queued || pointerDown) return;
  queued = false;
  const act = document.activeElement;
  const sel = focusSelector(act);
  const caret = sel && 'selectionStart' in act ? act.selectionStart : null;
  const scroll = {};
  document.querySelectorAll('[data-scroll]').forEach((e) => { scroll[e.dataset.scroll] = [e.scrollTop, e.scrollLeft]; });

  if (document.documentElement.dataset.theme !== S.settings.theme) {
    document.documentElement.dataset.theme = S.settings.theme;
    api.setTheme(S.settings.theme === 'dark');
  }
  if (ui.view.kind === 'project' && !C.getProject(S, ui.view.id)) ui.view = { kind: 'all' };
  if (ui.open && !C.getIssue(S, ui.open)) ui.open = null;
  renderTop(); renderRail(); renderSide();
  if (ui.page === 'report') renderReport(); else renderTasks();
  if (shown !== ui.open || !(keepThread || editing)) renderThread();
  keepThread = false;

  document.querySelectorAll('[data-scroll]').forEach((e) => {
    const v = scroll[e.dataset.scroll];
    if (v) [e.scrollTop, e.scrollLeft] = v;
    else if (e.dataset.scroll.startsWith('feed')) e.scrollTop = e.scrollHeight;
  });
  if (sel) {
    const el = document.querySelector(sel);
    if (el && el !== document.activeElement) {
      el.focus({ preventScroll: true });
      if (caret !== null && 'selectionStart' in el) try { el.setSelectionRange(caret, caret); } catch { /* a field without a caret */ }
    }
  }
  tick();
}
function changed() { if (share) share.changed(); save(); render(); }

function renderTop() {
  if (!$('q')) {
    $('topbar').innerHTML = `<div class="search">${ic('search')}<input id="q" type="text" autocomplete="off" spellcheck="false" placeholder="${T('Search tasks (Ctrl+K)')}" aria-label="${T('Search tasks')}"><div id="hits"></div></div>`;
  }
  const hits = searchHits();
  ui.hit = Math.min(ui.hit, Math.max(0, hits.length - 1));
  $('hits').innerHTML = ui.searching && ui.query.trim()
    ? `<div class="results">${hits.map((i, n) => `<button data-hit="${i.id}" class="${n === ui.hit ? 'on' : ''}">${typeIc(i.type)}<span class="muted">${i.key}</span><span class="ell grow">${esc(i.title)}</span>${statusChip(i.status)}</button>`).join('') || `<p>${T('Nothing found')}</p>`}</div>` : '';
}

function renderRail() {
  const b = (act, icon, text, on) => `<button class="rail-btn ${on ? 'on' : ''}" data-act="${act}"><i>${ic(icon)}</i>${text}</button>`;
  $('rail').innerHTML = `<div class="logo" aria-hidden="true">${LOGO}</div>${b('page-tasks', 'board', T('Tasks'), ui.page === 'tasks')}${b('page-report', 'clock', T('Time'), ui.page === 'report')}
    <span class="grow"></span>${b('import', 'import', T('Import'))}${b('export', 'export', T('Export'))}${b('settings', 'gear', T('Settings'))}`;
}

function renderSide() {
  const open = S.issues.filter((i) => i.status !== 'done');
  const item = (v, icon, name) => {
    const list = open.filter(viewTest(v));
    const on = ui.page === 'tasks' && ui.view.kind === v.kind && ui.view.id === v.id;
    return `<button class="side-item ${on ? 'on' : ''}" data-view="${v.kind}" data-id="${esc(v.id ?? '')}">${icon}<span class="ell">${esc(name)}</span>${list.some((i) => i.timerStart) ? `<span class="live" title="${T('Timer is running')}"></span>` : ''}<span class="cnt">${list.length || ''}</span></button>`;
  };
  const live = S.issues.filter((i) => i.timerStart);
  $('sidebar').innerHTML = `
    <div class="side-head"><span>Taskstint</span><button class="icon-btn compose" data-act="new-issue" title="${T('New task (Ctrl+N)')}" aria-label="${T('New task')}">${ic('plus')}</button></div>
    <div class="side-list" data-scroll="side">
      ${Object.entries(VIEWS).map(([k, v]) => item({ kind: k }, `<span class="hash">${ic(v.icon)}</span>`, v.title)).join('')}
      <div class="side-title">${T('Projects')}<button class="icon-btn" data-act="new-project" title="${T('New project')}" aria-label="${T('New project')}">${ic('plus')}</button></div>
      ${S.projects.map((p) => item({ kind: 'project', id: p.key }, `<span class="hash">${share && share.byKey(p.key) ? ic('people') : '#'}</span>`, p.name)).join('')}
      ${S.joins.map((j) => `<div class="side-item wait"><span class="ell">${T('Waiting for the owner')}</span><button class="icon-btn" data-act="cancel-join" data-id="${j.pid}" title="${T('Cancel request')}" aria-label="${T('Cancel request')}">${ic('x')}</button></div>`).join('')}
      <button class="side-item" data-act="join"><span class="hash">${ic('people')}</span><span class="ell">${T('Join with a code')}</span></button>
      <div class="side-title">${T('People')}</div>
      ${people().map((n) => item({ kind: 'user', id: n }, avatar(n), n === S.me ? T('{name} (you)', { name: n }) : n)).join('')}
    </div>
    ${live.map((i) => `<div class="huddle"><button class="txt" data-open="${i.id}"><b class="num" data-run="${i.id}"></b><div class="ell">${i.key} ${esc(i.title)}</div></button><button class="stop" data-act="timer" data-id="${i.id}" title="${T('Stop timer')}" aria-label="${T('Stop timer')} ${i.key}">${PAUSE}</button></div>`).join('')}`;
}

const timerText = (i) => T(i.timerStart ? 'Stop timer' : 'Start timer');
const timerBtn = (i) => `<button class="tbtn num ${i.timerStart ? 'live' : ''}" data-act="timer" data-id="${i.id}" aria-label="${timerText(i)} ${i.key}" title="${timerText(i)}">${i.timerStart ? PAUSE : PLAY}<span data-spent="${i.id}"></span></button>`;

function renderTasks() {
  const v = ui.view;
  const project = v.kind === 'project' ? C.getProject(S, v.id) : null;
  const title = project ? `# ${project.name}` : v.kind === 'user' ? v.id : VIEWS[v.kind].title;
  const tabs = [['board', T('Board')], ['backlog', T('Backlog')], ['list', T('List')], ['feed', T('Activity')]];
  const f = ui.filter;
  if (!S.projects.length) {
    $('main').innerHTML = `<div class="empty"><h2>${T('Your tasks will appear here')}</h2><p>${T('Create a project or load tasks from a JSON file, including a Jira export.')}</p>
      <div class="row"><button class="btn primary" data-act="new-project">${T('Create project')}</button><button class="btn" data-act="import">${T('Import JSON')}</button><button class="btn" data-act="join">${T('Join with a code')}</button><button class="btn" data-act="sample">${T('Show an example')}</button></div></div>`;
    return;
  }
  const list = viewIssues(), sh = project && share && share.byKey(project.key);
  let body;
  if (ui.tab === 'board') {
    body = `<div class="board" data-scroll="board">${C.STATUSES.slice(1).map((st) => {
      const cards = list.filter((i) => i.status === st.id && i.type !== 'epic');
      return `<section class="col" data-col="${st.id}"><h3>${st.name}<span class="muted">${cards.length}</span></h3><div class="cards" data-scroll="c-${st.id}">${cards.map(card).join('')}</div></section>`;
    }).join('')}</div>`;
  } else if (ui.tab === 'feed') body = feed(list);
  else body = table(ui.tab === 'backlog' ? list.filter((i) => i.status === 'backlog') : list);

  $('main').innerHTML = `<div class="head"><h1 class="ell">${esc(title)}</h1>${project ? `<span class="muted">${project.key}</span>` : ''}<span class="grow"></span>
    ${project ? `<button class="btn" data-act="share" data-id="${project.key}">${ic('people')}${sh ? T('Members: {n}', { n: sh.list.members.length }) : T('Share')}</button><button class="icon-btn" data-act="del-project" data-id="${project.key}" title="${T('Delete project')}" aria-label="${T('Delete project')}">${ic('trash')}</button>` : ''}
    <button class="btn primary" data-act="new-issue">${ic('plus')}${T('Create task')}</button></div>
    <div class="tabs" role="tablist">${tabs.map(([id, n]) => `<button class="tab ${ui.tab === id ? 'on' : ''}" role="tab" aria-selected="${ui.tab === id}" data-tab="${id}">${n}</button>`).join('')}
    <div class="filters">
      <select data-filter="type" class="${f.type ? 'set' : ''}" aria-label="${T('Type')}"><option value="">${T('Any type')}</option>${options(C.TYPES, f.type)}</select>
      <select data-filter="priority" class="${f.priority ? 'set' : ''}" aria-label="${T('Priority')}"><option value="">${T('Any priority')}</option>${options(C.PRIORITIES, f.priority)}</select>
      <select data-filter="assignee" class="${f.assignee ? 'set' : ''}" aria-label="${T('Assignee')}"><option value="">${T('All assignees')}</option>${options([{ id: '-', name: T('Unassigned') }, ...people().map((n) => ({ id: '=' + n, name: n }))], f.assignee)}</select>
    </div></div>
    <div class="body" data-scroll="${ui.tab}-${v.kind}-${esc(v.id ?? '')}">${body}</div>
    ${project ? `<form class="composer" data-form="quick"><input id="quick" type="text" autocomplete="off" value="${esc(ui.quick)}" placeholder="${T(ui.tab === 'backlog' ? 'New task in #{name} (backlog)' : 'New task in #{name}', { name: esc(project.name) })}" aria-label="${T('New task title')}"><button title="${T('Create')}" aria-label="${T('Create task')}">${ic('send')}</button></form>` : ''}`;
}

const dueChip = (i) => (i.due ? `<span class="${isLate(i) ? 'late' : ''}" title="${T('Due date')}">${T('due {date}', { date: fmtDate(i.due) })}</span>` : '');
function card(i) {
  const parent = i.parent && C.getIssue(S, i.parent);
  return `<article class="card ${i.id === ui.open ? 'on' : ''} ${i.timerStart ? 'live' : ''}" draggable="true" tabindex="0" data-open="${i.id}" data-card="${i.id}">
    <p class="t">${esc(i.title)}</p>
    ${parent || i.labels.length ? `<div class="meta">${parent ? `<span class="chip ell ${parent.type === 'epic' ? 'epic' : ''}" title="${esc(parent.title)}">${esc(parent.title)}</span>` : ''}${i.labels.slice(0, 3).map((l) => `<span class="chip ell">${esc(l)}</span>`).join('')}</div>` : ''}
    <div class="meta">${typeIc(i.type)}<span>${i.key}</span>${prioIc(i.priority)}${dueChip(i)}</div>
    <div class="meta">${timerBtn(i)}${i.estimate ? `<span title="${T('Estimate')}">${T('of {time}', { time: C.fmtDur(i.estimate) })}</span>` : ''}${liveOthers(i).map((n) => `<span class="others ell" title="${T('Working now: {name}', { name: esc(n) })}">${esc(n)}</span>`).join('')}${avatar(i.assignee)}</div></article>`;
}

function table(list) {
  if (!list.length) return `<div class="empty"><h2>${T('No tasks')}</h2><p>${ui.tab === 'backlog' ? T('Tasks that are not on the board yet appear here.') : T('Nothing matches these filters.')}</p></div>`;
  return `<table><thead><tr><th>${T('Key')}</th><th>${T('Task')}</th><th>${T('Status')}</th><th></th><th>${T('Due date')}</th><th>${T('Estimate')}</th><th>${T('Time')}</th><th></th></tr></thead><tbody>
    ${list.map((i) => `<tr data-open="${i.id}" tabindex="0" class="${i.id === ui.open ? 'on' : ''}"><td>${typeIc(i.type)} <span class="muted">${i.key}</span></td><td class="title">${esc(i.title)}</td>
      <td>${ui.tab === 'backlog' ? `<button class="btn" data-act="to-board" data-id="${i.id}">${T('To board')}</button>` : statusChip(i.status)}</td><td>${prioIc(i.priority)}</td><td>${dueChip(i)}</td><td class="num">${i.estimate ? C.fmtDur(i.estimate) : ''}</td><td>${timerBtn(i)}</td><td>${avatar(i.assignee)}</td></tr>`).join('')}</tbody></table>`;
}

const histText = (h) => {
  const list = { status: C.STATUSES, priority: C.PRIORITIES }[h.field];
  const show = (v) => esc(list ? C.nameOf(list, v) : v || T('nobody'));
  return `${{ status: T('Status'), assignee: T('Assignee'), priority: T('Priority') }[h.field]}: ${show(h.from)} → ${show(h.to)}`;
};
const dayName = (k) => {
  if (k === C.dayKey(Date.now())) return T('Today');
  const y = new Date(); y.setDate(y.getDate() - 1);
  return k === C.dayKey(y) ? T('Yesterday') : new Date(k + 'T12:00').toLocaleDateString(I18N.locale(), { day: 'numeric', month: 'long', year: 'numeric' });
};
const message = (who, at, html) => `<div class="msg">${avatar(who)}<div><span class="who">${esc(who)}</span><time>${fmtTime(at)}</time><div class="x">${html}</div></div></div>`;
function messages(events) {
  let day = '';
  return events.map((e) => {
    const k = C.dayKey(e.at);
    const sep = k === day ? '' : `<div class="day">${dayName(k)}</div>`;
    day = k;
    return sep + message(e.by, e.at, e.html);
  }).join('');
}
function feed(list) {
  const ev = [];
  for (const i of list) {
    const ref = `<button class="link" data-open="${i.id}">${i.key} ${esc(i.title)}</button>`;
    ev.push({ at: i.created, by: i.reporter || S.me, html: T('Task created: {ref}', { ref }) });
    i.history.forEach((h) => ev.push({ at: h.at, by: h.by, html: `${ref}\n${histText(h)}` }));
    i.comments.forEach((c) => ev.push({ at: c.created, by: c.author, html: `${ref}\n${esc(c.text)}` }));
    i.worklog.forEach((w) => ev.push({ at: w.manual ? w.start : w.start + w.seconds * 1000, by: w.author, html: `${ref}\n${T('Time logged: {time}', { time: C.fmtDur(w.seconds) })}${w.note ? `. ${esc(w.note)}` : ''}` }));
  }
  ev.sort((a, b) => a.at - b.at);
  return `<div class="feed">${messages(ev.slice(-200)) || `<div class="empty"><h2>${T('Quiet so far')}</h2><p>${T('New tasks, comments and time entries will appear here.')}</p></div>`}</div>`;
}

function renderReport() {
  const now = new Date();
  const mon = new Date(now.getFullYear(), now.getMonth(), now.getDate() - ((now.getDay() + 6) % 7) + ui.week * 7);
  const days = Array.from({ length: 7 }, (_, n) => new Date(mon.getFullYear(), mon.getMonth(), mon.getDate() + n));
  const keys = days.map((d) => C.dayKey(d)), today = C.dayKey(now);
  const sheet = C.timesheet(S, S.issues);
  const rows = S.issues.map((i) => ({ i, v: keys.map((k) => (sheet[i.id] || {})[k] || 0) })).filter((r) => r.v.some(Boolean));
  const sum = (a) => a.reduce((x, y) => x + y, 0);
  const cell = (n) => (n ? C.fmtDur(n) : '');
  const cls = (n) => `n num ${keys[n] === today ? 'today' : ''}`;
  const range = `${days[0].toLocaleDateString(I18N.locale(), { day: 'numeric', month: 'short' })} – ${days[6].toLocaleDateString(I18N.locale(), { day: 'numeric', month: 'short', year: 'numeric' })}`;
  $('main').innerHTML = `<div class="head"><h1>${T('Time')}</h1><span class="grow"></span><button class="icon-btn" data-act="week-prev" aria-label="${T('Previous week')}">${ic('left')}</button><b>${range}</b><button class="icon-btn" data-act="week-next" aria-label="${T('Next week')}" ${ui.week >= 0 ? 'disabled style="opacity:.3"' : ''}>${ic('right')}</button>${ui.week ? `<button class="btn" data-act="week-now">${T('This week')}</button>` : ''}</div>
    <div class="tabs"></div><div class="body" data-scroll="report">${rows.length ? `<table class="sheet"><thead><tr><th>${T('Key')}</th><th>${T('Task')}</th>${days.map((d, n) => `<th class="${cls(n)}">${d.toLocaleDateString(I18N.locale(), { weekday: 'short', day: 'numeric' })}</th>`).join('')}<th class="n">${T('Total')}</th></tr></thead>
    <tbody>${rows.map((r) => `<tr data-open="${r.i.id}" tabindex="0"><td>${typeIc(r.i.type)} <span class="muted">${r.i.key}</span></td><td class="title">${esc(r.i.title)}</td>${r.v.map((s, n) => `<td class="${cls(n)}">${cell(s)}</td>`).join('')}<td class="n num"><b>${cell(sum(r.v))}</b></td></tr>`).join('')}</tbody>
    <tfoot><tr><td></td><td>${T('Total')}</td>${keys.map((_, n) => `<td class="${cls(n)}">${cell(sum(rows.map((r) => r.v[n])))}</td>`).join('')}<td class="n num">${cell(sum(rows.map((r) => sum(r.v))))}</td></tr></tfoot></table>`
    : `<div class="empty"><h2>${T('No time logged this week')}</h2><p>${T('Start a timer on a task or log time manually.')}</p></div>`}</div>`;
}

function renderThread() {
  const el = $('thread');
  shown = ui.open;
  editing = false;
  const i = ui.open && C.getIssue(S, ui.open);
  el.classList.toggle('open', !!i);
  if (!i) { el.innerHTML = ''; return; }
  const kids = S.issues.filter((x) => x.parent === i.id).sort((a, b) => a.rank - b.rank);
  const parents = S.issues.filter((x) => C.canBeParent(S, i, x) && (x.project === i.project || x.id === i.parent));
  const childType = i.type === 'epic' ? 'task' : 'subtask';
  const log = [...i.worklog].sort((a, b) => b.start - a.start);
  const ev = [...i.comments.map((c) => ({ at: c.created, by: c.author, html: esc(c.text) })), ...i.history.map((h) => ({ at: h.at, by: h.by, html: `<span class="muted">${histText(h)}</span>` }))].sort((a, b) => a.at - b.at);
  const d = ` data-id="${i.id}"`;
  el.innerHTML = `<div class="head">${typeIc(i.type)}<h2>${i.key}</h2><span class="muted ell"># ${esc(C.getProject(S, i.project).name)}</span><span class="grow"></span>
      <button class="icon-btn" data-act="del-issue"${d} title="${T('Delete task')}" aria-label="${T('Delete task')}">${ic('trash')}</button><button class="icon-btn" data-act="close" title="${T('Close (Esc)')}" aria-label="${T('Close')}">${ic('x')}</button></div>
    <div class="body" data-scroll="t-${i.id}"><div class="pad">
      <textarea class="title-in" rows="1" data-f="title"${d} aria-label="${T('Title')}">${esc(i.title)}</textarea>
      <div class="timer ${i.timerStart ? 'live' : ''}"><button class="go" data-act="timer"${d} aria-label="${timerText(i)}" title="${timerText(i)}">${i.timerStart ? PAUSE : PLAY}</button>
        <div class="grow"><div class="big num" data-clock="${i.id}"></div><div class="muted" style="font-size:13px" data-left="${i.id}"></div>${liveOthers(i).map((n) => `<div class="others">${T('Working now: {name}', { name: esc(n) })}</div>`).join('')}${i.estimate ? `<div class="bar" data-bar="${i.id}"><i></i></div>` : ''}</div></div>
      <div class="fields">
        <label>${T('Status')}</label><select data-f="status"${d} aria-label="${T('Status')}">${options(C.STATUSES, i.status)}</select>
        <label>${T('Assignee')}</label><input data-f="assignee"${d} aria-label="${T('Assignee')}" list="people" value="${esc(i.assignee)}" placeholder="${T('Unassigned')}">
        <label>${T('Priority')}</label><select data-f="priority"${d} aria-label="${T('Priority')}">${options(C.PRIORITIES, i.priority)}</select>
        <label>${T('Type')}</label><select data-f="type"${d} aria-label="${T('Type')}">${options(C.TYPES, i.type)}</select>
        ${i.type === 'epic' ? '' : `<label>${i.type === 'subtask' ? T('Parent') : T('Epic')}</label><select data-f="parent"${d} aria-label="${T('Parent')}"><option value="">${T('None')}</option>${options(parents.map((x) => ({ id: x.id, name: `${x.key} ${x.title}` })), i.parent)}</select>`}
        <label>${T('Estimate')}</label><input data-f="estimate"${d} aria-label="${T('Estimate')}" value="${i.estimate ? C.fmtDur(i.estimate) : ''}" placeholder="${T('For example, 2h 30m')}">
        <label>${T('Due date')}</label><input type="date" max="9999-12-31" data-f="due"${d} aria-label="${T('Due date')}" value="${esc(i.due)}">
        <label>${T('Labels')}</label><input data-f="labels"${d} aria-label="${T('Labels')}" value="${esc(i.labels.join(', '))}" placeholder="${T('Separated by commas')}">
      </div>
      <datalist id="people">${people().map((n) => `<option value="${esc(n)}">`).join('')}</datalist>
      <div class="sec">${T('Description')}</div><textarea class="desc" data-f="description"${d} aria-label="${T('Description')}" placeholder="${T('What to do and how to check it')}">${esc(i.description)}</textarea>
      ${i.type === 'subtask' ? '' : `<div class="sec">${i.type === 'epic' ? T('Tasks in this epic') : T('Subtasks')}<button data-act="new-child" data-type="${childType}"${d}>${T('Add')}</button></div>
      ${kids.map((k) => `<button class="sub" data-open="${k.id}">${typeIc(k.type)}<span class="muted">${k.key}</span><span class="ell">${esc(k.title)}</span>${statusChip(k.status)}</button>`).join('')}
      ${kids.length ? `<div class="wl muted"><span>${T('Time including subtasks:')} <span class="num" data-tree="${i.id}"></span></span></div>` : ''}`}
      <div class="sec">${T('Time log')}<button data-act="log"${d}>${T('Log manually')}</button></div>
      ${log.map((w) => `<div class="wl"><b class="num">${C.fmtDur(w.seconds)}</b><span class="ell muted" title="${esc(w.note)}">${fmtDate(C.dayKey(w.start))}${w.manual ? '' : `, ${fmtTime(w.start)}–${fmtTime(w.start + w.seconds * 1000)}`} · ${esc(w.author)}${w.note ? ` · ${esc(w.note)}` : ''}</span><button data-act="del-log"${d} data-wid="${esc(w.id)}" title="${T('Delete entry')}" aria-label="${T('Delete entry')}">${ic('trash')}</button></div>`).join('') || `<div class="wl muted">${T('Nothing yet')}</div>`}
      </div>${messages(ev)}<div style="height:10px"></div></div>
    <form class="composer" data-form="comment"${d}><textarea id="comment" rows="1" placeholder="${T('Comment on {key}', { key: i.key })}" aria-label="${T('Comment')}">${esc(ui.drafts[i.id] || '')}</textarea><button title="${T('Send (Enter)')}" aria-label="${T('Send')}">${ic('send')}</button></form>`;
}

// Once a second only the digits change, nothing is re-rendered.
function treeSpent(i, now) {
  return C.spent(i, now) + S.issues.filter((x) => x.parent === i.id).reduce((a, x) => a + treeSpent(x, now), 0);
}
function tick() {
  const now = Date.now();
  const map = new Map(S.issues.map((i) => [i.id, i]));
  const each = (attr, fn) => document.querySelectorAll(`[data-${attr}]`).forEach((el) => { const i = map.get(el.dataset[attr]); if (i) fn(el, i); });
  each('spent', (el, i) => { el.textContent = i.timerStart ? C.fmtClock(C.spent(i, now)) : C.fmtDur(C.spent(i, now)); });
  each('run', (el, i) => { el.textContent = C.fmtClock(C.running(i, now)); });
  each('clock', (el, i) => { el.textContent = C.fmtClock(C.spent(i, now)); });
  each('tree', (el, i) => { el.textContent = C.fmtDur(treeSpent(i, now)); });
  each('left', (el, i) => {
    const left = i.estimate - C.spent(i, now);
    el.textContent = !i.estimate ? T('No estimate') : left >= 0 ? T('{left} left of {all}', { left: C.fmtDur(left), all: C.fmtDur(i.estimate) }) : T('{time} over the estimate', { time: C.fmtDur(-left) });
  });
  each('bar', (el, i) => {
    const r = C.spent(i, now) / i.estimate;
    el.classList.toggle('over', r > 1);
    el.firstElementChild.style.width = Math.min(100, r * 100) + '%';
  });
  const live = S.issues.filter((i) => i.timerStart);
  document.title = live.length ? `${C.fmtClock(C.running(live[0], now))} ${live[0].key} – Taskstint` : 'Taskstint';
}
setInterval(tick, 1000);

// ---------- Dialogs ----------
const modal = $('modal');
let onSubmit = null;
function openModal(html, submit, wide) {
  shareView = null;
  modal.className = wide ? 'wide' : '';
  modal.innerHTML = `<form class="form" novalidate>${html}</form>`;
  onSubmit = submit;
  if (!modal.open) modal.showModal();
  const first = modal.querySelector('[autofocus]');
  if (first) first.focus();
}
// The close event comes later and would wipe a dialog opened right after, so check open.
const closeModal = () => { if (modal.open) modal.close(); };
modal.addEventListener('close', () => { if (!modal.open) { modal.innerHTML = ''; onSubmit = null; shareView = null; askNext(); } });
modal.addEventListener('submit', (e) => {
  e.preventDefault();
  if (!onSubmit) return;
  try { onSubmit(Object.fromEntries(new FormData(e.target))); } catch (err) { modal.querySelector('.err').textContent = err.message; }
});
const buttons = (ok, cls = 'primary') => `<p class="err"></p><div class="row end"><button type="button" class="btn" data-act="cancel">${T('Cancel')}</button><button class="btn ${cls}">${ok}</button></div>`;

function confirmBox(title, text, ok, fn) {
  openModal(`<h2>${esc(title)}</h2><p>${esc(text)}</p>${buttons(ok, 'danger')}`, () => { closeModal(); fn(); });
}
function projectDialog(then) {
  openModal(`<h2>${T('New project')}</h2><label class="f">${T('Title')}<input name="name" autofocus autocomplete="off" maxlength="60" placeholder="${T('For example, Website')}"></label>
    <label class="f">${T('Key')}<input name="key" autocomplete="off" maxlength="10" placeholder="WEB"></label><p class="hint">${T('The key becomes part of task numbers: WEB-1, WEB-2.')}</p>${buttons(T('Create project'))}`, (v) => {
    const p = C.createProject(S, v);
    closeModal();
    Object.assign(ui, { page: 'tasks', view: { kind: 'project', id: p.key } });
    changed();
    if (then) then();
  });
  const { name, key } = modal.querySelector('form').elements;
  let own = false;
  key.addEventListener('input', () => { own = !!key.value; });
  name.addEventListener('input', () => { if (!own) key.value = name.value.trim() ? C.suggestKey(S, name.value) : ''; });
}
function issueDialog({ type = 'task', parent = null } = {}) {
  if (!S.projects.length) { projectDialog(() => issueDialog()); return; }
  const cur = parent ? parent.project : ui.view.kind === 'project' ? ui.view.id : S.projects[0].key;
  const who = ui.view.kind === 'user' ? ui.view.id : ui.view.kind === 'mine' ? S.me : '';
  const types = parent ? C.TYPES.filter((t) => (parent.type === 'epic' ? !['epic', 'subtask'].includes(t.id) : t.id === 'subtask')) : C.TYPES.filter((t) => t.id !== 'subtask');
  openModal(`<h2>${parent ? T('New task in {key}', { key: parent.key }) : T('New task')}</h2>
    <label class="f">${T('Title')}<input name="title" autofocus autocomplete="off"></label>
    <div class="two"><label class="f">${T('Project')}<select name="project" ${parent ? 'disabled' : ''}>${options(S.projects.map((p) => ({ id: p.key, name: p.name })), cur)}</select></label>
    <label class="f">${T('Type')}<select name="type">${options(types, type)}</select></label>
    <label class="f">${T('Status')}<select name="status">${options(C.STATUSES, ui.tab === 'backlog' ? 'backlog' : 'todo')}</select></label>
    <label class="f">${T('Priority')}<select name="priority">${options(C.PRIORITIES, 'medium')}</select></label>
    <label class="f">${T('Assignee')}<input name="assignee" autocomplete="off" list="people2" value="${esc(who)}"></label>
    <label class="f">${T('Estimate')}<input name="estimate" autocomplete="off" placeholder="${T('For example, 2h 30m')}"></label></div>
    <label class="f">${T('Description')}<textarea name="description"></textarea></label><datalist id="people2">${people().map((n) => `<option value="${esc(n)}">`).join('')}</datalist>${buttons(T('Create task'))}`, (v) => {
    const estimate = v.estimate.trim() ? C.parseDuration(v.estimate) : 0;
    if (estimate === null) throw new Error(T('Could not read the estimate. Examples: 2h 30m, 45m, 1d'));
    const i = C.createIssue(S, { ...v, assignee: v.assignee.trim(), project: parent ? cur : v.project, estimate, parent: parent && parent.id });
    closeModal();
    ui.open = i.id;
    changed();
  });
}
function logDialog(i) {
  const today = C.dayKey(Date.now());
  openModal(`<h2>${T('Log time on {key}', { key: i.key })}</h2><div class="two"><label class="f">${T('How long')}<input name="time" autofocus autocomplete="off" placeholder="${T('1h 30m')}"></label><label class="f">${T('Day')}<input type="date" name="day" value="${today}" max="${today}"></label></div>
    <label class="f">${T('What was done')}<input name="note" autocomplete="off"></label>${buttons(T('Log time'))}`, (v) => {
    if (v.day > today) throw new Error(T('That day has not come yet'));
    const start = !v.day || v.day === today ? Date.now() : new Date(v.day + 'T12:00').getTime();
    C.addWorklog(S, i.id, { seconds: C.parseDuration(v.time), start, note: v.note.trim() });
    closeModal();
    changed();
  });
}
function renameMe(me) {
  const old = S.me, sw = (o, k) => { if (o[k] === old) o[k] = me; };
  S.issues.forEach((i) => {
    sw(i, 'assignee'); sw(i, 'reporter');
    i.comments.forEach((c) => sw(c, 'author'));
    i.worklog.forEach((w) => sw(w, 'author'));
    i.history.forEach((h) => { sw(h, 'by'); if (h.field === 'assignee') { sw(h, 'from'); sw(h, 'to'); } });
  });
  if (ui.view.kind === 'user') sw(ui.view, 'id');
  S.me = me;
  if (share) { share.changed(); share.helloAll(); }
}
function settingsDialog() {
  openModal(`<h2>${T('Settings')}</h2>${langSelect()}<label class="f">${T('Your name')}<input name="me" autofocus autocomplete="off" maxlength="80" value="${esc(S.me)}"></label><div id="gbox" class="field">${googleBox()}</div>
    <label class="f">${T('Theme')}<select name="theme">${options([{ id: 'light', name: T('Light') }, { id: 'dark', name: T('Dark') }], S.settings.theme)}</select></label>
    <label class="check"><input type="checkbox" name="multi" ${S.settings.multiTimer ? 'checked' : ''}><span>${T('Allow several timers at once')}<br><span class="hint">${T('When off, a new timer stops the previous one.')}</span></span></label>${buttons(T('Save'))}`, (v) => {
    setName(v.me);
    if (v.lang !== S.settings.lang) { S.settings.lang = v.lang; applyLang(); }
    S.settings.theme = v.theme;
    S.settings.multiTimer = !!v.multi;
    closeModal();
    changed();
  });
}

// ---------- Import ----------
const sample = () => JSON.stringify([{
  key: 'WEB-12', title: T('Build the profile page'), type: 'story', status: 'in progress', priority: 'high', assignee: T('Anna Bell'),
  estimate: '1d 2h', timeSpent: '3h 20m', due: '2027-01-20', labels: ['frontend'], parent: 'WEB-1', description: T('Text'),
}], null, 2);
let imp = null;
function importDialog() {
  imp = null;
  openModal(`<h2>${T('Import tasks from JSON')}</h2><div class="drop"><p style="margin:0 0 10px">${T('Drop a file here or choose one')}</p><button type="button" class="btn primary" data-act="pick-file">${T('Choose file')}</button></div>
    <label class="f">${T('Or paste JSON')}<textarea name="text" spellcheck="false" placeholder="[{ &quot;title&quot;: &quot;${T('New task')}&quot; }]"></textarea></label>
    <details><summary>${T('Which format works')}</summary><p class="hint">${T('An array of tasks, an object with an issues or tasks field, a Jira REST API response or a Taskstint export. Only title (or summary) is required. Write time as “2h 30m”; a number means seconds.')}</p><pre>${esc(sample())}</pre></details>
    ${buttons(T('Next'))}`, (v) => {
    if (!v.text.trim()) throw new Error(T('Choose a file or paste JSON'));
    readImport(T('Pasted text'), v.text);
  }, true);
}
function readImport(name, text) {
  let data;
  try { data = JSON.parse(text.replace(/^\uFEFF/, '')); } catch (e) { throw new Error(T('This is not valid JSON: {err}', { err: e.message })); }
  const next = { name, data, mode: 'update', target: ui.view.kind === 'project' ? ui.view.id : (S.projects[0] || {}).key || null };
  C.importIssues(S, data, next); // validate before showing the preview
  imp = next;
  previewDialog();
}
function previewDialog() {
  const r = C.importIssues(S, imp.data, imp).report;
  const names = { create: T('Create'), update: T('Update'), skip: T('Skip'), error: T('Error') };
  const n = r.created + r.updated;
  openModal(`<h2>${T('Check the import')}</h2><p style="margin:0 0 12px">${T('{name}: {total} entries. New: {created}, to update: {updated}, skipped: {skipped}, with errors: {errors}.', { ...r, name: esc(imp.name), errors: r.errors.length })}${r.newProjects.length ? ' ' + T('New projects: {list}.', { list: r.newProjects.join(', ') }) : ''}</p>
    <div class="two"><label class="f">${T('If the task already exists')}<select data-imp="mode">${options([{ id: 'update', name: T('Update it') }, { id: 'skip', name: T('Skip') }, { id: 'copy', name: T('Create a copy') }], imp.mode)}</select></label>
    ${S.projects.length ? `<label class="f">${T('Tasks without a project go to')}<select data-imp="target">${options(S.projects.map((p) => ({ id: p.key, name: p.name })), imp.target)}</select></label>` : ''}</div>
    <div class="preview"><table><tbody>${r.rows.slice(0, 300).map((x) => `<tr><td class="a-${x.action}">${names[x.action]}</td><td class="muted">${esc(x.key || '')}</td><td class="title">${esc(x.title)}</td><td>${x.status ? statusChip(x.status) : ''}</td></tr>`).join('')}</tbody></table>${r.rows.length > 300 ? `<p class="hint" style="margin:8px 10px">${T('And {n} more', { n: r.rows.length - 300 })}</p>` : ''}</div>
    ${r.warnings.length ? `<div class="warns">${r.warnings.slice(0, 100).map((w) => `<div>${esc(w)}</div>`).join('')}</div>` : ''}
    <p class="err"></p><div class="row end"><button type="button" class="btn" data-act="cancel">${T('Cancel')}</button><button class="btn primary" ${n ? '' : 'disabled'}>${T('Import: {n}', { n })}</button></div>`, () => {
    const { state, report } = C.importIssues(S, imp.data, imp);
    S = state;
    Object.assign(ui, { page: 'tasks', filter: { type: '', priority: '', assignee: '' } });
    if (report.newProjects.length === 1) ui.view = { kind: 'project', id: report.newProjects[0] };
    else if (ui.view.kind !== 'project' || report.newProjects.length) ui.view = { kind: 'all' };
    imp = null;
    closeModal();
    changed();
    toast(T('Import finished: {created} created, {updated} updated', report));
  }, true);
}
function tryImport(name, text) {
  try { readImport(name, text); } catch (e) {
    importDialog();
    modal.querySelector('.err').textContent = `${name}: ${e.message}`;
  }
}
async function exportJson() {
  if (!S.issues.length) { toast(T('Nothing to export yet')); return; }
  const r = await api.saveJson(`taskstint-${C.dayKey(Date.now())}.json`, JSON.stringify(C.exportData(S), null, 2));
  if (r) toast(r.error ? T('Could not write the file: {err}', { err: r.error }) : T('Saved: {path}', r), !!r.error);
}
// "Show an example": a small set that goes through the regular import.
const demo = () => [
  { key: 'DEMO-1', title: T('Launch the landing page'), type: 'epic', status: 'in progress', priority: 'high' },
  { key: 'DEMO-2', title: T('Write copy for the first screen'), type: 'story', status: 'in progress', priority: 'high', parent: 'DEMO-1', estimate: '3h', timeSpent: '1h 25m', labels: [T('content')] },
  { key: 'DEMO-3', title: T('Request form does not submit in Safari'), type: 'bug', status: 'todo', priority: 'highest', parent: 'DEMO-1', estimate: '2h' },
  { key: 'DEMO-4', title: T('Design the mobile version'), type: 'task', status: 'review', priority: 'medium', parent: 'DEMO-1', estimate: '4h', timeSpent: '4h 30m', labels: [T('design')] },
  { key: 'DEMO-5', title: T('Buy a domain'), type: 'task', status: 'done', priority: 'low', timeSpent: '20m' },
  { key: 'DEMO-6', title: T('Set up the newsletter'), type: 'story', status: 'backlog', priority: 'low' },
].map((x) => ({ ...x, project: { key: 'DEMO', name: T('Example') } }));

// ---------- Language and name ----------
const defaultName = () => I18N.all('Me').includes(S.me);
function applyLang() {
  I18N.set(S.settings.lang);
  document.documentElement.lang = S.settings.lang;
  $('dropzone').textContent = T('Drop the JSON file to import tasks');
  $('thread').setAttribute('aria-label', T('Task'));
  $('topbar').innerHTML = '';
  if (defaultName() && S.me !== T('Me')) renameMe(T('Me'));
}
const langSelect = () => `<label class="f">${T('Language')}<select name="lang">${options(I18N.LANGS, S.settings.lang)}</select></label>`;
function setName(raw) {
  const me = raw.trim();
  if (!me) throw new Error(T('Enter a name'));
  if (me !== S.me) renameMe(me);
}

// ---------- Google sign-in ----------
const gInfo = { ready: false, account: null, busy: false };
const GOOGLE_ERRORS = () => ({ cancelled: T('Sign-in cancelled'), timeout: T('Sign-in took too long. Try again.'), network: T('Cannot reach Google. Check your internet connection.'), token: T('Google did not confirm the sign-in. Try again.'), setup: T('Google sign-in is not set up yet') });
// The mark from logo.svg in reverse colors: purple on white
const LOGO = '<svg class="solid" viewBox="32 42 192 176"><rect x="40" y="50" width="108" height="56" rx="18" fill="#4a154b"/><rect x="100" y="118" width="56" height="92" rx="18" fill="#4a154b"/><circle cx="188" cy="78" r="30" fill="#2bac76"/><path d="M188 62V78L199 85" fill="none" stroke="#fff" stroke-width="9" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const G_LOGO = '<svg class="g" viewBox="0 0 48 48" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.5 0 6.7 1.2 9.2 3.6l6.9-6.9C35.9 2.4 30.5 0 24 0 14.6 0 6.5 5.4 2.6 13.2l8 6.2C12.4 13.7 17.7 9.5 24 9.5z"/><path fill="#4285F4" d="M47 24.6c0-1.6-.2-3.1-.4-4.6H24v9h12.9c-.6 3-2.2 5.5-4.8 7.2l7.7 6C44.4 38 47 31.8 47 24.6z"/><path fill="#FBBC05" d="M10.5 28.6c-.5-1.5-.8-3-.8-4.6s.3-3.1.8-4.6l-8-6.2C.9 16.5 0 20.1 0 24s.9 7.5 2.6 10.8z"/><path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.7-6c-2.2 1.5-4.9 2.3-8.2 2.3-6.3 0-11.6-4.2-13.5-9.9l-8 6.2C6.5 42.6 14.6 48 24 48z"/></svg>';
function googleBox() {
  if (!gInfo.ready && !gInfo.account) return ''; // this build has no Google Client ID
  if (gInfo.account) return `<div class="gbox"><span class="ell grow">${G_LOGO}${esc(gInfo.account.email)}</span><button type="button" class="btn" data-act="google-out">${T('Sign out')}</button></div>`;
  if (gInfo.busy) return `<div class="gbox"><span class="grow">${T('Finish signing in in your browser')}</span><button type="button" class="btn" data-act="google-cancel">${T('Cancel')}</button></div>`;
  return `<button type="button" class="btn google" data-act="google-in">${G_LOGO}${T('Sign in with Google')}</button><p class="hint" style="margin:6px 0 0">${T('This shows the project owner that it is really you. Everything also works without signing in.')}</p>`;
}
const showGoogle = () => { const b = $('gbox'); if (b) b.innerHTML = googleBox(); };
async function googleIn() {
  gInfo.busy = true;
  showGoogle();
  const r = await api.net.googleIn({ done: T('Done! Go back to Taskstint, you can close this tab.'), failed: T('Sign-in cancelled. You can close this tab.') });
  gInfo.busy = false;
  if (r.error) { if (r.error !== 'cancelled') toast(GOOGLE_ERRORS()[r.error] || GOOGLE_ERRORS().network, true); } else {
    gInfo.account = { email: r.email, name: r.name };
    const name = modal.querySelector('[name=me]');
    if (name && (!name.value.trim() || I18N.all('Me').includes(name.value.trim()))) name.value = r.name;
  }
  showGoogle();
}
function welcomeDialog() {
  const typed = modal.open && modal.querySelector('[name=me]') ? modal.querySelector('[name=me]').value : '';
  openModal(`<h2>${T('Welcome to Taskstint')}</h2>${langSelect()}<label class="f">${T('Your name')}<input name="me" autofocus autocomplete="off" maxlength="80" value="${esc(typed)}" placeholder="${T('Members of shared projects will see it')}"></label>
    <div id="gbox" class="field">${googleBox()}</div><p class="err"></p><div class="row end"><button class="btn primary">${T('Get started')}</button></div>`, (v) => {
    if (v.me.trim()) setName(v.me);
    closeModal();
    changed();
  });
  modal.querySelector('[name=lang]').addEventListener('change', (e) => { S.settings.lang = e.target.value; applyLang(); welcomeDialog(); render(); });
}

// ---------- Shared projects ----------
let share = null, shareView = null, shareError = '';
const needShare = () => { if (share) return true; toast(T('Shared projects are unavailable: {err}', { err: shareError }), true); return false; };
const nameField = () => (defaultName() ? `<label class="f">${T('Your name')}<input name="me" autocomplete="off" maxlength="80" placeholder="${T('Members of shared projects will see it')}"></label>` : '');
const saveName = (v) => { if (v.me !== undefined) { if (!v.me.trim() || I18N.all('Me').includes(v.me.trim())) throw new Error(T('Enter a name')); setName(v.me); } };
const fail = (e) => { const el = modal.querySelector('.err'); if (el) el.textContent = e.message; else toast(e.message, true); };
const liveOthers = (i) => {
  const sh = i.live && i.live.length && share && share.byKey(i.project);
  if (!sh) return [];
  const devs = share.memberDevs(sh);
  return i.live.filter((x) => devs.has(x.dev)).map((x) => x.by);
};
function shareDialog(key, code = '') {
  if (!needShare()) return;
  const p = C.getProject(S, key), sh = share.byKey(key);
  if (!sh) {
    openModal(`<h2>${T('Share “{name}”', { name: esc(p.name) })}</h2><p>${T('Members can see and change every task in this project. They cannot see your other projects.')}</p>
      <p class="hint">${T('The computers connect directly. Data is encrypted on the way and is not stored anywhere else. Changes are sent while Taskstint is open on both sides. Members can see each other’s IP addresses.')}</p>${nameField()}${buttons(T('Share project'))}`, async (v) => {
      try {
        saveName(v);
        const made = await share.share(key);
        shareDialog(key, await share.invite(made));
        changed();
      } catch (e) { fail(e); }
    });
    return;
  }
  if (code && !sh.invites.some((x) => x.secret === Share.decodeInvite(code).secret)) code = ''; // the code has been used
  const mine = share.isOwner(sh), list = share.members(sh), asks = share.requests().filter((r) => r.pid === sh.id);
  const html = `<h2>${T('Members of “{name}”', { name: esc(p.name) })}</h2>
    ${asks.map((r) => `<div class="member ask">${avatar(r.name)}<div class="grow"><b>${esc(r.name)}</b><div class="hint">${requestText(r)}</div></div><button type="button" class="btn" data-act="deny" data-id="${r.peer}">${T('Decline')}</button><button type="button" class="btn primary" data-act="approve" data-id="${r.peer}">${T('Accept')}</button></div>`).join('')}
    ${list.map((m) => `<div class="member">${avatar(m.name)}<div class="grow"><b class="ell">${esc(m.me ? T('{name} (you)', { name: m.name }) : m.name)}</b><div class="hint">${[m.owner ? T('Owner') : '', esc(m.email)].filter(Boolean).join(' · ')}</div></div><span class="net ${m.online ? 'on' : ''}">${m.online ? T('Online') : T('Offline')}</span>${mine && !m.me ? `<button type="button" class="icon-btn" data-act="kick" data-id="${m.key}" title="${T('Remove')}" aria-label="${T('Remove')} ${esc(m.name)}">${ic('x')}</button>` : ''}</div>`).join('')}
    ${code ? `<div class="sec">${T('Invitation code')}</div><textarea class="code" readonly rows="3" aria-label="${T('Invitation code')}">${code}</textarea><p class="hint">${T('Send the code to one person in a private message. It works once, for 24 hours. When your colleague enters it, you will see a request. Taskstint must be open on both sides.')}</p>` : ''}
    <p class="err"></p><div class="row end"><button type="button" class="btn" data-act="leave" data-id="${key}">${mine ? T('Stop sharing with everyone') : T('Leave project')}</button><span class="grow"></span>
      ${mine ? `<button type="button" class="btn ${code ? '' : 'primary'}" data-act="invite" data-id="${key}">${code ? T('Another code') : T('Invite')}</button>` : ''}${code ? `<button type="button" class="btn primary" data-act="copy">${T('Copy code')}</button>` : `<button type="button" class="btn" data-act="cancel">${T('Done')}</button>`}</div>`;
  if (modal.open && shareView && shareView.html === html) return;
  openModal(html, closeModal);
  shareView = { key, code, html };
}
const requestText = (r) => [r.email ? T('Google confirmed the address {email}', { email: esc(r.email) }) : T('Identity not confirmed. Make sure it is your colleague who entered the code.'),
  people().includes(r.name) ? T('There is already someone with this name.') : ''].filter(Boolean).join(' ');
// Show a request at once, but never over an open dialog. If closed without an answer, it stays in the member list.
function askNext() {
  if (!share) return;
  if (modal.open) { if (shareView) shareDialog(shareView.key, shareView.code); return; }
  const r = share.requests().find((x) => !x.seen);
  if (!r) return;
  r.seen = true;
  const p = S.projects.find((x) => share.byKey(x.key) && share.byKey(x.key).id === r.pid);
  openModal(`<h2>${T('Let this person join?')}</h2><div class="member">${avatar(r.name)}<div class="grow"><b>${esc(r.name)}</b><div class="hint">${T('Project “{name}”', { name: esc(p.name) })}</div></div></div><p>${requestText(r)}</p>
    <p class="err"></p><div class="row end"><button type="button" class="btn" data-act="deny" data-id="${r.peer}">${T('Decline')}</button><button class="btn primary">${T('Accept')}</button></div>`, () => { closeModal(); share.approve(r); });
}
function joinDialog() {
  if (!needShare()) return;
  openModal(`<h2>${T('Join a project')}</h2><label class="f">${T('Invitation code')}<textarea name="code" class="code" rows="3" autofocus spellcheck="false" placeholder="TS1.…"></textarea></label>${nameField()}
    <p class="hint">${T('The project owner will confirm. Taskstint must be open on both sides. Members can see each other’s IP addresses.')}</p>${buttons(T('Join'))}`, (v) => {
    saveName(v);
    share.join(v.code);
    closeModal();
    changed();
    toast(T('Your request will be sent as soon as the project owner is online'));
  });
}
async function initShare() {
  const info = await api.net.info();
  if (info.error) { shareError = info.error; return; }
  Object.assign(gInfo, { ready: info.google, account: info.account });
  share = Share.createShare({
    getState: () => S, net: { key: info.key, ...api.net },
    on: { remote: () => { save(); render(); if (modal.open && shareView) { if (C.getProject(S, shareView.key)) shareDialog(shareView.key, shareView.code); else closeModal(); } }, requests: askNext, note: toast },
  });
  api.net.on((e, a, b) => {
    if (e === 'open') share.open(a);
    else if (e === 'close') share.close(a);
    else if (e === 'message') share.message(a, b);
    else if (e === 'status' && a === 'error') toast(T('Could not go online: {err}', { err: b }), true);
  });
  share.start();
}

// ---------- Events ----------
const ACTIONS = {
  'page-tasks': () => { ui.page = 'tasks'; render(); },
  'page-report': () => { ui.page = 'report'; render(); },
  'week-prev': () => { ui.week--; render(); },
  'week-next': () => { ui.week++; render(); },
  'week-now': () => { ui.week = 0; render(); },
  import: importDialog, export: exportJson, settings: settingsDialog, cancel: closeModal,
  'new-project': () => projectDialog(),
  'new-issue': () => issueDialog(),
  'new-child': (d) => issueDialog({ type: d.type, parent: C.getIssue(S, d.id) }),
  close: () => { ui.open = null; render(); },
  timer: ({ id }) => {
    if (C.getIssue(S, id).timerStart) C.stopTimer(S, id); else C.startTimer(S, id);
    changed();
  },
  'to-board': (d) => { C.updateIssue(S, d.id, { status: 'todo' }); changed(); },
  log: (d) => logDialog(C.getIssue(S, d.id)),
  'del-log': (d) => {
    const w = C.getIssue(S, d.id).worklog.find((x) => x.id === d.wid);
    confirmBox(T('Delete this time entry?'), T('{time} will be subtracted from the task. This cannot be undone.', { time: C.fmtDur(w.seconds) }), T('Delete'), () => { C.deleteWorklog(S, d.id, d.wid); changed(); });
  },
  'del-issue': (d) => {
    const i = C.getIssue(S, d.id);
    confirmBox(T('Delete {key}?', { key: i.key }), T('“{title}” will be deleted with its comments and time log. This cannot be undone.', { title: i.title }) + (share && share.byKey(i.project) ? ' ' + T('It will disappear for all project members.') : ''), T('Delete task'), () => { C.deleteIssue(S, d.id); changed(); });
  },
  'del-project': (d) => {
    const n = S.issues.filter((i) => i.project === d.id).length;
    confirmBox(T('Delete project {key}?', { key: d.id }), T('All its tasks ({n}) and their time logs will be deleted too. This cannot be undone.', { n }) + (share && share.byKey(d.id) ? ' ' + T('Other members keep their copies.') : ''), T('Delete project'), async () => { const sh = share && share.byKey(d.id); if (sh) await share.leave(sh); C.deleteProject(S, d.id); changed(); });
  },
  sample: () => { S = C.importIssues(S, demo()).state; ui.view = { kind: 'project', id: 'DEMO' }; changed(); },
  share: (d) => shareDialog(d.id), join: joinDialog, 'google-in': googleIn,
  'google-cancel': () => api.net.googleCancel(),
  'google-out': async () => { await api.net.googleOut(); gInfo.account = null; showGoogle(); },
  invite: async (d) => { try { shareDialog(d.id, await share.invite(share.byKey(d.id))); changed(); } catch (e) { fail(e); } },
  copy: async () => { await api.copy(shareView.code); toast(T('Code copied')); },
  approve: (d) => { const r = share.requests().find((x) => x.peer === d.id); if (r) share.approve(r); },
  deny: (d) => { const r = share.requests().find((x) => x.peer === d.id); if (!shareView) closeModal(); if (r) share.deny(r).then(askNext); },
  'cancel-join': (d) => { share.cancelJoin(d.id); changed(); },
  kick: (d) => {
    const sh = share.byKey(shareView.key), m = share.members(sh).find((x) => x.key === d.id);
    confirmBox(T('Remove {name}?', { name: m.name }), T('New changes will no longer reach this person. What they already received stays on their computer.'), T('Remove'), () => share.remove(sh, d.id));
  },
  leave: (d) => {
    const sh = share.byKey(d.id), mine = share.isOwner(sh);
    confirmBox(mine ? T('Stop sharing?') : T('Leave the project?'), mine ? T('You keep the project. Members keep their copies, but these are no longer shared.') : T('You keep your copy of the project, but changes are no longer sent.'), mine ? T('Stop sharing') : T('Leave'), () => share.leave(sh));
  },
  'pick-file': async () => {
    const r = await api.openJson(T('Import tasks'));
    if (!r) return;
    if (r.error) modal.querySelector('.err').textContent = r.error;
    else tryImport(r.name, r.text);
  },
};
function openHit(id) {
  Object.assign(ui, { open: id, searching: false, query: '' });
  $('q').value = '';
  $('q').blur();
  render();
}
document.addEventListener('click', (e) => {
  if (!e.target.closest('.search') && ui.searching) { ui.searching = false; render(); }
  const t = e.target.closest('[data-act],[data-hit],[data-view],[data-tab],[data-open]');
  if (!t) return;
  const d = t.dataset;
  if (d.act) ACTIONS[d.act](d);
  else if (d.hit) openHit(d.hit);
  else if (d.view) { Object.assign(ui, { page: 'tasks', view: d.id ? { kind: d.view, id: d.id } : { kind: d.view } }); render(); }
  else if (d.tab) { ui.tab = d.tab; render(); }
  else { ui.open = d.open; render(); }
});

document.addEventListener('change', (e) => {
  const d = e.target.dataset;
  if (e.target.matches('select')) release();
  if (d.filter) { ui.filter[d.filter] = e.target.value; render(); return; }
  if (d.imp) { imp[d.imp] = e.target.value; previewDialog(); return; }
  if (!d.f) return;
  editing = false;
  let v = e.target.value;
  if (d.f === 'estimate') {
    v = v.trim() ? C.parseDuration(v) : 0;
    if (v === null) { toast(T('Could not read the estimate. Examples: 2h 30m, 45m, 1d'), true); render(); return; }
  } else if (d.f === 'labels') v = [...new Set(v.split(',').map((x) => x.trim()).filter(Boolean))];
  else if (d.f === 'parent') v = v || null;
  else if (d.f === 'title') v = v.replace(/\s*\n\s*/g, ' ').trim();
  else if (d.f === 'assignee') v = v.trim();
  else if (d.f === 'due') keepThread = true; // dates are typed in parts, keep the field
  C.updateIssue(S, d.id, { [d.f]: v });
  changed();
});
document.addEventListener('input', (e) => {
  if (e.target.id === 'q') { Object.assign(ui, { query: e.target.value, searching: true, hit: 0 }); renderTop(); }
  else if (e.target.id === 'comment') ui.drafts[ui.open] = e.target.value;
  else if (e.target.id === 'quick') ui.quick = e.target.value;
  else if (e.target.dataset.f) editing = true;
});
document.addEventListener('focusout', () => { if (editing) { editing = false; render(); } });
document.addEventListener('focusin', (e) => { if (e.target.id === 'q' && !ui.searching) { ui.searching = true; renderTop(); } });
document.addEventListener('submit', (e) => {
  const kind = e.target.dataset.form;
  if (!kind) return;
  e.preventDefault();
  if (kind === 'quick') {
    if (!ui.quick.trim()) return;
    C.createIssue(S, { project: ui.view.id, title: ui.quick, status: ui.tab === 'backlog' ? 'backlog' : 'todo' });
    ui.quick = '';
  } else {
    if (!C.addComment(S, e.target.dataset.id, ui.drafts[ui.open] || '')) return;
    delete ui.drafts[ui.open];
    setTimeout(() => { const b = document.querySelector('#thread .body'); if (b) b.scrollTop = b.scrollHeight; }, 30);
  }
  changed();
});
document.addEventListener('keydown', (e) => {
  const t = e.target;
  if ((e.ctrlKey || e.metaKey) && !modal.open) {
    if (e.code === 'KeyK') { e.preventDefault(); $('q').focus(); $('q').select(); return; }
    if (e.code === 'KeyN') { e.preventDefault(); issueDialog(); return; }
  }
  if (t.id === 'q') {
    const hits = searchHits();
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      ui.hit = Math.max(0, Math.min(hits.length - 1, ui.hit + (e.key === 'ArrowDown' ? 1 : -1)));
      renderTop();
    } else if (e.key === 'Enter' && hits[ui.hit]) openHit(hits[ui.hit].id);
    else if (e.key === 'Escape') { ui.searching = false; t.blur(); renderTop(); }
    return;
  }
  if (e.key === 'Enter' && !e.isComposing) {
    if (t.id === 'comment' && !e.shiftKey) { e.preventDefault(); t.form.requestSubmit(); }
    else if (t.dataset.f === 'title') { e.preventDefault(); t.blur(); }
    else if (t.matches('article[data-open],tr[data-open]')) { ui.open = t.dataset.open; render(); }
  } else if (e.key === 'Escape' && !modal.open) {
    if (t.matches('input,textarea,select')) t.blur();
    else if (ui.open) { ui.open = null; render(); }
  }
});

// Dragging cards and files
const clearMarks = () => document.querySelectorAll('.over,.before').forEach((x) => x.classList.remove('over', 'before'));
function dropPlace(e) {
  const col = e.target.closest && e.target.closest('[data-col]');
  if (!col) return null;
  const next = [...col.querySelectorAll('[data-card]')].find((c) => {
    const r = c.getBoundingClientRect();
    return c.dataset.card !== dragId && e.clientY < r.top + r.height / 2;
  });
  return { col, next };
}
document.addEventListener('dragstart', (e) => {
  const c = e.target.closest && e.target.closest('[data-card]');
  if (!c) return;
  dragId = c.dataset.card;
  e.dataTransfer.effectAllowed = 'move';
  e.dataTransfer.setData('text/plain', dragId);
  c.classList.add('drag');
});
document.addEventListener('dragend', () => {
  dragId = null;
  clearMarks();
  document.querySelectorAll('.drag').forEach((x) => x.classList.remove('drag'));
});
const hasFiles = (e) => !dragId && [...e.dataTransfer.types].includes('Files');
document.addEventListener('dragover', (e) => {
  if (hasFiles(e)) { e.preventDefault(); $('dropzone').classList.add('on'); return; }
  if (!dragId) return;
  const p = dropPlace(e);
  clearMarks();
  if (!p) return;
  e.preventDefault();
  p.col.classList.add('over');
  if (p.next) p.next.classList.add('before');
});
document.addEventListener('dragleave', (e) => { if (!e.relatedTarget) { $('dropzone').classList.remove('on'); clearMarks(); } });
document.addEventListener('drop', async (e) => {
  if (hasFiles(e)) {
    e.preventDefault();
    $('dropzone').classList.remove('on');
    const file = e.dataTransfer.files[0];
    if (file) tryImport(file.name, await file.text());
    return;
  }
  const p = dragId && dropPlace(e);
  if (!p) return;
  e.preventDefault();
  C.moveIssue(S, dragId, p.col.dataset.col, p.next ? p.next.dataset.card : null);
  dragId = null;
  clearMarks();
  changed();
});

(async () => {
  const { data, broken, locale } = await api.load();
  I18N.set((data && data.settings && data.settings.lang) || I18N.match(locale));
  const base = C.emptyState();
  if (data) S = { ...base, ...data, settings: { ...base.settings, ...data.settings } };
  S.settings.lang = I18N.lang();
  applyLang();
  await initShare();
  loaded = true;
  render();
  if (!data && !broken) welcomeDialog();
  if (broken) toast(T('The data file is damaged. A copy is here: {path}', { path: broken }), true);
  const live = S.issues.filter((i) => i.timerStart);
  if (live.length) toast(T('The timer on {keys} kept running while the app was closed', { keys: live.map((i) => i.key).join(', ') }));
})();
