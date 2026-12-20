import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync, existsSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
let home, work, marker;

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), 'bp-home-'));
  work = mkdtempSync(join(tmpdir(), 'bp-work-'));
  marker = join(work, 'invoked');
  writeFileSync(join(work, 'prompt.md'), 'build the thing');
});

const run = (mode, bin = join(root, 'tests/fixtures/fake-codex.mjs'), extra = []) =>
  spawnSync(process.execPath, [join(root, 'scripts/run-codex.mjs'),
    '--cd', work, '--prompt-file', join(work, 'prompt.md'), '--out', join(work, 'out.md'), ...extra], {
    encoding: 'utf8',
    env: { ...process.env, BLUEPRINT_HOME: home, BLUEPRINT_CODEX_BIN: bin, FAKE_MODE: mode, FAKE_MARKER: marker },
  });

test('ok run exits 0 and writes the last message', () => {
  const r = run('ok');
  assert.equal(r.status, 0);
  assert.equal(readFileSync(join(work, 'out.md'), 'utf8'), 'done: build the thing');
  assert.match(readFileSync(marker, 'utf8'), /-C .* -s workspace-write --skip-git-repo-check -o /);
});

test('limit exits 3, stores the reset time, and the next run skips codex', () => {
  const r = run('limit-in-2h');
  assert.equal(r.status, 3);
  assert.match(r.stdout, /^LIMITED until /);
  const status = JSON.parse(readFileSync(join(home, 'codex-status.json'), 'utf8'));
  assert.ok(new Date(status.limitedUntil).getTime() > Date.now() + 119 * 60000);
  unlinkSync(marker);
  const r2 = run('ok');
  assert.equal(r2.status, 3);
  assert.equal(existsSync(marker), false);
});

test('missing codex binary exits 4 and does not mark a limit', () => {
  const r = run('ok', join(work, 'no-such-codex'));
  assert.equal(r.status, 4);
  assert.match(r.stdout, /^UNAVAILABLE: /);
  assert.equal(existsSync(join(home, 'codex-status.json')), false);
});

test('not logged in exits 4 and does not mark a limit', () => {
  const r = run('notloggedin');
  assert.equal(r.status, 4);
  assert.equal(existsSync(join(home, 'codex-status.json')), false);
});

test('a model the account cannot use exits 4 and does not mark a limit', () => {
  const r = run('nomodel');
  assert.equal(r.status, 4);
  assert.match(r.stdout, /^UNAVAILABLE: /);
  assert.equal(existsSync(join(home, 'codex-status.json')), false);
});

test('BLUEPRINT_CODEX_MODEL is passed as -m', () => {
  const r = spawnSync(process.execPath, [join(root, 'scripts/run-codex.mjs'),
    '--cd', work, '--prompt-file', join(work, 'prompt.md'), '--out', join(work, 'out.md')], {
    encoding: 'utf8',
    env: { ...process.env, BLUEPRINT_HOME: home, BLUEPRINT_CODEX_BIN: join(root, 'tests/fixtures/fake-codex.mjs'),
      FAKE_MODE: 'ok', FAKE_MARKER: marker, BLUEPRINT_CODEX_MODEL: 'gpt-x' },
  });
  assert.equal(r.status, 0);
  assert.match(readFileSync(marker, 'utf8'), /^exec -m gpt-x /);
});

const runWithEnv = (env) => spawnSync(process.execPath, [join(root, 'scripts/run-codex.mjs'),
  '--cd', work, '--prompt-file', join(work, 'prompt.md'), '--out', join(work, 'out.md')], {
  encoding: 'utf8',
  env: { ...process.env, BLUEPRINT_HOME: home, BLUEPRINT_CODEX_BIN: join(root, 'tests/fixtures/fake-codex.mjs'),
    FAKE_MODE: 'ok', FAKE_MARKER: marker, ...env },
});

test('BLUEPRINT_CODEX_EFFORT is passed as the reasoning effort with the model', () => {
  const r = runWithEnv({ BLUEPRINT_CODEX_MODEL: 'gpt-x', BLUEPRINT_CODEX_EFFORT: 'high' });
  assert.equal(r.status, 0);
  assert.match(readFileSync(marker, 'utf8'), /^exec -m gpt-x -c model_reasoning_effort=high /);
});

test('an unsupported BLUEPRINT_CODEX_EFFORT fails before Codex starts', () => {
  const r = runWithEnv({ BLUEPRINT_CODEX_EFFORT: 'extreme' });
  assert.equal(r.status, 1);
  assert.match(r.stdout, /unsupported BLUEPRINT_CODEX_EFFORT/);
  assert.equal(existsSync(marker), false);
});

test('test output mentioning 429 or 401 is an ordinary failure, not a limit', () => {
  const r = run('noisy-fail');
  assert.equal(r.status, 1);
  assert.equal(existsSync(join(home, 'codex-status.json')), false);
});

test('a run past the timeout exits 5', () => {
  const r = spawnSync(process.execPath, [join(root, 'scripts/run-codex.mjs'),
    '--cd', work, '--prompt-file', join(work, 'prompt.md'), '--out', join(work, 'out.md')], {
    encoding: 'utf8',
    env: { ...process.env, BLUEPRINT_HOME: home, BLUEPRINT_CODEX_BIN: join(root, 'tests/fixtures/fake-codex.mjs'),
      FAKE_MODE: 'slow', BLUEPRINT_CODEX_TIMEOUT_MS: '500' },
  });
  assert.equal(r.status, 5);
  assert.match(r.stdout, /^TIMEOUT/);
});

test('other failures exit 1 with the tail of the output', () => {
  const r = run('crash');
  assert.equal(r.status, 1);
  assert.match(r.stdout, /panic: something broke/);
});

test('--check reports availability', () => {
  const r = run('ok', undefined, ['--check']);
  assert.equal(r.status, 0);
  assert.equal(r.stdout.trim(), 'available');
});
