// diagnostic build: report runtime facts, no secrets printed
const http = require('http');
const fs = require('fs');
const ports = [parseInt(process.env.PORT || '80', 10), 80, 3000, 8080, 8000];
const info = () => [
  'eu-relay-diag',
  'PORT_ENV=' + (process.env.PORT || '(unset)'),
  'UUID_SET=' + (process.env.UUID ? 'yes' : 'no'),
  'WSPATH_SET=' + (process.env.WSPATH ? 'yes' : 'no'),
  'WSPATH_LEN=' + (process.env.WSPATH ? process.env.WSPATH.length : 0),
  'CWD=' + process.cwd(),
  'FILES=' + fs.readdirSync(process.cwd()).join(','),
  'NODE=' + process.version
].join('\n');
const seen = new Set();
for (const p of ports) {
  if (seen.has(p)) continue; seen.add(p);
  try {
    const s = http.createServer((req, res) => { res.writeHead(200, {'Content-Type':'text/plain'}); res.end(info() + '\nLISTENING_ON=' + p + '\n'); });
    s.on('error', (e) => console.log('port ' + p + ' failed: ' + e.code));
    s.listen(p, () => console.log('diag listening on ' + p));
  } catch (e) { console.log('port ' + p + ' throw ' + e.message); }
}
