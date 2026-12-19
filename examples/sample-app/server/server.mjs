import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const web = join(dirname(fileURLToPath(import.meta.url)), '..', 'web');
export const meals = [
  { id: 1, date: '2026-12-14', name: 'Yulaf', kcal: 350 },
  { id: 2, date: '2026-12-15', name: 'Tavuk salata', kcal: 520 },
];

export function handle(req) {
  if (req.method === 'GET' && req.url === '/api/meals') return { status: 200, body: { items: meals } };
  return { status: 404, body: { error: 'not_found' } };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  createServer((req, res) => {
    if (req.url.startsWith('/api/')) {
      const r = handle(req);
      res.writeHead(r.status, { 'content-type': 'application/json' });
      return res.end(JSON.stringify(r.body));
    }
    const file = req.url === '/' ? 'index.html' : req.url.slice(1);
    try { res.end(readFileSync(join(web, file))); } catch { res.writeHead(404); res.end(); }
  }).listen(3000, () => console.log('http://localhost:3000'));
}
