// eu-relay: Node front door (decoy site + WS proxy) supervising sing-box.
// Secrets (UUID, WSPATH) come from environment variables set on the stack.
const { spawn, execFileSync } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const http = require('http');
const https = require('https');
const net = require('net');
const path = require('path');

const VERSION = '1.14.6';
const TARBALL = 'sing-box-' + VERSION + '-linux-amd64.tar.gz';
const DL_URL = 'https://github.com/SagerNet/sing-box/releases/download/v' + VERSION + '/' + TARBALL;
const SHA256 = '273e16c1c7881bee94d71e2e38f5bbb5e14971995fd8dd4e145394bf6d23311b';
const BIN = path.join(__dirname, 'sing-box');
const PORT = parseInt(process.env.PORT || '80', 10);
const BACKEND = PORT + 1;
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
  if (hash !== SHA256) throw new Error('sha256 mismatch');
  execFileSync('tar', ['xzf', tmp, '-C', __dirname]);
  fs.renameSync(path.join(__dirname, 'sing-box-' + VERSION + '-linux-amd64', 'sing-box'), BIN);
  fs.chmodSync(BIN, 0o755);
  fs.unlinkSync(tmp);
}

let child = null;
function startBackend() {
  const cfg = { log: { level: 'warn' },
    inbounds: [{ type: 'vless', tag: 'vless-in', listen: '127.0.0.1', listen_port: BACKEND,
      users: [{ uuid: UUID }], transport: { type: 'ws', path: WSPATH } }],
    outbounds: [{ type: 'direct', tag: 'direct' }] };
  fs.writeFileSync(path.join(__dirname, 'config.json'), JSON.stringify(cfg, null, 2));
  child = spawn(BIN, ['run', '-c', path.join(__dirname, 'config.json')], { stdio: 'inherit' });
  child.on('exit', (code) => { console.log('sing-box exited', code); setTimeout(startBackend, 2000); });
}
process.on('SIGTERM', () => { if (child) child.kill('SIGTERM'); process.exit(0); });
process.on('SIGINT', () => { if (child) child.kill('SIGINT'); process.exit(0); });

const DECOY = '<!DOCTYPE html><html><head><title>Express</title></head><body><p>Hello from Express!</p></body></html>';
const server = http.createServer((req, res) => {
  if (req.url === WSPATH) {
    const preq = http.request({ host: '127.0.0.1', port: BACKEND, path: req.url, method: req.method, headers: req.headers }, (pres) => {
      res.writeHead(pres.statusCode, pres.headers); pres.pipe(res);
    });
    preq.on('error', () => { res.writeHead(502, { 'Content-Type': 'text/plain' }); res.end('Bad Gateway'); });
    req.pipe(preq);
  } else {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'X-Powered-By': 'Express' });
    res.end(DECOY);
  }
});
server.on('upgrade', (req, socket, head) => {
  if (req.url !== WSPATH) { socket.destroy(); return; }
  const backend = net.connect(BACKEND, '127.0.0.1', () => {
    let raw = req.method + ' ' + req.url + ' HTTP/' + req.httpVersion + '\r\n';
    for (let i = 0; i < req.rawHeaders.length; i += 2) raw += req.rawHeaders[i] + ': ' + req.rawHeaders[i + 1] + '\r\n';
    raw += '\r\n';
    backend.write(raw);
    if (head && head.length) backend.write(head);
    backend.pipe(socket); socket.pipe(backend);
  });
  backend.on('error', () => socket.destroy());
  socket.on('error', () => backend.destroy());
});
server.listen(PORT, () => console.log('eu-relay front door on ' + PORT));

(async () => {
  if (!UUID) { console.error('UUID env missing'); process.exit(1); }
  await ensureBinary();
  startBackend();
})().catch((e) => { console.error(e); process.exit(1); });
