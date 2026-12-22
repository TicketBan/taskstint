// Tracker logic without any UI: tasks, timers, import and export.
// Runs both in the window (window.Core) and in Node (tests).
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./i18n.js'));
  else root.Core = factory(root.I18N);
})(typeof self !== 'undefined' ? self : this, function (I18N) {
  'use strict';
  const T = I18N.t;
  // The name depends on the language, so it is computed on every access.
  const named = (id, en) => ({ id, en, get name() { return T(en); } });

  const STATUSES = [
    named('backlog', 'Backlog'),
    named('todo', 'To do'),
    named('inprogress', 'In progress'),
    named('review', 'In review'),
    named('done', 'Done'),
  ];
  const TYPES = [
    named('task', 'Task'),
    named('story', 'Story'),
    named('bug', 'Bug'),
    named('epic', 'Epic'),
    named('subtask', 'Subtask'),
  ];
  const PRIORITIES = [
    named('highest', 'Highest'),
    named('high', 'High'),
    named('medium', 'Medium'),
    named('low', 'Low'),
    named('lowest', 'Lowest'),
  ];
  const nameOf = (list, id) => (list.find((x) => x.id === id) || {}).name || id;

  let counter = 0;
  const uid = (p) => p + Date.now().toString(36) + (counter++).toString(36) + Math.random().toString(36).slice(2, 7);

  function emptyState() {
    return { version: 1, me: T('Me'), settings: { multiTimer: false, theme: 'light' }, projects: [], issues: [], shared: {}, joins: [] };
  }

  // ---------- Time ----------
  // Same as Jira: 1 week = 5 days, 1 day = 8 hours.
  const UNIT = { w: 144000, 周: 144000, н: 144000, т: 144000, d: 28800, t: 28800, д: 28800, j: 28800, 天: 28800, 日: 28800, h: 3600, ч: 3600, г: 3600, g: 3600, 小: 3600, 时: 3600, m: 60, м: 60, х: 60, 分: 60, s: 1, с: 1, 秒: 1 };
  // Words whose first letter means something else: Std (de), semana, semaine, tydzień.
  const UNIT_WORDS = [[/^st/, 3600], [/^sem/, 144000], [/^ty/, 144000]];

  // "1d 2h 30m", "1ч 30м", "1:30" → seconds; null if it cannot be parsed.
  function parseDuration(v) {
    if (typeof v === 'number') return Number.isFinite(v) && v >= 0 ? Math.round(v) : null;
    if (typeof v !== 'string') return null;
    const s = v.trim().toLowerCase().replace(/,/g, '.');
    if (!s) return null;
    const clock = s.match(/^(\d+):([0-5]\d)(?::([0-5]\d))?$/);
    if (clock) return +clock[1] * 3600 + +clock[2] * 60 + +(clock[3] || 0);
    const re = /(\d+(?:\.\d+)?)\s*([a-zà-žа-яіїєґ\u4e00-\u9fff]+)\.?\s*/gy;
    let total = 0, pos = 0, m;
    while (pos < s.length && (m = re.exec(s))) {
      const unit = (UNIT_WORDS.find(([w]) => w.test(m[2])) || [])[1] || UNIT[m[2][0]];
      if (!unit) return null;
      total += +m[1] * unit;
      pos = re.lastIndex;
    }
    return pos === s.length ? Math.round(total) : null;
  }
  const pad = (n) => String(n).padStart(2, '0');
  function fmtClock(sec) {
    sec = Math.max(0, Math.floor(sec));
    return `${pad(Math.floor(sec / 3600))}:${pad(Math.floor(sec / 60) % 60)}:${pad(sec % 60)}`;
  }
  function fmtDur(sec) {
    sec = Math.max(0, Math.floor(sec || 0));
    const u = T('h m s').split(' ');
    if (sec < 60) return sec ? sec + u[2] : '0' + u[1];
    const h = Math.floor(sec / 3600), m = Math.floor(sec / 60) % 60;
    return [h && h + u[0], m && m + u[1]].filter(Boolean).join(' ');
  }
  function dayKey(t) {
    const d = new Date(t);
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  }

  // ---------- Projects ----------
  const KEY_RE = /^[A-Z][A-Z0-9_]{0,19}$/;
  const getIssue = (s, id) => s.issues.find((i) => i.id === id);
  const getProject = (s, key) => s.projects.find((p) => p.key === key);

  function createProject(s, { key, name }) {
    key = String(key || '').trim().toUpperCase();
    name = String(name || '').trim();
    if (!name) throw new Error(T('Enter a project name'));
    if (!KEY_RE.test(key)) throw new Error(T('Key: Latin letters and digits, starting with a letter'));
    if (getProject(s, key)) throw new Error(T('A project with the key {key} already exists', { key }));
    const p = { key, name, seq: 0 };
    s.projects.push(p);
    return p;
  }

  const TRANSLIT = { а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'e', ж: 'zh', з: 'z', и: 'i', й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'h', ц: 'c', ч: 'ch', ш: 'sh', щ: 'sch', ы: 'y', э: 'e', ю: 'yu', я: 'ya', і: 'i', ї: 'yi', є: 'ye', ґ: 'g', ä: 'ae', ö: 'oe', ü: 'ue', ß: 'ss', ł: 'l' };
  function suggestKey(s, name) {
    const words = [...String(name).toLowerCase()].map((c) => (c in TRANSLIT ? TRANSLIT[c] : c.normalize('NFD').replace(/[\u0300-\u036f]/g, ''))).join('')
      .toUpperCase().split(/[^A-Z0-9]+/).filter(Boolean);
    let base = words.length > 1 ? words.map((w) => w[0]).join('').slice(0, 5) : (words[0] || '').slice(0, 4);
    base = base.replace(/^\d+/, '') || 'TASK';
    let key = base, n = 2;
    while (getProject(s, key)) key = base + n++;
    return key;
  }

  function deleteProject(s, key) {
    s.projects = s.projects.filter((p) => p.key !== key);
    for (const [id, x] of Object.entries(s.shared || {})) if (x.key === key) delete s.shared[id];
    const gone = new Set(s.issues.filter((i) => i.project === key).map((i) => i.id));
    s.issues = s.issues.filter((i) => !gone.has(i.id));
    s.issues.forEach((i) => { if (gone.has(i.parent)) i.parent = null; });
  }

  // ---------- Tasks ----------
  const topRank = (s) => s.issues.reduce((m, i) => Math.max(m, i.rank), 0) + 1024;

  function createIssue(s, f, now = Date.now()) {
    const project = getProject(s, f.project);
    if (!project) throw new Error(T('Project not found'));
    const title = String(f.title || '').trim();
    if (!title) throw new Error(T('Enter a task title'));
    let num = f.num;
    if (!num) num = project.seq + 1;
    project.seq = Math.max(project.seq, num);
    const issue = {
      id: uid('i'), extId: null, key: `${project.key}-${num}`, project: project.key,
      type: f.type || 'task', title, description: f.description || '',
      status: f.status || 'todo', priority: f.priority || 'medium',
      assignee: f.assignee || '', reporter: f.reporter || s.me, labels: f.labels || [],
      parent: null, estimate: f.estimate || 0, due: f.due || '',
      created: f.created || now, updated: f.updated || now,
      resolved: f.status === 'done' ? f.resolved || now : null,
      rank: topRank(s), timerStart: null, worklog: [], comments: [], history: [],
    };
    s.issues.push(issue);
    if (f.parent && canBeParent(s, issue, getIssue(s, f.parent))) issue.parent = f.parent;
    return issue;
  }

  // Jira hierarchy: epic → task/story/bug → subtask.
  function canBeParent(s, issue, parent) {
    if (!parent || parent.id === issue.id || issue.type === 'epic') return false;
    if (issue.type === 'subtask') return parent.type !== 'epic' && parent.type !== 'subtask';
    return parent.type === 'epic';
  }

  function updateIssue(s, id, patch, now = Date.now()) {
    const i = getIssue(s, id);
    if (!i) return null;
    for (const [field, value] of Object.entries(patch)) {
      const from = i[field];
      if (JSON.stringify(from) === JSON.stringify(value)) continue;
      if (field === 'title' && !String(value).trim()) continue;
      i[field] = value;
      i.updated = now;
      if (['status', 'assignee', 'priority'].includes(field)) i.history.push({ id: uid('h'), at: now, by: s.me, field, from, to: value });
      if (field === 'status') {
        i.resolved = value === 'done' ? now : null;
        if (value === 'done') stopTimer(s, id, now);
      }
      if (field === 'type') {
        if (i.parent && !canBeParent(s, i, getIssue(s, i.parent))) i.parent = null;
        s.issues.forEach((c) => { if (c.parent === id && !canBeParent(s, c, i)) c.parent = null; });
      }
    }
    return i;
  }

  // Moving a card: new status and a place before beforeId (null means the end of the column).
  function moveIssue(s, id, status, beforeId, now = Date.now()) {
    const i = updateIssue(s, id, { status }, now);
    if (!i || beforeId === id) return i;
    const col = s.issues.filter((x) => x.status === status && x.id !== id).sort((a, b) => a.rank - b.rank);
    const at = beforeId ? col.findIndex((x) => x.id === beforeId) : -1;
    col.splice(at < 0 ? col.length : at, 0, i);
    const ranks = col.map((x) => x.rank).sort((a, b) => a - b);
    col.forEach((x, n) => { x.rank = ranks[n]; });
    // Spread equal ranks apart so that the order is strict.
    for (let n = 1; n < col.length; n++) if (col[n].rank <= col[n - 1].rank) col[n].rank = col[n - 1].rank + 1;
    return i;
  }

  function deleteIssue(s, id) {
    s.issues = s.issues.filter((i) => i.id !== id);
    s.issues.forEach((i) => { if (i.parent === id) i.parent = null; });
  }

  function addComment(s, id, text, now = Date.now()) {
    text = String(text).trim();
    const i = getIssue(s, id);
    if (!i || !text) return null;
    const c = { id: uid('c'), author: s.me, created: now, text };
    i.comments.push(c);
    i.updated = now;
    return c;
  }

  // ---------- Timers ----------
  const logged = (i) => i.worklog.reduce((a, w) => a + w.seconds, 0);
  const running = (i, now = Date.now()) => (i.timerStart ? Math.max(0, Math.floor((now - i.timerStart) / 1000)) : 0);
  const spent = (i, now = Date.now()) => logged(i) + running(i, now);

  function startTimer(s, id, now = Date.now()) {
    const i = getIssue(s, id);
    if (!i || i.timerStart) return;
    if (!s.settings.multiTimer) s.issues.forEach((x) => { if (x.timerStart) stopTimer(s, x.id, now); });
    // Starting work on a task changes its status.
    if (i.status !== 'inprogress' && i.status !== 'review') updateIssue(s, id, { status: 'inprogress' }, now);
    i.timerStart = now;
    i.updated = now;
  }
  const runEntry = (s, i, now) => ({ id: 'w' + i.timerStart, author: s.me, start: i.timerStart, seconds: running(i, now), note: '', manual: false });
  function stopTimer(s, id, now = Date.now()) {
    const i = getIssue(s, id);
    if (!i || !i.timerStart) return;
    const entry = runEntry(s, i, now);
    if (entry.seconds >= 1) i.worklog.push(entry);
    i.timerStart = null;
    i.updated = now;
  }
  function addWorklog(s, id, { seconds, start, note }, now = Date.now()) {
    if (!(seconds > 0)) throw new Error(T('Could not read the time. Examples: 1h 30m, 45m, 1:30'));
    const i = getIssue(s, id);
    if (!i) return;
    i.worklog.push({ id: uid('w'), author: s.me, start: start || now, seconds, note: note || '', manual: true });
    i.updated = now;
  }
  function deleteWorklog(s, id, wid) {
    const i = getIssue(s, id);
    if (i) i.worklog = i.worklog.filter((w) => w.id !== wid);
  }

  // Seconds per day: { issueId: { 'YYYY-MM-DD': seconds } }. A timer interval that crosses midnight is split.
  function timesheet(s, issues, now = Date.now()) {
    const out = {};
    for (const i of issues) {
      const days = {};
      const list = i.timerStart ? [...i.worklog, runEntry(s, i, now)] : i.worklog;
      for (const w of list) {
        if (w.manual) { const k = dayKey(w.start); days[k] = (days[k] || 0) + w.seconds; continue; }
        let t = w.start, left = w.seconds;
        while (left > 0) {
          const d = new Date(t);
          const midnight = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1).getTime();
          const part = Math.min(left, Math.ceil((midnight - t) / 1000));
          const k = dayKey(t);
          days[k] = (days[k] || 0) + part;
          left -= part;
          t = midnight;
        }
      }
      if (Object.keys(days).length) out[i.id] = days;
    }
    return out;
  }

  // ---------- Import ----------
  const norm = (v) => String(v).toLowerCase().replace(/ё/g, 'е').replace(/[\s_\-]+/g, '');
  const STATUS_MAP = {
    backlog: ['backlog', 'бэклог', 'беклог', 'беклоґ'],
    todo: ['todo', 'open', 'new', 'opened', 'reopened', 'selectedfordevelopment', 'pending', 'квыполнению', 'сделать', 'открыт', 'открыта', 'новая', 'новый', 'новое', 'переоткрыт', 'довиконання', 'відкрито', 'нове', 'zuerledigen', 'offen', 'neu'],
    inprogress: ['inprogress', 'doing', 'started', 'active', 'indevelopment', 'вработе', 'впроцессе', 'вроботі', 'впроцесі', 'inarbeit', 'inbearbeitung'],
    review: ['review', 'inreview', 'codereview', 'testing', 'qa', 'intesting', 'readyforreview', 'напроверке', 'проверка', 'ревью', 'тестирование', 'наперевірці', 'перевірка', 'inprüfung', 'zurprüfung'],
    done: ['done', 'closed', 'resolved', 'complete', 'completed', 'finished', 'готово', 'закрыт', 'закрыта', 'выполнено', 'выполнена', 'решен', 'решена', 'сделано', 'виконано', 'закрито', 'fertig', 'erledigt', 'geschlossen'],
  };
  const TYPE_MAP = {
    task: ['task', 'задача', 'improvement', 'улучшение', 'завдання', 'aufgabe'], story: ['story', 'userstory', 'feature', 'newfeature', 'история', 'фича', 'історія'],
    bug: ['bug', 'defect', 'баг', 'ошибка', 'дефект', 'помилка', 'fehler'], epic: ['epic', 'эпик', 'епік'], subtask: ['subtask', 'подзадача', 'підзавдання', 'unteraufgabe', 'teilaufgabe'],
  };
  const PRIORITY_MAP = {
    highest: ['highest', 'critical', 'blocker', 'urgent', 'критический', 'блокер', 'наивысший', 'срочный', 'критичний', 'терміновий', 'kritisch', 'dringend'], high: ['high', 'major', 'высокий', 'високий', 'hoch'],
    medium: ['medium', 'normal', 'средний', 'обычный', 'середній', 'звичайний', 'mittel'], low: ['low', 'minor', 'низкий', 'низький', 'niedrig'], lowest: ['lowest', 'trivial', 'минимальный', 'самыйнизкий', 'мінімальний', 'minimal'],
  };
  // Extra spellings are in the maps; the names used in the interface are recognised in every language.
  const lookup = (map, list, v) => Object.keys(map).find((k) => map[k].includes(norm(v))) || (list.find((x) => I18N.all(x.en).some((n) => norm(n) === norm(v))) || {}).id;
  const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);
  function pick(o, ...names) {
    for (const n of names) if (o[n] !== undefined && o[n] !== null && o[n] !== '') return o[n];
    return undefined;
  }
  const label = (v) => (isObj(v) ? pick(v, 'displayName', 'name', 'value', 'key', 'emailAddress') : v);
  function toTime(v) {
    if (v === undefined) return undefined;
    const t = typeof v === 'number' ? v : Date.parse(v);
    return Number.isFinite(t) && t > 0 ? t : undefined;
  }
  // Jira Cloud descriptions arrive as a tree (ADF): extract the text.
  function toText(v) {
    if (v === undefined) return undefined;
    if (!isObj(v)) return String(v);
    const walk = (n) => {
      if (!isObj(n)) return '';
      if (n.type === 'text') return n.text || '';
      if (n.type === 'hardBreak') return '\n';
      if (n.type === 'mention' || n.type === 'emoji') return (n.attrs && (n.attrs.text || n.attrs.shortName)) || '';
      const inner = (Array.isArray(n.content) ? n.content : []).map(walk).join('');
      if (n.type === 'listItem') return '• ' + inner;
      return ['paragraph', 'heading', 'codeBlock'].includes(n.type) ? inner + '\n' : inner;
    };
    return walk(v).trim();
  }

  // Maps an entry (our format or Jira REST) to task fields; missing fields stay undefined.
  function normalize(raw, warn) {
    if (!isObj(raw)) throw new Error(T('the entry is not an object'));
    const f = isObj(raw.fields) ? { ...raw, ...raw.fields } : raw;
    const title = pick(f, 'title', 'summary', 'name', 'название', 'назва', 'titel');
    if (title === undefined || isObj(title) || !String(title).trim()) throw new Error(T('no title (title or summary)'));
    const out = { title: String(title).trim() };

    const key = pick(f, 'key');
    if (key !== undefined) {
      const m = String(key).trim().toUpperCase().match(/^([A-Z][A-Z0-9_]{0,19})-([1-9]\d{0,8})$/);
      if (m) Object.assign(out, { key: m[0], projectKey: m[1], num: +m[2] });
      else { warn(T('key “{key}” does not look like ABC-123, a new one will be assigned', { key })); out.ref = String(key); }
    }
    const id = pick(f, 'id');
    if (id !== undefined) out.extId = String(id);
    const project = pick(f, 'project');
    if (project !== undefined) {
      out.projectName = String(label(project));
      if (isObj(project) && project.key) out.projectRef = String(project.key);
    }
    const LIST = { status: STATUSES, type: TYPES, priority: PRIORITIES };
    const mapped = (field, map, v, fallback) => {
      if (v === undefined) return;
      const hit = lookup(map, LIST[field], label(v));
      if (hit) { out[field] = hit; return; }
      out[field] = fallback;
      const text = { status: T('status “{was}” is unknown, using “{now}”'), type: T('type “{was}” is unknown, using “{now}”'), priority: T('priority “{was}” is unknown, using “{now}”') }[field];
      warn(I18N.fill(text, { was: label(v), now: nameOf(LIST[field], fallback) }));
    };
    const st = pick(f, 'status');
    const cat = isObj(st) && isObj(st.statusCategory) ? st.statusCategory.key : undefined;
    if (cat && !lookup(STATUS_MAP, STATUSES, label(st))) out.status = { new: 'todo', indeterminate: 'inprogress', done: 'done' }[cat] || 'todo';
    else mapped('status', STATUS_MAP, st, 'todo');
    const ty = pick(f, 'type', 'issuetype', 'issueType');
    if (isObj(ty) && ty.subtask === true) out.type = 'subtask';
    else mapped('type', TYPE_MAP, ty, 'task');
    mapped('priority', PRIORITY_MAP, pick(f, 'priority'), 'medium');

    const assignee = pick(f, 'assignee');
    if (assignee !== undefined) out.assignee = String(label(assignee) || '');
    const reporter = pick(f, 'reporter');
    if (reporter !== undefined) out.reporter = String(label(reporter) || '');
    out.description = toText(pick(f, 'description'));
    const labels = pick(f, 'labels', 'tags');
    if (labels !== undefined) {
      out.labels = [...new Set((Array.isArray(labels) ? labels : String(labels).split(',')).map((l) => String(label(l)).trim()).filter(Boolean))];
    }
    const due = pick(f, 'due', 'dueDate', 'duedate');
    if (due !== undefined) {
      const iso = String(due).match(/^\d{4}-\d{2}-\d{2}/);
      const t = toTime(due);
      if (t === undefined) warn(T('due date “{due}” was not recognized', { due }));
      else out.due = iso ? iso[0] : dayKey(t);
    }
    const dur = (v, text) => {
      if (v === undefined) return undefined;
      const s = parseDuration(v);
      if (s === null) warn(I18N.fill(text, { v }));
      return s === null ? undefined : s;
    };
    const tt = isObj(f.timetracking) ? f.timetracking : {};
    out.estimate = dur(pick({ a: pick(f, 'estimate', 'timeoriginalestimate', 'originalEstimate'), b: tt.originalEstimateSeconds }, 'a', 'b'), T('estimate “{v}” was not recognized'));
    out.timeSpent = dur(pick({ a: pick(f, 'timeSpent', 'timespent', 'spent'), b: tt.timeSpentSeconds }, 'a', 'b'), T('time spent “{v}” was not recognized'));
    out.created = toTime(pick(f, 'created', 'createdAt'));
    out.updated = toTime(pick(f, 'updated', 'updatedAt'));
    out.resolved = toTime(pick(f, 'resolved', 'resolutiondate'));
    const parent = pick(f, 'parent', 'parentKey', 'epic');
    if (parent !== undefined) out.parentRef = String(isObj(parent) ? pick(parent, 'key', 'id') : parent);

    const listOf = (v, inner) => (Array.isArray(v) ? v : isObj(v) && Array.isArray(v[inner]) ? v[inner] : []).filter(isObj);
    out.comments = listOf(pick(f, 'comments', 'comment'), 'comments').map((c) => ({
      id: c.id !== undefined ? String(c.id) : null, author: String(label(c.author) || T('Unknown')),
      created: toTime(pick(c, 'created', 'createdAt')), text: toText(pick(c, 'text', 'body')) || '',
    })).filter((c) => c.text);
    out.worklog = [];
    for (const w of listOf(pick(f, 'worklog', 'worklogs'), 'worklogs')) {
      const seconds = dur(pick(w, 'seconds', 'timeSpentSeconds', 'timeSpent'), T('logged time “{v}” was not recognized'));
      if (!seconds) continue;
      out.worklog.push({
        id: w.id !== undefined ? String(w.id) : null, author: String(label(w.author) || T('Unknown')),
        start: toTime(pick(w, 'start', 'started')), seconds, note: toText(pick(w, 'note', 'comment')) || '', manual: w.manual !== false,
      });
    }
    return out;
  }

  function extractList(data) {
    if (Array.isArray(data)) return data;
    if (isObj(data)) {
      for (const k of ['issues', 'tasks', 'items', 'задачи', 'завдання', 'aufgaben']) if (Array.isArray(data[k])) return data[k];
      if (data.title || data.summary || data.fields) return [data];
    }
    throw new Error(T('The file has no task list. It must be an array or an object with an issues or tasks field.'));
  }

  // Returns a new state and a report. The source state is not changed, so this also serves the preview.
  // mode: update matches, skip them, or copy everything as new.
  function importIssues(state, data, { target = null, mode = 'update', now = Date.now() } = {}) {
    const list = extractList(data);
    const s = structuredClone(state);
    const report = { total: list.length, created: 0, updated: 0, skipped: 0, errors: [], warnings: [], rows: [], newProjects: [] };
    const declared = isObj(data) && Array.isArray(data.projects) ? data.projects.filter(isObj) : [];
    const refs = new Map();
    const links = [];

    const addProject = (key, name) => {
      const p = createProject(s, { key, name: name || key });
      report.newProjects.push(p.key);
      return p;
    };
    const resolveProject = (n) => {
      for (const key of [n.projectKey, n.projectRef && n.projectRef.toUpperCase()]) {
        if (!key || !KEY_RE.test(key)) continue;
        const d = declared.find((x) => String(x.key).toUpperCase() === key);
        return getProject(s, key) || addProject(key, (d && d.name && String(d.name)) || n.projectName);
      }
      if (n.projectName) {
        const low = n.projectName.toLowerCase();
        const p = s.projects.find((x) => x.key.toLowerCase() === low || x.name.toLowerCase() === low);
        if (p) return p;
        return KEY_RE.test(n.projectName) ? addProject(n.projectName) : addProject(suggestKey(s, n.projectName), n.projectName);
      }
      return getProject(s, target) || s.projects[0] || addProject('TASK', T('Tasks'));
    };

    // Numbers used in the file itself are not given to entries without a key.
    const maxNum = {};
    for (const raw of list) {
      const m = isObj(raw) && String(raw.key || '').trim().toUpperCase().match(/^([A-Z][A-Z0-9_]{0,19})-([1-9]\d{0,8})$/);
      if (m) maxNum[m[1]] = Math.max(maxNum[m[1]] || 0, +m[2]);
    }

    list.forEach((raw, idx) => {
      const where = `#${idx + 1}`;
      const warns = [];
      let n;
      try { n = normalize(raw, (m) => warns.push(m)); } catch (e) {
        report.errors.push(`${where}: ${e.message}`);
        report.rows.push({ action: 'error', title: `${where}: ${e.message}` });
        return;
      }
      warns.forEach((m) => report.warnings.push(`${where} “${n.title}”: ${m}`));
      const project = resolveProject(n);
      let issue = null;
      if (mode !== 'copy') {
        issue = n.key ? s.issues.find((i) => i.key === n.key)
          : n.extId ? s.issues.find((i) => i.project === project.key && i.extId === n.extId) : null;
      }
      const remember = (i) => [n.key, n.ref, n.extId].forEach((r) => { if (r && !refs.has(r)) refs.set(r, i.id); });
      if (issue && mode === 'skip') {
        report.skipped++;
        report.rows.push({ action: 'skip', key: issue.key, title: n.title });
        remember(issue);
        return;
      }
      const isNew = !issue;
      if (isNew) {
        const free = n.num && !s.issues.some((i) => i.key === n.key);
        if (!free) project.seq = Math.max(project.seq, maxNum[project.key] || 0);
        issue = createIssue(s, { ...n, project: project.key, num: free ? n.num : undefined, parent: null }, now);
        issue.extId = n.extId || null;
      } else {
        const patch = {};
        for (const k of ['title', 'description', 'type', 'status', 'priority', 'assignee', 'reporter', 'labels', 'estimate', 'due']) {
          if (n[k] !== undefined) patch[k] = n[k];
        }
        updateIssue(s, issue.id, patch, now);
      }
      for (const c of n.comments) {
        const dup = issue.comments.some((x) => (c.id ? x.id === c.id : x.author === c.author && x.text === c.text && (!c.created || x.created === c.created)));
        if (!dup) issue.comments.push({ ...c, id: c.id || uid('c'), created: c.created || now });
      }
      for (const w of n.worklog) {
        const dup = issue.worklog.some((x) => (w.id ? x.id === w.id : x.author === w.author && x.seconds === w.seconds && (!w.start || x.start === w.start)))
          || (issue.timerStart && w.id === 'w' + issue.timerStart);
        if (!dup) issue.worklog.push({ ...w, id: w.id || uid('w'), start: w.start || n.created || now });
      }
      issue.comments.sort((a, b) => a.created - b.created);
      // Jira gives the total but not always the whole log: add the difference as one entry.
      const rest = isNew && n.timeSpent ? n.timeSpent - logged(issue) : 0;
      if (rest > 0) issue.worklog.push({ id: uid('w'), author: n.assignee || s.me, start: n.updated || n.created || now, seconds: rest, note: T('Imported'), manual: true });

      remember(issue);
      if (n.parentRef) links.push({ issue, ref: n.parentRef, where });
      report[isNew ? 'created' : 'updated']++;
      report.rows.push({ action: isNew ? 'create' : 'update', key: issue.key, title: issue.title, status: issue.status });
    });

    for (const { issue, ref, where } of links) {
      const parent = getIssue(s, refs.get(ref) || refs.get(ref.toUpperCase())) || s.issues.find((i) => i.key === ref.toUpperCase());
      if (!parent) report.warnings.push(`${where} “${issue.title}”: ${T('parent {ref} not found', { ref })}`);
      else if (!canBeParent(s, issue, parent)) report.warnings.push(`${where} “${issue.title}”: ${T('{key} cannot be the parent because of its type', { key: parent.key })}`);
      else issue.parent = parent.id;
    }
    return { state: s, report };
  }

  function exportData(s, issues = s.issues, now = Date.now()) {
    const keys = new Set(issues.map((i) => i.project));
    const iso = (t) => (t ? new Date(t).toISOString() : undefined);
    return {
      format: 'taskstint', version: 1, exported: iso(now),
      projects: s.projects.filter((p) => keys.has(p.key)).map(({ key, name }) => ({ key, name })),
      issues: issues.map((i) => ({
        key: i.key, title: i.title, type: i.type, status: i.status, priority: i.priority,
        assignee: i.assignee || undefined, reporter: i.reporter, labels: i.labels, description: i.description || undefined,
        parent: i.parent ? (getIssue(s, i.parent) || {}).key : undefined,
        estimate: i.estimate || undefined, due: i.due || undefined, timeSpent: spent(i, now),
        created: iso(i.created), updated: iso(i.updated), resolved: iso(i.resolved),
        comments: i.comments.map((c) => ({ ...c, created: iso(c.created) })),
        worklog: (i.timerStart ? [...i.worklog, runEntry(s, i, now)] : i.worklog).map((w) => ({ ...w, start: iso(w.start) })),
      })),
    };
  }

  return {
    STATUSES, TYPES, PRIORITIES, nameOf, uid, emptyState, parseDuration, fmtClock, fmtDur, dayKey, getIssue, getProject,
    createProject, suggestKey, deleteProject, createIssue, canBeParent, updateIssue, moveIssue, deleteIssue, addComment,
    logged, running, spent, startTimer, stopTimer, addWorklog, deleteWorklog, timesheet, importIssues, exportData,
  };
});
