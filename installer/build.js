// Builds dist/Taskstint-Setup-<version>.exe from dist/Taskstint-win32-x64.
// Needs only csc.exe from .NET Framework 4, present in every Windows 10 and 11.
const { execFileSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

const root = path.join(__dirname, '..');
const { version } = require('../package.json');
const appDir = path.join(root, 'dist', 'Taskstint-win32-x64');
// Another output folder can be passed as the first argument.
const out = path.join(path.resolve(process.argv[2] || path.join(root, 'dist')), `Taskstint-Setup-${version}.exe`);
const net = path.join(process.env.WINDIR, 'Microsoft.NET', 'Framework64', 'v4.0.30319');
if (!fs.existsSync(path.join(appDir, 'Taskstint.exe'))) throw new Error('Run "npm run dist" first');

// 1. The setup program
const info = path.join(path.dirname(out), 'version.cs');
fs.writeFileSync(info, `[assembly: System.Reflection.AssemblyVersion("${version}.0")]\n[assembly: System.Reflection.AssemblyFileVersion("${version}.0")]\n`);
const refs = ['WPF/PresentationFramework.dll', 'WPF/PresentationCore.dll', 'WPF/WindowsBase.dll', 'System.Xaml.dll', 'System.dll', 'System.Core.dll', 'Microsoft.CSharp.dll'];
try {
  execFileSync(path.join(net, 'csc.exe'), [
    '/nologo', '/target:winexe', '/optimize+', '/codepage:65001', '/platform:x64', `/out:${out}`,
    `/win32icon:${path.join(root, 'src', 'icon.ico')}`, `/win32manifest:${path.join(__dirname, 'app.manifest')}`,
    `/resource:${path.join(__dirname, 'Window.xaml')},Window.xaml`, `/resource:${path.join(__dirname, 'strings.txt')},strings.txt`, `/resource:${path.join(root, 'src', 'icon.png')},icon.png`,
    ...refs.map((r) => `/r:${path.join(net, r)}`), path.join(__dirname, 'Setup.cs'), info,
  ], { stdio: 'inherit' });
} finally {
  fs.rmSync(info);
}

// 2. Application files.
const files = fs.readdirSync(appDir, { recursive: true, withFileTypes: true })
  .filter((e) => e.isFile())
  .map((e) => path.relative(appDir, path.join(e.parentPath || e.path, e.name)));

const i64 = (n) => { const b = Buffer.alloc(8); b.writeBigInt64LE(BigInt(n)); return b; };
const i32 = (n) => { const b = Buffer.alloc(4); b.writeInt32LE(n); return b; };
function str(s) { // a string in BinaryReader.ReadString format
  const b = Buffer.from(s, 'utf8');
  const len = [];
  let n = b.length;
  do { len.push((n & 127) | (n > 127 ? 128 : 0)); n >>= 7; } while (n);
  return Buffer.concat([Buffer.from(len), b]);
}
const offset = fs.statSync(out).size;
const fd = fs.openSync(out, 'a');
try {
  fs.writeSync(fd, i64(files.reduce((a, f) => a + fs.statSync(path.join(appDir, f)).size, 0)));
  fs.writeSync(fd, i32(files.length));
  for (const f of files) {
    const raw = fs.readFileSync(path.join(appDir, f));
    const packed = zlib.deflateRawSync(raw, { level: 9 });
    for (const b of [str(f), i64(raw.length), i64(packed.length), createHash('sha256').update(raw).digest(), packed]) {
      for (let at = 0; at < b.length;) at += fs.writeSync(fd, b, at);
    }
  }
  fs.writeSync(fd, Buffer.concat([Buffer.from('<<TASKSTINT' + '-PAYLOAD>>'), i64(offset)]));
} catch (e) {
  fs.closeSync(fd);
  fs.rmSync(out);
  throw e;
}
fs.closeSync(fd);
console.log(`${path.relative(root, out)}: ${(fs.statSync(out).size / 1048576).toFixed(0)} MB, ${files.length} files`);

// 3. The version without installation
const zip = path.join(path.dirname(out), `Taskstint-${version}-portable.zip`);
fs.rmSync(zip, { force: true });
const named = path.join(path.dirname(appDir), `Taskstint-${version}`); // the folder name people see in the archive
fs.renameSync(appDir, named);
try {
  execFileSync(path.join(process.env.WINDIR, 'System32', 'tar.exe'), ['-a', '-cf', zip, '-C', path.dirname(named), path.basename(named)], { stdio: 'inherit' });
} finally {
  fs.renameSync(named, appDir);
}
console.log(`${path.relative(root, zip)}: ${(fs.statSync(zip).size / 1048576).toFixed(0)} MB`);
