// Builds the .deb and the .tar.gz from dist/Taskstint-linux-x64. Runs on Linux and needs dpkg-deb.
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '../..');
const dist = path.join(root, 'dist');
const { version, description } = require('../../package.json');
const app = path.join(dist, 'Taskstint-linux-x64');
if (!fs.existsSync(path.join(app, 'taskstint'))) throw new Error('Run "npm run dist" first');
const sh = (cmd, ...args) => execFileSync(cmd, args, { stdio: 'inherit' });
const put = (from, to, mode = 0o644) => { fs.mkdirSync(path.dirname(to), { recursive: true }); fs.copyFileSync(from, to); fs.chmodSync(to, mode); };
sh('chmod', '-R', 'u+rwX,go+rX,go-w', app);

// Debian package
const deb = path.join(dist, 'deb');
fs.rmSync(deb, { recursive: true, force: true });
fs.mkdirSync(path.join(deb, 'opt'), { recursive: true });
sh('cp', '-a', app, path.join(deb, 'opt/taskstint'));
fs.chmodSync(path.join(deb, 'opt/taskstint/chrome-sandbox'), 0o4755);
fs.mkdirSync(path.join(deb, 'usr/bin'), { recursive: true });
fs.symlinkSync('/opt/taskstint/taskstint', path.join(deb, 'usr/bin/taskstint'));
put(path.join(__dirname, 'taskstint.desktop'), path.join(deb, 'usr/share/applications/taskstint.desktop'));
put(path.join(root, 'src/logo.svg'), path.join(deb, 'usr/share/icons/hicolor/scalable/apps/taskstint.svg'));
put(path.join(root, 'src/icon.png'), path.join(deb, 'usr/share/icons/hicolor/256x256/apps/taskstint.png'));
put(path.join(root, 'LICENSE'), path.join(deb, 'usr/share/doc/taskstint/copyright'));
const size = Math.ceil(Number(execFileSync('du', ['-sk', deb]).toString().split('\t')[0]));
fs.mkdirSync(path.join(deb, 'DEBIAN'));
fs.writeFileSync(path.join(deb, 'DEBIAN/control'), `Package: taskstint
Version: ${version}
Section: utils
Priority: optional
Architecture: amd64
Maintainer: TicketBan <35073338+TicketBan@users.noreply.github.com>
Installed-Size: ${size}
Depends: libgtk-3-0t64 | libgtk-3-0, libnss3, libasound2t64 | libasound2, libgbm1, libatspi2.0-0t64 | libatspi2.0-0, libxkbcommon0, xdg-utils
Recommends: libsecret-1-0
Homepage: https://github.com/TicketBan/taskstint
Description: ${description}
 Kanban board, backlog, time log and weekly timesheet. Data stays on
 this computer. Projects can be shared directly between computers.
`);
sh('find', deb, '-type', 'd', '-exec', 'chmod', '755', '{}', '+');
sh('dpkg-deb', '--root-owner-group', '-Zxz', '--build', deb, path.join(dist, `taskstint_${version}_amd64.deb`));

// Archive for other distributions
const name = `taskstint-${version}-linux-x64`, tar = path.join(dist, name);
fs.rmSync(tar, { recursive: true, force: true });
fs.mkdirSync(tar);
sh('cp', '-a', app, path.join(tar, 'app'));
put(path.join(__dirname, 'install.sh'), path.join(tar, 'install.sh'), 0o755);
put(path.join(__dirname, 'taskstint.desktop'), path.join(tar, 'taskstint.desktop'));
put(path.join(root, 'src/logo.svg'), path.join(tar, 'taskstint.svg'));
put(path.join(root, 'LICENSE'), path.join(tar, 'LICENSE'));
sh('tar', '-C', dist, '--owner=0', '--group=0', '--numeric-owner', '-czf', path.join(dist, `${name}.tar.gz`), name);
fs.rmSync(deb, { recursive: true });
fs.rmSync(tar, { recursive: true });
