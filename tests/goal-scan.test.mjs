import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { scanProject } from '../plugins/blueprint/scripts/goal-scan.mjs';

const fx = fileURLToPath(new URL('./fixtures/goal-scan/', import.meta.url));
const sample = fileURLToPath(new URL('../examples/sample-app/', import.meta.url));
const script = fileURLToPath(new URL('../plugins/blueprint/scripts/goal-scan.mjs', import.meta.url));
const of = (items, kind) => items.filter(i => i.kind === kind);

test('routes from React Router and file-based apps are listed', () => {
  const { items } = scanProject(fx, ['src/routes.tsx', 'app/plans/page.tsx', 'app/plans/[id]/page.tsx']);
  assert.deepEqual(of(items, 'route').map(i => i.value).sort(), ['/', '/meals', '/meals/:id', '/plans', '/plans/[id]', '/settings']);
  assert.deepEqual(of(items, 'route').find(i => i.value === '/settings'), { kind: 'route', file: 'src/routes.tsx', line: 3, value: '/settings' });
});

test('links to undefined routes are reported, query and hash ignored', () => {
  const { items } = scanProject(fx, ['src/routes.tsx', 'src/Home.tsx']);
  assert.deepEqual(of(items, 'kırık-link').map(i => `${i.file}:${i.line}:${i.value}`), ['src/Home.tsx:7:/reset-password']);
});

test('dynamic segments match concrete links', () => {
  const { items } = scanProject(fx, ['src/routes.tsx', 'src/Detail.tsx']);
  assert.deepEqual(of(items, 'kırık-link'), []);
});

test('without any route the broken link check is skipped, not guessed', () => {
  const result = scanProject(fx, ['src/Home.tsx']);
  assert.deepEqual(of(result.items, 'kırık-link'), []);
  assert.ok(result.notes.includes('route bulunamadı, kırık link kontrolü atlandı'));
});

test('empty handlers and TODOs are reported with their lines', () => {
  const { items } = scanProject(fx, ['src/Home.tsx']);
  assert.deepEqual(of(items, 'boş-işleyici').map(i => i.line), [9]);
  assert.deepEqual(of(items, 'todo').map(i => [i.line, i.value]), [[3, 'TODO']]);
});

test('endpoint matching needs a server and reports both directions', () => {
  const noServer = scanProject(fx, ['src/api.ts']);
  assert.ok(noServer.notes.includes('arka yüz verilmedi, uç eşleme atlandı'));
  assert.deepEqual(of(noServer.items, 'eksik-uç'), []);
  const { items } = scanProject(fx, ['src/api.ts'], { server: ['server/app.mjs'] });
  assert.deepEqual(of(items, 'eksik-uç').map(i => `${i.file}:${i.line}:${i.value}`), ['src/api.ts:3:POST /api/meals']);
  assert.deepEqual(of(items, 'kullanılmayan-uç').map(i => `${i.file}:${i.line}:${i.value}`), ['server/app.mjs:5:DELETE /api/meals/:id']);
  const empty = scanProject(fx, ['src/api.ts'], { server: ['src/Home.tsx'] });
  assert.ok(empty.notes.includes('arka yüz uçları bulunamadı, uç eşleme atlandı'));
});

test('the sample app front end and server agree', () => {
  const { items } = scanProject(sample, ['web/app.js'], { server: ['server/server.mjs'] });
  assert.deepEqual(items.filter(i => i.kind.endsWith('-uç')), []);
});

test('unsupported files are skipped and the CLI caps output at 80 lines', () => {
  assert.deepEqual(scanProject(fx, ['src/Screen.swift', 'src/Home.tsx']).skipped, ['src/Screen.swift']);
  const dir = mkdtempSync(join(tmpdir(), 'goal-scan-'));
  writeFileSync(join(dir, 'Big.ts'), Array.from({ length: 90 }, () => '// TODO x').join('\n'));
  const run = (...args) => spawnSync(process.execPath, [script, ...args], { encoding: 'utf8' });
  const ok = run('--root', dir, 'Big.ts');
  assert.equal(ok.status, 0);
  const out = ok.stdout.trim().split('\n');
  assert.equal(out.filter(line => line.startsWith('todo · Big.ts:')).length, 80);
  assert.ok(out.includes('+10 daha'));
  assert.equal(run('--root', dir).status, 1);
});

test('a splat route matches every deeper link', () => {
  assert.deepEqual(of(scanProject(fx, ['src/splat.tsx']).items, 'kırık-link'), []);
});

test('relative child routes skip the broken link check instead of guessing', () => {
  const result = scanProject(fx, ['src/nested.tsx']);
  assert.deepEqual(of(result.items, 'kırık-link'), []);
  assert.ok(result.notes.includes('göreli route bulundu, kırık link kontrolü atlandı'));
});

test('a fetch method on a later line is read and unknown options match any method', () => {
  const { items } = scanProject(fx, ['src/multiline.ts'], { server: ['server/app.mjs'] });
  assert.deepEqual(of(items, 'eksik-uç').map(i => `${i.line}:${i.value}`), ['1:POST /api/meals']);
});
