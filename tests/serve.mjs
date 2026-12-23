/* Zero-dependency static file server for headless verification.
 * Serves the project root (so ES-module sources + node_modules/three resolve
 * directly in the browser, no bundler needed), with a fallback into public/
 * so asset URLs like /textures/... work exactly as they do under vite dev
 * (which maps public/ to the root).
 * Usage: node tests/serve.mjs [port]   (default 8123) */
import * as http from 'node:http';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pub = path.join(root, 'public');
const port = parseInt(process.argv[2] || '8123', 10);

const MIME = {
  '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript',
  '.css': 'text/css', '.json': 'application/json', '.png': 'image/png',
  '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.ico': 'image/x-icon',
  '.woff': 'font/woff', '.woff2': 'font/woff2', '.map': 'application/json',
};

/* exact-prefix guard — startsWith(base) alone lets a sibling dir whose name
 * starts with base (…/sleigh-run-secret) through (AUDIT FIX 2026-12-20, N18) */
function safeChild(base, p) {
  const file = path.normalize(path.join(base, p));
  return (file !== base && !file.startsWith(base + path.sep)) ? null : file;
}

function send(res, file, buf) {
  res.writeHead(200, { 'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-store' });
  res.end(buf);
}

http.createServer((req, res) => {
  let p = decodeURIComponent((req.url || '/').split('?')[0]);
  if (p === '/') p = '/index.html';
  const file = safeChild(root, p);
  if (!file) { res.writeHead(403); res.end('forbidden'); return; }
  fs.readFile(file, (err, buf) => {
    if (!err) { send(res, file, buf); return; }
    /* public/ fallback: asset URLs (./textures/...) resolve exactly as under
     * vite dev, where public/ is mounted at the root */
    const alt = safeChild(pub, p);
    if (!alt || alt === file) { res.writeHead(404); res.end('not found'); return; }
    fs.readFile(alt, (err2, buf2) => {
      if (err2) { res.writeHead(404); res.end('not found'); return; }
      send(res, alt, buf2);
    });
  });
}).listen(port, '127.0.0.1', () => console.log('serving ' + root + ' at http://localhost:' + port));