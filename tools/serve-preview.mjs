/* serve-preview.mjs — tiny static server for tests/lake-preview.html.
 * No child processes (vite/esbuild spawns are denied in the sandbox).
 * Mounts: '/' -> project root; '/tests/textures/' -> public/textures so the
 * page's relative './textures/ice/...' URLs resolve (lake-preview.html lives
 * under /tests/). Use: node tools/serve-preview.mjs  (127.0.0.1:5199) */
import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';

const ROOT = path.resolve('.');
const PUB = path.join(ROOT, 'public');
const TYPES = {
  '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.css': 'text/css',
  '.json': 'application/json', '.webp': 'image/webp',
};

http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://preview');
  const p = decodeURIComponent(u.pathname);
  let file;
  if (p.startsWith('/tests/textures/')) {
    file = path.join(PUB, 'textures', p.slice('/tests/textures/'.length));
  } else {
    file = path.join(ROOT, p);
  }
  if (!file.startsWith(ROOT + path.sep) && !file.startsWith(PUB + path.sep) && file !== path.join(ROOT, 'index.html')) {
    res.writeHead(403); res.end('forbidden'); return;
  }
  try {
    const data = await fs.readFile(file);
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
    res.end(data);
  } catch {
    res.writeHead(404); res.end('not found');
  }
}).listen(5199, '127.0.0.1', () => console.log('preview server on http://127.0.0.1:5199'));