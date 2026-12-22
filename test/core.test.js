const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const C = require('../src/core.js');

const T0 = new Date(2026, 0, 15, 12).getTime();
function setup() {
  const s = C.emptyState();
  C.createProject(s, { key: 'web', name: 'Site' });
  const a = C.createIssue(s, { project: 'WEB', title: 'A' }, T0);
  const b = C.createIssue(s, { project: 'WEB', title: 'B' }, T0);
  return { s, a, b };
}

test('durations', () => {
  assert.equal(C.parseDuration('1d 2h 30m'), 28800 + 9000);
  assert.equal(C.parseDuration('1ч 30м'), 5400);
  assert.equal(C.parseDuration('1 час 5 мин'), 3900);
  assert.equal(C.parseDuration('1,5h'), 5400);
  assert.equal(C.parseDuration('1:30'), 5400);
  assert.equal(C.parseDuration('abc'), null);
  assert.equal(C.parseDuration('5h foo'), null);
  assert.equal(C.parseDuration('90'), null);
  assert.equal(C.fmtClock(3661), '01:01:01');
  assert.equal(C.fmtDur(5400), '1h 30m');
});

test('timer: start, pause, accumulation, only one active', () => {
  const { s, a, b } = setup();
  C.startTimer(s, a.id, T0);
  assert.equal(a.status, 'inprogress');
  assert.equal(C.spent(a, T0 + 60000), 60);
  C.startTimer(s, b.id, T0 + 60000);
  assert.equal(a.timerStart, null);
  assert.equal(a.worklog.length, 1);
  C.stopTimer(s, b.id, T0 + 90000);
  C.startTimer(s, a.id, T0 + 100000);
  assert.equal(C.spent(a, T0 + 110000), 70);
  C.updateIssue(s, a.id, { status: 'done' }, T0 + 110000);
  assert.equal(a.timerStart, null);
  assert.equal(C.logged(a), 70);
  assert.equal(a.resolved, T0 + 110000);
});

test('several timers when allowed', () => {
  const { s, a, b } = setup();
  s.settings.multiTimer = true;
  C.startTimer(s, a.id, T0); C.startTimer(s, b.id, T0);
  assert.ok(a.timerStart && b.timerStart);
});

test('timesheet splits an interval across midnight', () => {
  const { s, a } = setup();
  const start = new Date(2026, 0, 15, 23, 30).getTime();
  C.startTimer(s, a.id, start);
  C.stopTimer(s, a.id, start + 3600e3);
  assert.deepEqual(C.timesheet(s, s.issues)[a.id], { '2026-01-15': 1800, '2026-01-16': 1800 });
});

test('card order after moving', () => {
  const { s, a, b } = setup();
  const c = C.createIssue(s, { project: 'WEB', title: 'C' });
  C.moveIssue(s, c.id, 'todo', a.id);
  const order = () => [...s.issues].sort((x, y) => x.rank - y.rank).map((i) => i.title).join('');
  assert.equal(order(), 'CAB');
  C.moveIssue(s, c.id, 'todo', null);
  assert.equal(order(), 'ABC');
  C.moveIssue(s, b.id, 'todo', b.id);
  assert.equal(order(), 'ABC');
});

test('hierarchy', () => {
  const { s, a } = setup();
  const epic = C.createIssue(s, { project: 'WEB', title: 'E', type: 'epic' });
  C.updateIssue(s, a.id, { parent: epic.id });
  assert.ok(C.canBeParent(s, a, epic));
  assert.ok(!C.canBeParent(s, epic, a));
  C.updateIssue(s, epic.id, { type: 'task' });
  assert.equal(a.parent, null);
});

test('example import', () => {
  const data = JSON.parse(fs.readFileSync(path.join(__dirname, '../examples/tasks.json'), 'utf8'));
  const { state, report } = C.importIssues(C.emptyState(), data);
  assert.equal(report.created, 10);
  assert.deepEqual(report.warnings, []);
  assert.deepEqual(state.projects.map((p) => p.name), ['Website', 'Mobile app']);
  const by = (k) => state.issues.find((i) => i.key === k);
  assert.equal(by('WEB-4').parent, by('WEB-3').id);
  assert.equal(C.logged(by('WEB-2')), 12000);
  assert.equal(C.createIssue(state, { project: 'WEB', title: 'x' }).key, 'WEB-9');
});

test('Jira REST import', () => {
  const data = { issues: [
    { id: '10002', key: 'ABC-7', fields: {
      summary: 'Child', status: { name: 'Waiting', statusCategory: { key: 'indeterminate' } }, issuetype: { name: 'Sub-task', subtask: true },
      priority: { name: 'Highest' }, assignee: { displayName: 'Ann' }, project: { key: 'ABC', name: 'Alpha' }, parent: { key: 'ABC-3' },
      description: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'hello' }] }] },
      timeoriginalestimate: 7200, timespent: 5400, duedate: '2026-02-01', created: '2026-01-10T10:00:00.000+0300', labels: ['x'],
      worklog: { worklogs: [{ id: '1', author: { displayName: 'Ann' }, started: '2026-01-10T11:00:00.000+0300', timeSpentSeconds: 3600 }] },
      comment: { comments: [{ id: '5', author: { displayName: 'Bob' }, body: 'ok', created: '2026-01-11T10:00:00.000+0300' }] } } },
    { id: '10001', key: 'ABC-3', fields: { summary: 'Parent', assignee: null, issuetype: { name: 'Story' }, status: { name: 'To Do' } } },
  ] };
  const { state, report } = C.importIssues(C.emptyState(), data);
  assert.deepEqual(report.warnings, []);
  const [c, p] = state.issues;
  assert.equal(c.parent, p.id);
  assert.equal(c.status, 'inprogress');
  assert.equal(c.type, 'subtask');
  assert.equal(c.description, 'hello');
  assert.equal(c.due, '2026-02-01');
  assert.equal(C.logged(c), 5400);
  assert.equal(c.comments[0].author, 'Bob');
  assert.equal(state.projects[0].name, 'Alpha');
  const again = C.importIssues(state, data);
  assert.equal(again.report.updated, 2);
  assert.equal(C.logged(again.state.issues[0]), 5400);
  assert.equal(again.state.issues[0].comments.length, 1);
});

test('import: modes, errors, the source state is unchanged', () => {
  const { s } = setup();
  const before = JSON.stringify(s);
  const data = [{ key: 'WEB-1', title: 'New' }, { title: '' }, 5, { summary: 'No key', status: 'miracle' }];
  const u = C.importIssues(s, data, { target: 'WEB' });
  assert.equal(JSON.stringify(s), before);
  assert.deepEqual([u.report.created, u.report.updated, u.report.errors.length, u.report.warnings.length], [1, 1, 2, 1]);
  assert.equal(u.state.issues[0].title, 'New');
  assert.equal(u.state.issues[2].key, 'WEB-3');
  const k = C.importIssues(s, data, { mode: 'skip' });
  assert.equal(k.state.issues[0].title, 'A');
  const c = C.importIssues(s, data, { mode: 'copy' });
  assert.equal(c.report.created, 2);
  assert.throws(() => C.importIssues(s, { foo: 1 }));
});

test('numbers in the file do not clash with assigned ones', () => {
  const { state } = C.importIssues(C.emptyState(), [{ title: 'no key', project: 'WEB' }, { key: 'WEB-1', title: 'with key' }], { mode: 'copy' });
  assert.equal(new Set(state.issues.map((i) => i.key)).size, 2);
  const u = C.importIssues(C.emptyState(), [{ title: 'no key', project: 'WEB' }, { key: 'WEB-1', title: 'with key' }]);
  assert.equal(u.report.created, 2, 'an entry without a key must not be overwritten');
});

test('export and re-import keep the data and do not double a running timer', () => {
  const { s, a } = setup();
  C.addComment(s, a.id, 'hello', T0);
  C.startTimer(s, a.id, T0);
  const dump = JSON.parse(JSON.stringify(C.exportData(s, s.issues, T0 + 50000)));
  const fresh = C.importIssues(C.emptyState(), dump);
  assert.equal(C.logged(fresh.state.issues[0]), 50);
  assert.equal(fresh.state.issues[0].comments.length, 1);
  C.stopTimer(s, a.id, T0 + 80000);
  const back = C.importIssues(s, dump);
  assert.equal(C.logged(back.state.issues[0]), 80);
});
