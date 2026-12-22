// Writes THIRD_PARTY_LICENSES.txt from the production dependencies: node tools/licenses.js
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const lock = JSON.parse(fs.readFileSync(path.join(root, 'package-lock.json'), 'utf8')).packages;
const ALLOWED = ['MIT', 'ISC', 'Apache-2.0', 'BSD-2-Clause', 'BSD-3-Clause', '0BSD'];
const line = '='.repeat(80);
const parts = [], texts = new Map(), bad = [];
for (const [dir, info] of Object.entries(lock).sort()) {
  if (!dir || info.dev) continue;
  const at = path.join(root, dir), p = JSON.parse(fs.readFileSync(path.join(at, 'package.json'), 'utf8'));
  if (!ALLOWED.includes(p.license)) bad.push(`${p.name}: ${p.license}`);
  const files = fs.readdirSync(at).filter((f) => /^(licen[cs]e|copying|notice)/i.test(f));
  const author = typeof p.author === 'object' && p.author ? p.author.name : p.author;
  const text = files.map((f) => fs.readFileSync(path.join(at, f), 'utf8').replace(/\r/g, '').trim()).join('\n\n')
    || `${p.license} license, as declared in package.json.${author ? ` Author: ${String(author).replace(/\s*<[^>]*>/, '')}.` : ''}`;
  if (!texts.has(text)) texts.set(text, []);
  texts.get(text).push(`${p.name} ${p.version} (${p.license})`);
}
if (bad.length) { console.error('Check these licenses:\n' + bad.join('\n')); process.exit(1); }
for (const [text, names] of texts) parts.push(`${line}\n${names.join('\n')}\n${line}\n\n${text}\n`);
fs.writeFileSync(path.join(root, 'THIRD_PARTY_LICENSES.txt'), `Taskstint is released under the MIT license (see LICENSE). It includes the software listed below.

Electron (MIT) is included with Chromium, Node.js and FFmpeg. Their licenses are in LICENSE.electron.txt and
LICENSES.chromium.html next to the application. FFmpeg is a separate shared library under LGPL 2.1 or later.

${line}
libsodium, compiled into sodium-native (ISC)
${line}

ISC License

Copyright (c) 2013-2025 Frank Denis <j at pureftpd dot org>

Permission to use, copy, modify, and/or distribute this software for any purpose with or without fee is hereby
granted, provided that the above copyright notice and this permission notice appear in all copies.

THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES WITH REGARD TO THIS SOFTWARE INCLUDING ALL
IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR ANY SPECIAL, DIRECT,
INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS, WHETHER IN
AN ACTION OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS ACTION, ARISING OUT OF OR IN CONNECTION WITH THE USE OR
PERFORMANCE OF THIS SOFTWARE.

${parts.join('\n')}`);
console.log(`${texts.size} license texts`);
