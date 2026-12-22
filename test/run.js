// The network modules need Node from Electron, the same one the app runs on.
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const files = fs.readdirSync(__dirname).filter((f) => f.endsWith('.test.js')).map((f) => path.join(__dirname, f));
const r = spawnSync(require('electron'), ['--test', '--test-force-exit', ...process.argv.slice(2), ...files], { stdio: 'inherit', timeout: 100000, env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' } });
process.exit(r.status ?? 1);
