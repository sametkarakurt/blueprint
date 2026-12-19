import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { codexTimeoutMs } from '../scripts/lib/codex-status.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
let home, work;
beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), 'bp-home-'));
  work = mkdtempSync(join(tmpdir(), 'bp-work-'));
  writeFileSync(join(work, 'prompt.md'), 'build the thing');
  process.env.BLUEPRINT_HOME = home;
  delete process.env.BLUEPRINT_CODEX_TIMEOUT_MS;
});

const cli = (args, extraEnv = {}) => spawnSync(process.execPath, [join(root, 'scripts/run-codex.mjs'), ...args], {
  encoding: 'utf8',
  env: { ...process.env, BLUEPRINT_HOME: home, BLUEPRINT_CODEX_BIN: join(root, 'tests/fixtures/fake-codex.mjs'), ...extraEnv },
});
const start = (mode, extraEnv) => cli(['start', '--cd', work, '--prompt-file', join(work, 'prompt.md'), '--out', join(work, 'out.md')],
  { FAKE_MODE: mode, ...extraEnv });
const jobOf = (r) => r.stdout.match(/^JOB (.+)$/m)[1];

test('the Codex time limit defaults to 20 minutes', () => {
  assert.equal(codexTimeoutMs(), 20 * 60000);
});

test('the time limit can be set in config.json', () => {
  mkdirSync(home, { recursive: true });
  writeFileSync(join(home, 'config.json'), JSON.stringify({ codexTimeoutMinutes: 30 }));
  assert.equal(codexTimeoutMs(), 30 * 60000);
});

test('start returns a job and wait returns its result', () => {
  const s = start('ok');
  assert.equal(s.status, 0);
  const w = cli(['wait', '--job', jobOf(s), '--max-ms', '20000']);
  assert.equal(w.status, 0);
  assert.equal(readFileSync(join(work, 'out.md'), 'utf8'), 'done: build the thing');
});

test('wait reports a running job with exit 6 and can be called again', () => {
  const s = start('slow');
  const w1 = cli(['wait', '--job', jobOf(s), '--max-ms', '300']);
  assert.equal(w1.status, 6);
  assert.match(w1.stdout, /^RUNNING/);
  const w2 = cli(['wait', '--job', jobOf(s), '--max-ms', '20000']);
  assert.equal(w2.status, 0);
});

test('a job past the time limit ends with exit 5', () => {
  const s = start('slow', { BLUEPRINT_CODEX_TIMEOUT_MS: '500' });
  const w = cli(['wait', '--job', jobOf(s), '--max-ms', '20000']);
  assert.equal(w.status, 5);
  assert.match(w.stdout, /^TIMEOUT/);
});

test('start while limited exits 3 without starting a job', () => {
  writeFileSync(join(home, 'codex-status.json'), JSON.stringify({ limitedUntil: new Date(Date.now() + 3600000).toISOString() }));
  const s = start('ok');
  assert.equal(s.status, 3);
  assert.doesNotMatch(s.stdout, /^JOB /m);
});

test('wait reports a job whose process died without a result as a failure', () => {
  const dir = join(home, 'jobs', 'dead');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'job.json'), JSON.stringify({ pid: 2147483646, startedAt: new Date().toISOString() }));
  const w = cli(['wait', '--job', dir, '--max-ms', '2000']);
  assert.equal(w.status, 1);
  assert.match(w.stdout, /^JOB DIED/);
});
