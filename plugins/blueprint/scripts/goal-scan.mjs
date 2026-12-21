#!/usr/bin/env node
// Zero-token inventory for Blueprint Goals. Reads only the given files; never writes or uses the network.
import { readFileSync } from 'node:fs';
import { basename, extname, join } from 'node:path';
import { isMain } from './lib/state.mjs';

const supported = new Set(['.js', '.jsx', '.ts', '.tsx', '.mjs', '.cjs']);
const LIMIT = 80;
const q = '["\'`]';
const path = '(\\/[^"\'`\\s]*)';
const routePatterns = [new RegExp(`<Route\\b[^>]*\\bpath=${q}${path}${q}`, 'g'), new RegExp(`\\bpath:\\s*${q}${path}${q}`, 'g')];
const relativeRoutes = [/<Route\b[^>]*\bpath=["'](?!\/)[^"']+["']/g, /\bpath:\s*["'](?!\/)[^"']+["']/g];
const linkPatterns = [
  new RegExp(`\\b(?:to|href)=\\{?\\s*${q}${path}${q}`, 'g'),
  new RegExp(`\\b(?:navigate|router\\.(?:push|replace))\\(\\s*${q}${path}${q}`, 'g'),
  new RegExp(`\\blocation\\.href\\s*=\\s*${q}${path}${q}`, 'g'),
];
const emptyHandlers = [
  /\bon[A-Z]\w*=\{\s*\(\)\s*=>\s*\{\s*\}\s*\}/g,
  /addEventListener\(\s*['"]\w+['"]\s*,\s*\(\)\s*=>\s*\{\s*\}\s*\)/g,
];
const clientCalls = [
  // The options may span lines: look a few lines ahead, up to the next fetch. Options without a readable method match any.
  { re: new RegExp(`\\bfetch\\(\\s*${q}${path}${q}([^\\n]*)`, 'g'), method: (m, line, after) => {
    const rest = [m[2], ...after].join('\n').split(/\bfetch\(/)[0];
    return rest.match(/method:\s*['"](\w+)['"]/)?.[1] ?? (/^\s*,/.test(m[2]) ? 'ANY' : 'GET');
  } },
  { re: new RegExp(`\\baxios\\.(get|post|put|patch|delete)\\(\\s*${q}${path}${q}`, 'g'), method: m => m[1], at: 2 },
];
const serverRoutes = [
  { re: new RegExp(`\\b(?:app|router)\\.(get|post|put|patch|delete)\\(\\s*${q}${path}${q}`, 'g'), method: m => m[1], at: 2 },
  { re: new RegExp(`\\breq\\.url\\s*===\\s*${q}${path}${q}`, 'g'), method: (m, line) => line.match(/req\.method\s*===\s*['"](\w+)['"]/)?.[1] ?? 'ANY' },
];

// Query, hash and template expressions are not part of a route.
const clean = value => value.replace(/\$\{[^}]*\}/g, ':param').replace(/[?#].*$/, '') || '/';
const segments = value => clean(value).split('/').filter(Boolean);
const dynamic = s => s.startsWith(':') || /^\[.+\]$/.test(s);
const catchAll = s => s === '*' || /^\[\[?\.\.\./.test(s);

export function samePath(a, b) {
  const [x, y] = [segments(a), segments(b)];
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    if (catchAll(x[i] ?? '') || catchAll(y[i] ?? '')) return true;
    if (x[i] === undefined || y[i] === undefined) return false;
    if (x[i] !== y[i] && !dynamic(x[i]) && !dynamic(y[i])) return false;
  }
  return true;
}

const endpointKey = (method, value) => `${method.toUpperCase()} /${segments(value).map(s => (dynamic(s) ? ':' + s.replace(/^:|^\[+\.*|\]+$/g, '') : s)).join('/')}`;
const sameEndpoint = (a, b) => (a.method === 'ANY' || b.method === 'ANY' || a.method === b.method) && samePath(a.path, b.path);

// File-based routers: the last app/ or pages/ folder holds the routes.
function fileRoute(file) {
  const parts = file.split('/');
  const name = basename(file).replace(/\.[^.]+$/, '');
  const at = Math.max(parts.lastIndexOf('app'), parts.lastIndexOf('pages'));
  if (at < 0 || at === parts.length - 1) return null;
  const inside = parts.slice(at + 1, -1).filter(p => !/^\(.*\)$|^@/.test(p));
  if (parts[at] === 'app') return name === 'page' ? '/' + inside.join('/') : null;
  if (name.startsWith('_') || inside[0] === 'api') return null;
  return '/' + [...inside, ...(name === 'index' ? [] : [name])].join('/');
}

function matches(text, patterns, each) {
  const all = text.split('\n');
  all.forEach((source, i) => {
    for (const pattern of patterns) {
      const re = pattern.re ?? pattern;
      for (const m of source.matchAll(re)) each(m, i + 1, source, pattern, all.slice(i + 1, i + 4));
    }
  });
}

function read(root, file, result) {
  if (!supported.has(extname(file).toLowerCase())) {
    result.skipped.push(file);
    return null;
  }
  try { return readFileSync(join(root, file), 'utf8'); } catch {
    result.skipped.push(file);
    result.notes.push(`okunamadı: ${file}`);
    return null;
  }
}

export function scanProject(root, files, { server = [] } = {}) {
  const result = { items: [], skipped: [], notes: [] };
  const add = (kind, file, line, value) => result.items.push({ kind, file, line, value });
  const links = [];
  let relative = false;
  const calls = [];
  for (const file of files) {
    const text = read(root, file, result);
    if (text === null) continue;
    const fromFile = fileRoute(file);
    if (fromFile) add('route', file, 1, fromFile);
    matches(text, routePatterns, (m, line) => add('route', file, line, m[1]));
    matches(text, relativeRoutes, () => { relative = true; });
    matches(text, linkPatterns, (m, line) => { if (!m[1].startsWith('/api')) links.push({ file, line, value: clean(m[1]) }); });
    matches(text, emptyHandlers, (m, line) => add('boş-işleyici', file, line, m[0]));
    matches(text, [/\b(TODO|FIXME)\b/g], (m, line) => add('todo', file, line, m[1]));
    matches(text, clientCalls, (m, line, source, p, after) => calls.push({ file, line, method: p.method(m, source, after).toUpperCase(), path: m[p.at ?? 1] }));
  }
  const routes = result.items.filter(i => i.kind === 'route').map(i => i.value);
  if (!routes.length) result.notes.push('route bulunamadı, kırık link kontrolü atlandı');
  // Nested relative paths are not resolved; skip rather than report false broken links.
  else if (relative) result.notes.push('göreli route bulundu, kırık link kontrolü atlandı');
  else for (const l of links) if (!routes.some(r => samePath(r, l.value))) add('kırık-link', l.file, l.line, l.value);

  if (!server.length) result.notes.push('arka yüz verilmedi, uç eşleme atlandı');
  else {
    const ends = [];
    for (const file of server) {
      const text = read(root, file, result);
      if (text === null) continue;
      // The bare root serves the page, never an endpoint.
      matches(text, serverRoutes, (m, line, source, p) => segments(m[p.at ?? 1]).length && ends.push({ file, line, method: p.method(m, source).toUpperCase(), path: m[p.at ?? 1] }));
    }
    if (!ends.length) result.notes.push('arka yüz uçları bulunamadı, uç eşleme atlandı');
    else {
      for (const c of calls) if (!ends.some(e => sameEndpoint(c, e))) add('eksik-uç', c.file, c.line, endpointKey(c.method, c.path));
      for (const e of ends) if (!calls.some(c => sameEndpoint(c, e))) add('kullanılmayan-uç', e.file, e.line, endpointKey(e.method, e.path));
    }
  }
  return result;
}

const usage = 'Usage: goal-scan.mjs --root <dir> [--server <file>]... <file>...';

export function main(args) {
  const files = [];
  const server = [];
  let root = '.';
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--root' || args[i] === '--server') {
      if (!args[i + 1]) throw new Error(usage);
      if (args[i] === '--root') root = args[++i];
      else server.push(args[++i]);
    } else files.push(args[i]);
  }
  if (!files.length) throw new Error(usage);
  const { items, skipped, notes } = scanProject(root, files, { server });
  const lines = items.slice(0, LIMIT).map(i => `${i.kind} · ${i.file}:${i.line} · ${i.value}`);
  if (items.length > LIMIT) lines.push(`+${items.length - LIMIT} daha`);
  lines.push(...skipped.map(file => `atlandı: ${file}`), ...notes);
  return lines.join('\n');
}

if (isMain(import.meta.url)) {
  try {
    process.stdout.write(main(process.argv.slice(2)) + '\n');
  } catch (error) {
    process.stderr.write(error.message + '\n');
    process.exit(1);
  }
}
