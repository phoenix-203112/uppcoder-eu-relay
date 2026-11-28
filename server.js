// eu-relay supervisor: runs sing-box (VLESS over WebSocket) as a child.
// Secrets (UUID, WSPATH) come from environment variables set on the stack.
const { spawn, execFileSync } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const https = require('https');
const path = require('path');

const VERSION = '1.14.6';
const TARBALL = 'sing-box-' + VERSION + '-linux-amd64.tar.gz';
const DL_URL = 'https://github.com/SagerNet/sing-box/releases/download/v' + VERSION + '/' + TARBALL;
const SHA256 = '273e16c1c7881bee94d71e2e38f5bbb5e14971995fd8dd4e145394bf6d23311b';
const BIN = path.join(__dirname, 'sing-box');
const PORT = parseInt(process.env.PORT || '80', 10);
const UUID = process.env.UUID || '';
const WSPATH = process.env.WSPATH || '/ws';

function download(url, dest) {
  return new Promise((resolve, reject) => {
    const go = (u) => https.get(u, { headers: { 'User-Agent': 'eu-relay-boot' } }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) return go(res.headers.location);
      if (res.statusCode !== 200) return reject(new Error('HTTP ' + res.statusCode));
      const f = fs.createWriteStream(dest);
      res.pipe(f); f.on('finish', () => f.close(resolve));
    }).on('error', reject);
    go(url);
  });
}

async function ensureBinary() {
  if (fs.existsSync(BIN)) return;
  const tmp = path.join(__dirname, TARBALL);
  await download(DL_URL, tmp);
  const hash = crypto.createHash('sha256').update(fs.readFileSync(tmp)).digest('hex');
  if (hash !== SHA256) throw new Error('sha256 mismatch: ' + hash);
  execFileSync('tar', ['xzf', tmp, '-C', __dirname]);
  fs.renameSync(path.join(__dirname, 'sing-box-' + VERSION + '-linux-amd64', 'sing-box'), BIN);
  fs.chmodSync(BIN, 0o755);
  fs.unlinkSync(tmp);
}

function writeConfig() {
  const cfg = {
    log: { level: 'warn' },
    inbounds: [{ type: 'vless', tag: 'vless-in', listen: '::', listen_port: PORT,
      users: [{ uuid: UUID }], transport: { type: 'ws', path: WSPATH } }],
    outbounds: [{ type: 'direct', tag: 'direct' }]
  };
  fs.writeFileSync(path.join(__dirname, 'config.json'), JSON.stringify(cfg, null, 2));
}

let child = null;
function start() {
  writeConfig();
  child = spawn(BIN, ['run', '-c', path.join(__dirname, 'config.json')], { stdio: 'inherit' });
  child.on('exit', (code) => { console.log('sing-box exited', code); setTimeout(start, 2000); });
}
process.on('SIGTERM', () => { if (child) child.kill('SIGTERM'); process.exit(0); });
process.on('SIGINT', () => { if (child) child.kill('SIGINT'); process.exit(0); });

(async () => {
  if (!UUID) { console.error('UUID env missing'); process.exit(1); }
  await ensureBinary();
  console.log('eu-relay: sing-box up on port ' + PORT + ' path ' + WSPATH);
  start();
})().catch((e) => { console.error(e); process.exit(1); });
