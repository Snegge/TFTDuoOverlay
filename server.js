import http from 'node:http';
import { readFileSync, writeFileSync, mkdirSync, renameSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
import { Tracker } from './src/tracker.js';
import { TIERS, validateConfig } from './src/stats.js';

const root = path.dirname(fileURLToPath(import.meta.url));
const files = new Map([
  ['/', ['index.html', 'text/html']], ['/overlay', ['overlay.html', 'text/html']],
  ['/style.css', ['style.css', 'text/css']], ['/settings.js', ['settings.js', 'text/javascript']],
  ['/overlay.js', ['overlay.js', 'text/javascript']],
  ...TIERS.map(t => [`/ranks/${t.toLowerCase()}.png`, [`ranks/${t.toLowerCase()}.png`, 'image/png']]),
]);

export function createApp({ dataDir = path.join(root, '.data'), client } = {}) {
  mkdirSync(dataDir, { recursive: true });
  const configPath = path.join(dataDir, 'config.json');
  let config = null;
  try {
    const saved = JSON.parse(readFileSync(configPath, 'utf8'));
    config = { ...validateConfig(saved), startedAt: saved.startedAt };
    if (!Number.isFinite(config.startedAt)) throw new Error('Invalid session');
  } catch (error) {
    if (error.code !== 'ENOENT') throw new Error('Invalid local configuration. Please check .data/config.json.');
  }
  const tracker = new Tracker({ config, client, save(next) {
    writeFileSync(configPath + '.tmp', JSON.stringify(next, null, 2), { mode: 0o600 });
    renameSync(configPath + '.tmp', configPath);
  } });
  const server = http.createServer(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Content-Security-Policy', "default-src 'self'; img-src 'self'; style-src 'self'; script-src 'self'; connect-src 'self'; frame-src 'self'; frame-ancestors 'self'; base-uri 'none'; form-action 'self'");
    const json = (status, data) => { res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' }); res.end(JSON.stringify(data)); };
    const port = server.address().port;
    const allowedHosts = [`127.0.0.1:${port}`, `localhost:${port}`];
    if (!allowedHosts.includes(req.headers.host)) return json(403, { error: 'Only local access is allowed.' });
    if (req.headers.origin && req.headers.origin !== `http://${req.headers.host}`) return json(403, { error: 'Cross-origin requests are not allowed.' });
    const url = new URL(req.url, `http://${req.headers.host}`);
    if (req.method === 'GET') {
      if (url.pathname === '/api/config') return json(200, tracker.publicConfig());
      if (url.pathname === '/api/state') return json(200, tracker.snapshot());
      const file = files.get(url.pathname);
      if (!file) return json(404, { error: 'Not found.' });
      try {
        const content = readFileSync(path.join(root, 'public', file[0]));
        res.writeHead(200, { 'Content-Type': file[1] + (file[1].startsWith('text/') ? '; charset=utf-8' : '') });
        return res.end(content);
      } catch { return json(404, { error: 'File not found.' }); }
    }
    if (req.method !== 'POST') return json(405, { error: 'Method not allowed.' });
    if (req.headers['x-overlay-request'] !== '1' || req.headers['content-type']?.split(';')[0] !== 'application/json') return json(403, { error: 'Invalid local request.' });
    try {
      const chunks = [];
      let size = 0;
      for await (const chunk of req) {
        size += chunk.length;
        if (size > 8192) return json(413, { error: 'Request too large.' });
        chunks.push(chunk);
      }
      let input;
      try { input = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { return json(400, { error: 'Invalid JSON.' }); }
      if (url.pathname === '/api/config') tracker.configure(input);
      else if (url.pathname === '/api/display') tracker.updateDisplay(input);
      else if (url.pathname === '/api/session') tracker.startSession(input?.startedAt);
      else return json(404, { error: 'Not found.' });
      void tracker.refresh();
      return json(200, tracker.publicConfig());
    } catch (error) {
      // Filesystem errors can contain private paths. Only expose known validation messages.
      return json(error.code ? 500 : 400, { error: error.code ? 'Unable to save settings.' : error.message });
    }
  });
  const timer = setInterval(() => { void tracker.refresh(); }, 1000);
  timer.unref();
  server.on('close', () => clearInterval(timer));
  return { server, tracker };
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const port = Number(process.env.PORT ?? 3210);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('PORT must be between 1 and 65535.');
  const { server } = createApp();
  server.on('error', error => { console.error(error.code === 'EADDRINUSE' ? `Port ${port} is already in use.` : 'Unable to start the server.'); process.exitCode = 1; });
  server.listen(port, '127.0.0.1', () => console.log(`TFT Duo Overlay\nSettings: http://127.0.0.1:${port}\nOBS: http://127.0.0.1:${port}/overlay`));
}
