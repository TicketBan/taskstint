// A private discovery network on this computer; runs in Electron's Node.
require('hyperdht/testnet')(3).then((t) => console.log('BOOT ' + t.bootstrap.map((b) => `127.0.0.1:${b.port}`).join()));
process.stdin.resume();
process.stdin.on('end', () => process.exit());
