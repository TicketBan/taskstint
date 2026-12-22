// Builds dist/Taskstint-<platform>-x64 for the current system. Tests, setup sources and other platforms are left out.
const packager = require('@electron/packager');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const platform = process.platform === 'win32' ? 'win32' : 'linux';
const keep = ['/main.js', '/net.js', '/google.js', '/google.json', '/preload.js', '/package.json', '/src', '/locales', '/node_modules'];
const alien = new RegExp(`/prebuilds/(?!${platform}-x64(/|$))[^/]+`);
const PAK = ['en-US', 'uk', 'ru', 'de', 'es', 'fr', 'pl', 'zh-CN'];
(packager.packager || packager)({
  dir: root, name: 'Taskstint', executableName: platform === 'linux' ? 'taskstint' : 'Taskstint', platform, arch: 'x64', out: path.join(root, 'dist'), overwrite: true, prune: true,
  icon: path.join(root, 'src/icon.ico'), asar: { unpack: '**/*.node' },
  ignore: (p) => p !== '' && (!keep.some((k) => p === k || p.startsWith(k + '/')) || alien.test(p)),
}).then(([out]) => {
  // Chromium's own texts are needed only in the languages of the app.
  for (const f of fs.readdirSync(path.join(out, 'locales'))) if (!PAK.includes(path.basename(f, '.pak'))) fs.rmSync(path.join(out, 'locales', f));
  fs.renameSync(path.join(out, 'LICENSE'), path.join(out, 'LICENSE.electron.txt'));
  fs.copyFileSync(path.join(root, 'LICENSE'), path.join(out, 'LICENSE.txt'));
  fs.copyFileSync(path.join(root, 'THIRD_PARTY_LICENSES.txt'), path.join(out, 'THIRD_PARTY_LICENSES.txt'));
  console.log(out);
}).catch((e) => { console.error(e); process.exit(1); });
