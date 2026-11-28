// diagnostic build 2: supervisor with telemetry, no secrets printed
const { spawn, execFileSync } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const http = require('http');
const https = require('https');
const path = require('path');

const VERSION = '1.14.6';
const TARBALL = 'sing-box-' + VERSION + '-linux-amd64.tar.gz';
const DL_URL = 'https://github.com/SagerNet/sing-box/releases/download/v' + VERSION + '/' + TARBALL;
const SHA256 = '273e16c1c7881bee94d71e2e38f5bbb5e14971995fd8dd4e145394bf6d23311b';
const BIN = path.join(__dirname, 'sing-box');
const PORT = parseInt(process.env.PORT || '80', 10);
const TESTPORT = PORT + 1;
const UUID = process.env.UUID || '';
const WSPATH = process.env.WSPATH || '/ws';
const state = { download: 'pending', config: 'pending', spawn: 'pending', selftest: 'pending' };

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
  if (fs.existsSync(BIN)) { state.download = 'cached'; return; }
  const tmp = path.join(__dirname, TARBALL);
  await download(DL_URL, tmp);
  const hash = crypto.createHash('sha256').update(fs.readFileSync(tmp)).digest('hex');
  if (hash !== SHA256) throw new Error('sha256 mismatch');
  execFileSync('tar', ['xzf', tmp, '-C', __dirname]);
  fs.renameSync(path.join(__dirname, 'sing-box-' + VERSION + '-linux-amd64', 'sing-box'), BIN);
  fs.chmodSync(BIN, 0o755);
  fs.unlinkSync(tmp);
  state.download = 'ok';
}

function selftest() {
  return new Promise((resolve) => {
    const req = http.request({ host: '127.0.0.1', port: TESTPORT, path: WSPATH,
      headers: { Connection: 'Upgrade', Upgrade: 'websocket',
        'Sec-WebSocket-Key': 'dGhlIHNhbXBsZSBub25jZQ==', 'Sec-WebSocket-Version': '13' } });
    req.on('upgrade', (res, socket) => { socket.destroy(); resolve('101-upgrade'); });
    req.on('response', (res) => resolve('http-' + res.statusCode));
    req.on('error', (e) => resolve('error-' + e.code));
    req.setTimeout(4000, () => { req.destroy(); resolve('timeout'); });
    req.end();
  });
}

(async () => {
  try { await ensureBinary(); } catch (e) { state.download = 'fail: ' + e.message; }
  if (state.download === 'ok' || state.download === 'cached') {
    const cfg = { log: { level: 'warn' },
      inbounds: [{ type: 'vless', tag: 'vless-in', listen: '127.0.0.1', listen_port: TESTPORT,
        users: [{ uuid: UUID }], transport: { type: 'ws', path: WSPATH } }],
      outbounds: [{ type: 'direct', tag: 'direct' }] };
    fs.writeFileSync(path.join(__dirname, 'config.json'), JSON.stringify(cfg, null, 2));
    state.config = 'written';
    const child = spawn(BIN, ['run', '-c', path.join(__dirname, 'config.json')], { stdio: 'pipe' });
    let err = '';
    child.stderr.on('data', (d) => { err += d.toString().slice(0, 200); });
    child.on('exit', (code) => { state.spawn = 'exited-' + code + ' ' + err.trim().slice(0, 120); });
    state.spawn = 'started';
    await new Promise((r) => setTimeout(r, 2500));
    state.selftest = await selftest();
  }
})().catch((e) => { state.download = 'fatal: ' + e.message; });

http.createServer((req, res) => {
  const lines = ['eu-relay-diag2',
    'REQ_URL=' + req.url,
    'REQ_UPGRADE=' + (req.headers.upgrade || '(none)'),
    'REQ_CONNECTION=' + (req.headers.connection || '(none)'),
    'REQ_WS_KEY=' + (req.headers['sec-websocket-key'] ? 'present' : '(none)'),
    'PORT_ENV=' + (process.env.PORT || '(unset)'),
    'UUID_SET=' + (UUID ? 'yes' : 'no'),
    'WSPATH_SET=' + (process.env.WSPATH ? 'yes' : 'no'),
    'DOWNLOAD=' + state.download,
    'CONFIG=' + state.config,
    'SPAWN=' + state.spawn,
    'SELFTEST_LOCAL_WS=' + state.selftest,
    'FILES=' + fs.readdirSync(__dirname).join(',')];
  res.writeHead(200, { 'Content-Type': 'text/plain' });
  res.end(lines.join('\n') + '\n');
}).listen(PORT, () => console.log('diag2 on ' + PORT));
