// Starts the app with a separate data folder. TASKSTINT_EXE tests an installed or packaged copy instead of the sources.
const { _electron } = require('playwright-core');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const root = path.join(__dirname, '../..');
const exe = process.env.TASKSTINT_EXE || '';
const electron = require('electron');
const shots = path.resolve(process.env.TASKSTINT_SHOTS || path.join(root, 'dist', 'e2e'));
fs.mkdirSync(shots, { recursive: true });

const tempData = () => fs.mkdtempSync(path.join(os.tmpdir(), 'taskstint-e2e-'));
async function launch(data, env = {}, args = []) {
  const app = await _electron.launch({ executablePath: exe || electron, args: exe ? args : [root, ...args], env: { ...process.env, TASKSTINT_DATA: data, ...env } });
  const p = await app.firstWindow();
  p.setDefaultTimeout(9000);
  p.on('pageerror', (e) => { console.log('PAGE ERROR', e.message); process.exitCode = 1; });
  p.on('console', (m) => m.type() === 'error' && console.log('CONSOLE', m.text()));
  await p.waitForSelector('#rail button');
  return { app, p, data, shot: (n) => p.screenshot({ path: path.join(shots, n + '.png') }) };
}
// Runs a scenario; prints the step that failed and never hangs.
function run(name, fn) {
  let step = 'start';
  const t0 = Date.now(), open = [];
  const timer = setTimeout(() => { console.log(`${name}: TIMEOUT at "${step}"`); process.exit(2); }, 100000);
  fn({ at: (s) => { step = s; console.log(((Date.now() - t0) / 1000).toFixed(1).padStart(5), s); }, open })
    .then(() => console.log(`${name}: OK`), async (e) => {
      console.log(`${name}: FAILED at "${step}"\n${e.stack.slice(0, 1500)}`);
      process.exitCode = 1;
      for (const [i, x] of open.entries()) await x.shot(`fail-${name}-${i}`).catch(() => {});
    })
    .finally(async () => {
      await Promise.all(open.map((x) => x.app.close().catch(() => {})));
      for (const x of open) fs.rmSync(x.data, { recursive: true, force: true, maxRetries: 5 });
      clearTimeout(timer);
      process.exit();
    });
}
module.exports = { root, exe, electron, shots, tempData, launch, run };
