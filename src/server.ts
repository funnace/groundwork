import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { config } from './config.ts';
import { loadBusinesses } from './data.ts';
import { search, type Mode } from './retrieve.ts';
import { generateAd } from './generate.ts';

const ROOT = new URL('..', import.meta.url).pathname;
const TYPES: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml' };

const json = (res: ServerResponse, status: number, body: unknown) => {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(body));
};

async function body(req: IncomingMessage): Promise<any> {
  let s = '';
  for await (const c of req) { s += c; if (s.length > 1e5) throw new Error('body too large'); }
  return s ? JSON.parse(s) : {};
}

async function serveFile(res: ServerResponse, dir: string, rel: string) {
  const path = normalize(join(ROOT, dir, rel));
  if (!path.startsWith(join(ROOT, dir))) return json(res, 403, { error: 'forbidden' });
  try {
    const buf = await readFile(path);
    res.writeHead(200, { 'Content-Type': TYPES[extname(path)] ?? 'application/octet-stream' });
    res.end(buf);
  } catch { json(res, 404, { error: 'not found' }); }
}

createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', 'http://x');
  try {
    if (req.method === 'GET' && url.pathname === '/api/businesses') {
      return json(res, 200, {
        provider: config.llmProvider,
        images: Boolean(config.openrouterKey),
        businesses: loadBusinesses().map(({ id, name, trade, city, brand, services, reviews }) => ({ id, name, trade, city, brand, services, reviewCount: reviews.length })),
      });
    }
    if (req.method === 'POST' && url.pathname === '/api/search') {
      const b = await body(req);
      return json(res, 200, { hits: await search({ businessId: b.businessId, query: String(b.query ?? ''), mode: (b.mode as Mode) ?? 'hybrid', k: 8 }) });
    }
    if (req.method === 'POST' && url.pathname === '/api/generate') {
      const b = await body(req);
      return json(res, 200, await generateAd({ businessId: b.businessId, serviceId: b.serviceId, angle: String(b.angle ?? '').slice(0, 120), platform: b.platform, withImage: b.withImage !== false }));
    }
    if (req.method === 'GET' && url.pathname.startsWith('/out/')) return serveFile(res, 'out', url.pathname.slice(5));
    if (req.method === 'GET') return serveFile(res, 'public', url.pathname === '/' ? 'index.html' : url.pathname.slice(1));
    json(res, 405, { error: 'method not allowed' });
  } catch (e) {
    console.error(e);
    json(res, 500, { error: (e as Error).message });
  }
}).listen(config.port, () => console.log(`groundwork on http://localhost:${config.port} (text: ${config.llmProvider}, images: ${config.openrouterKey ? 'on' : 'off'})`));
