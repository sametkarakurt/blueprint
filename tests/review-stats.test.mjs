import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { reviewStats } from '../scripts/review-stats.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const usage = (main, agents) => ({ main: { total: main }, agents,
  total: main + Object.values(agents ?? {}).reduce((a, b) => a + b.total, 0) });
const lines = [
  { design_rounds: 2, retries: 0, test_failures: 0, outcome: 'done', writers: { backend: 'codex', frontend: 'codex' },
    usage: usage(600, { 'blueprint:scout': { total: 100 }, 'blueprint:backend-dev': { total: 300 } }) },
  { design_rounds: 4, retries: 2, test_failures: 1, outcome: 'stopped', writers: { backend: null, frontend: 'claude' },
    usage: usage(1000, { 'blueprint:scout': { total: 200 }, 'blueprint:frontend-dev': { total: 800 } }) },
  { design_rounds: 0, retries: 1, test_failures: 0, outcome: 'done', writers: { backend: 'codex', frontend: 'codex→claude' },
    usage: usage(1500, null) },
  { design_rounds: 1, retries: 0, test_failures: 2, outcome: 'done', writers: { backend: 'codex', frontend: 'codex' }, usage: null },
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

test('reviewStats groups quality by who wrote the code', () => {
  const s = reviewStats(lines);
  assert.deepEqual(s.linesByWriter, { codex: 2, claude: 1, mixed: 1 });
  assert.deepEqual(s.retriesByWriter, { codex: 0, claude: 2, mixed: 1 });
  assert.deepEqual(s.testFailuresByWriter, { codex: 2, claude: 1, mixed: 0 });
});

test('reviewStats of nothing is count 0', () => {
  assert.deepEqual(reviewStats([]), { count: 0 });
});

test('CLI skips bad lines', () => {
  const dir = mkdtempSync(join(tmpdir(), 'bp-r-'));
  const f = join(dir, 'metrics.jsonl');
  writeFileSync(f, lines.map((l) => JSON.stringify(l)).join('\n') + '\n{bad\n');
  const r = spawnSync(process.execPath, [join(root, 'scripts/review-stats.mjs'), f], { encoding: 'utf8' });
  assert.equal(r.status, 0);
  assert.equal(JSON.parse(r.stdout).count, 4);
});
