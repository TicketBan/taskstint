// Draws src/icon.png and src/icon.ico from src/logo.svg: npx electron installer/icon.js
// Small sizes are drawn separately on the pixel grid and without clock hands, which would blur.
const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const src = path.join(__dirname, '..', 'src');
const master = fs.readFileSync(path.join(src, 'logo.svg'), 'utf8');
// grid: size, bar [x, y, width, height], dot [x, y, diameter], stem [x, y, width, height]
const small = (n, [bx, by, bw, bh], [dx, dy, d], [sx, sy, sw, sh], r) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n} ${n}">${master.match(/<defs>.*<\/defs>/)[0]}<rect width="${n}" height="${n}" rx="${n * 0.22}" fill="url(#g)"/><rect x="${bx}" y="${by}" width="${bw}" height="${bh}" rx="${r}" fill="#fff"/><circle cx="${dx + d / 2}" cy="${dy + d / 2}" r="${d / 2}" fill="#3ddc97"/><rect x="${sx}" y="${sy}" width="${sw}" height="${sh}" rx="${r}" fill="#fff"/></svg>`;
const g16 = small(16, [2, 3, 7, 4], [10, 3, 4], [6, 8, 4, 6], 1);
const g20 = small(20, [3, 4, 9, 4], [13, 4, 4], [8, 9, 4, 7], 1);
const g24 = small(24, [3, 4, 11, 6], [15, 4, 6], [9, 11, 6, 9], 1.75);
const SIZES = [[16, g16], [20, g20], [24, g24], [32, g16], [40, g20], [48, master], [64, master], [128, master], [256, master]];

function bmp(n, rgba) { // 32-bit BMP with a mask: older Windows dialogs understand it too
  const mask = Math.ceil(n / 32) * 4, b = Buffer.alloc(40 + n * n * 4 + mask * n);
  b.writeUInt32LE(40, 0); b.writeInt32LE(n, 4); b.writeInt32LE(n * 2, 8); b.writeUInt16LE(1, 12); b.writeUInt16LE(32, 14); b.writeUInt32LE(n * n * 4, 20);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const s = (y * n + x) * 4, d = 40 + ((n - 1 - y) * n + x) * 4;
    b[d] = rgba[s + 2]; b[d + 1] = rgba[s + 1]; b[d + 2] = rgba[s]; b[d + 3] = rgba[s + 3];
  }
  return b;
}
app.disableHardwareAcceleration();
app.whenReady().then(async () => {
  const w = new BrowserWindow({ show: false });
  await w.loadURL('data:text/html,<p>');
  const draw = (svg, n) => w.webContents.executeJavaScript(`new Promise((ok, no) => { const i = new Image(); i.onerror = no; i.onload = () => { const c = document.createElement('canvas'); c.width = c.height = ${n}; const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(i, 0, 0, ${n}, ${n}); ok({ png: c.toDataURL('image/png').split(',')[1], px: [...g.getImageData(0, 0, ${n}, ${n}).data] }); }; i.src = 'data:image/svg+xml;base64,${Buffer.from(svg.replace('<svg ', `<svg width="${n}" height="${n}" `)).toString('base64')}'; })`);
  const items = [];
  for (const [n, svg] of SIZES) {
    const r = await draw(svg, n);
    items.push([n, n > 64 ? Buffer.from(r.png, 'base64') : bmp(n, r.px)]);
    if (n === 256) fs.writeFileSync(path.join(src, 'icon.png'), Buffer.from(r.png, 'base64'));
  }
  const head = Buffer.alloc(6 + 16 * items.length);
  head.writeUInt16LE(1, 2); head.writeUInt16LE(items.length, 4);
  let at = head.length;
  items.forEach(([n, b], i) => {
    const o = 6 + 16 * i;
    head[o] = head[o + 1] = n % 256; head.writeUInt16LE(1, o + 4); head.writeUInt16LE(32, o + 6); head.writeUInt32LE(b.length, o + 8); head.writeUInt32LE(at, o + 12);
    at += b.length;
  });
  fs.writeFileSync(path.join(src, 'icon.ico'), Buffer.concat([head, ...items.map((x) => x[1])]));
  app.quit();
}).catch((e) => { console.error(e); app.exit(1); });
