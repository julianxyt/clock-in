// Serves the app on this computer for trying it out. Phones get it from the web address instead.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname } from 'node:path';
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const port = Number(process.env.PORT ?? 8795);
createServer(async (req, res) => {
  const path = new URL(req.url, 'http://localhost').pathname, name = path === '/' ? 'index.html' : path.slice(1);
  try {
    if (!/^[\w-]+\.\w+$/.test(name)) throw new Error('not a file');
    const body = await readFile(new URL(`public/${name}`, import.meta.url));
    res.writeHead(200, { 'Content-Type': TYPES[extname(name)] ?? 'application/octet-stream', 'Cache-Control': 'no-cache' }).end(body);
  } catch { res.writeHead(404).end('Not found'); }
}).listen(port, '127.0.0.1', () => console.log(`Clock app running at http://localhost:${port}`));
