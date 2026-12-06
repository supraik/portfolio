// Minimal static server for e2e tests of the prerendered site (dist/client).
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';

const root = join(process.cwd(), 'dist', 'client');
const port = Number(process.env.PORT ?? 4321);
const types = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.pdf': 'application/pdf', '.xml': 'application/xml', '.txt': 'text/plain', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json' };

async function resolve(p) {
  const file = normalize(join(root, decodeURIComponent(p)));
  if (!file.startsWith(root)) return null;
  for (const c of [file, join(file, 'index.html'), `${file}.html`]) {
    try { if ((await stat(c)).isFile()) return c; } catch {}
  }
  return null;
}

createServer(async (req, res) => {
  const { pathname } = new URL(req.url, 'http://x');
  const file = await resolve(pathname);
  if (!file) {
    res.writeHead(404, { 'content-type': types['.html'] });
    return res.end(await readFile(join(root, '404.html')).catch(() => 'not found'));
  }
  res.writeHead(200, { 'content-type': types[extname(file)] ?? 'application/octet-stream' });
  res.end(await readFile(file));
}).listen(port, () => console.log(`static server on http://localhost:${port}`));
