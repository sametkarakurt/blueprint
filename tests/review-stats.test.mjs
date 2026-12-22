import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { reviewStats } from '../plugins/blueprint/scripts/review-stats.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const usage = (main, agents) => ({ main: { total: main }, agents,
  total: main + Object.values(agents ?? {}).reduce((a, b) => a + b.total, 0) });
const lines = [
  { design_rounds: 2, retries: { backend: 0, frontend: 1 }, test_failures: { backend: 0, frontend: 2 }, outcome: 'done',
    writers: { backend: 'codex', frontend: 'codex' },
    usage: usage(600, { 'blueprint:scout': { total: 100 }, 'blueprint:backend-dev': { total: 300 } }) },
  { design_rounds: 4, retries: { backend: 0, frontend: 2 }, test_failures: { backend: 0, frontend: 1 }, outcome: 'stopped',
    writers: { backend: null, frontend: 'claude' },
    usage: usage(1000, { 'blueprint:scout': { total: 200 }, 'blueprint:frontend-dev': { total: 800 } }) },
  { design_rounds: 0, retries: { backend: 1, frontend: 0 }, test_failures: { backend: 0, frontend: 0 }, outcome: 'done',
    writers: { backend: 'codex', frontend: 'codex→claude' }, usage: usage(1500, null) },
  { design_rounds: 1, retries: { backend: 0, frontend: 0 }, test_failures: { backend: 2, frontend: 0 }, outcome: 'done',
    writers: { backend: 'codex', frontend: 'codex' }, usage: null },
];

test('reviewStats averages tokens per step and finds the top step', () => {
  const s = reviewStats(lines);
  assert.equal(s.count, 4);
  assert.equal(s.avgTotal, 1500);
  assert.deepEqual(s.avgByStep, { orchestrator: 1033, 'blueprint:scout': 150, 'blueprint:backend-dev': 300, 'blueprint:frontend-dev': 800 });
  assert.equal(s.topStep, 'orchestrator');
  assert.equal(s.avgDesignRounds, 1.75);
  assert.equal(s.stoppedCount, 1);
});

test('reviewStats compares Codex and Claude per area', () => {
  const s = reviewStats(lines);
  assert.deepEqual(s.quality, {
    'backend:codex': { count: 3, retries: 1, testFailures: 2 },
    'frontend:codex': { count: 2, retries: 1, testFailures: 2 },
    'frontend:claude': { count: 1, retries: 2, testFailures: 1 },
    'frontend:codex→claude': { count: 1, retries: 0, testFailures: 0 },
  });
});

test('reviewStats reads old lines with a single retries number as area "all"', () => {
  const s = reviewStats([{ retries: 3, test_failures: 1, writers: { backend: 'codex', frontend: null } }]);
  assert.deepEqual(s.quality, { 'all:codex': { count: 1, retries: 3, testFailures: 1 } });
});

test('reviewStats of nothing is count 0', () => {
  assert.deepEqual(reviewStats([]), { count: 0 });
});

test('CLI skips bad lines', () => {
  const dir = mkdtempSync(join(tmpdir(), 'bp-r-'));
  const f = join(dir, 'metrics.jsonl');
  writeFileSync(f, lines.map((l) => JSON.stringify(l)).join('\n') + '\n{bad\n');
  const r = spawnSync(process.execPath, [join(root, 'plugins/blueprint/scripts/review-stats.mjs'), f], { encoding: 'utf8' });
  assert.equal(r.status, 0);
  assert.equal(JSON.parse(r.stdout).count, 4);
});

test('native Codex totals exclude missing telemetry and do not invent step data', () => {
  const s = reviewStats([
    { usage: { total: 80 }, runtime: 'codex' },
    { usage: null, runtime: 'codex' },
    { usage: { total: 40 }, runtime: 'codex' },
  ]);
  assert.equal(s.count, 3);
  assert.equal(s.measuredCount, 2);
  assert.equal(s.avgTotal, 60);
  assert.deepEqual(s.avgByStep, {});
  assert.equal(s.topStep, null);
  assert.equal(reviewStats([{ usage: null }]).avgTotal, null);
});

test('automatic and interactive features are compared separately', () => {
  const row = extra => ({ outcome: 'done', writers: { backend: null, frontend: 'claude' }, usage: null, ...extra });
  const r = reviewStats([row({ size: 'small' }), row({ size: 'small', mode: 'otomatik' }), row({ size: 'small', mode: 'etkileşimli' })]);
  assert.equal(r.byMode.etkileşimli.small.count, 2);
  assert.equal(r.byMode.otomatik.small.count, 1);
  assert.equal(r.bySize.small.count, 3);
  const c = reviewStats([row({ size: 'small', mode: 'otomatik', recorded_at: '2026-12-20T00:00:00Z' }),
    row({ size: 'small', mode: 'otomatik', recorded_at: '2026-12-22T00:00:00Z' })], '2026-12-21T00:00:00Z');
  assert.equal(c.comparison.byMode.otomatik.before.small.count, 1);
  assert.equal(c.comparison.byMode.otomatik.after.small.count, 1);
  assert.deepEqual(c.comparison.byMode.etkileşimli, { before: {}, after: {} });
  assert.ok(c.comparison.before.small);
});
