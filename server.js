'use strict';
// Lokal webbserver. Lyssnar BARA på din egen dator (127.0.0.1) och kräver särskild header,
// så att andra webbplatser du besöker inte kan skicka order via appen.
const http = require('http');
const fs = require('fs');
const path = require('path');
const { exec } = require('child_process');
const { handlers } = require('./lib/api');

const PORT = Number(process.env.PORT) || 3210;
const WEB = path.join(__dirname, 'renderer');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8' };
const okHosts = new Set([`localhost:${PORT}`, `127.0.0.1:${PORT}`]);

function send(res, code, body, type = 'application/json; charset=utf-8') {
  res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  res.end(body);
}

const server = http.createServer(async (req, res) => {
  if (!okHosts.has(req.headers.host)) return send(res, 403, '{"ok":false,"error":"Fel värdnamn"}');
  const url = new URL(req.url, `http://${req.headers.host}`);

  if (url.pathname.startsWith('/api/')) {
    const name = decodeURIComponent(url.pathname.slice(5));
    const origin = req.headers.origin;
    if (req.method !== 'POST' || req.headers['x-handelsbord'] !== '1' || (origin && !okHosts.has(origin.replace(/^https?:\/\//, '')))) {
      return send(res, 403, '{"ok":false,"error":"Förbjudet"}');
    }
    if (!Object.prototype.hasOwnProperty.call(handlers, name)) return send(res, 404, '{"ok":false,"error":"Okänt anrop"}');
    let raw = '';
    for await (const chunk of req) { raw += chunk; if (raw.length > 1e6) return send(res, 413, '{"ok":false,"error":"För stort"}'); }
    let arg = null; try { arg = raw ? JSON.parse(raw) : null; } catch { return send(res, 400, '{"ok":false,"error":"Ogiltig JSON"}'); }
    try {
      const data = await handlers[name](arg);
      send(res, 200, JSON.stringify({ ok: true, data }));
      if (data && data.restart) setTimeout(() => process.exit(42), 500); // start.bat startar om servern
    } catch (e) { send(res, 200, JSON.stringify({ ok: false, error: e.message })); }
    return;
  }

  if (req.method !== 'GET') return send(res, 405, 'Metoden tillåts inte', 'text/plain');
  const rel = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
  const file = path.normalize(path.join(WEB, rel));
  if (!file.startsWith(WEB + path.sep) || !TYPES[path.extname(file)]) return send(res, 404, 'Hittades inte', 'text/plain');
  fs.readFile(file, (err, buf) => err ? send(res, 404, 'Hittades inte', 'text/plain') : send(res, 200, buf, TYPES[path.extname(file)]));
});

server.listen(PORT, '127.0.0.1', () => {
  const addr = `http://localhost:${PORT}`;
  console.log(`Handelsbord körs på ${addr}  (stäng det här fönstret för att avsluta)`);
  if (!process.env.NO_OPEN) {
    const cmd = process.platform === 'win32' ? `start "" "${addr}"` : process.platform === 'darwin' ? `open "${addr}"` : `xdg-open "${addr}"`;
    exec(cmd, () => {});
  }
});
server.on('error', e => { console.error(e.code === 'EADDRINUSE' ? `Port ${PORT} används redan. Är Handelsbord redan igång?` : e.message); process.exit(1); });
