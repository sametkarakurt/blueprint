import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, cpSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { sumUsage, sessionUsage } from '../scripts/measure.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const fx = join(root, 'tests/fixtures/transcript');

test('sumUsage adds the four usage fields of assistant lines and skips bad lines', () => {
  const u = sumUsage(join(fx, 'main.jsonl'));
  assert.deepEqual(u, {
    input: 16, cacheWrite: 110, cacheRead: 3000, output: 75, total: 3201,
    byModel: { 'claude-sonnet-5-5': 3185, 'claude-haiku-5-5': 16 },
  });
});

test('sessionUsage groups subagents by agent type, falling back to the file name', () => {
  const s = sessionUsage(join(fx, 'main.jsonl'));
  assert.equal(s.main.total, 3201);
  assert.deepEqual(Object.keys(s.agents).sort(), ['agent-a3', 'blueprint:backend-dev', 'blueprint:scout']);
  assert.equal(s.agents['blueprint:scout'].total, 232 + 310 + 2);
  assert.equal(s.agents['blueprint:backend-dev'].total, 484);
  assert.equal(s.total, 3201 + 544 + 484 + 4);
});

test('sessionUsage without a subagents folder reports agents as null', () => {
  const dir = mkdtempSync(join(tmpdir(), 'bp-t-'));
  cpSync(join(fx, 'main.jsonl'), join(dir, 'solo.jsonl'));
  const s = sessionUsage(join(dir, 'solo.jsonl'));
  assert.equal(s.agents, null);
  assert.equal(s.total, 3201);
});

let cwd;
beforeEach(() => {
  cwd = mkdtempSync(join(tmpdir(), 'bp-cwd-'));
});
const cli = (...args) => spawnSync(process.execPath, [join(root, 'scripts/measure.mjs'), ...args], { cwd, encoding: 'utf8' });

test('summarize without current-session.json prints no-session', () => {
  const r = cli('summarize');
  assert.equal(r.status, 0);
  assert.deepEqual(JSON.parse(r.stdout), { error: 'no-session' });
});

test('summarize uses the transcript recorded by the lock hook', () => {
  mkdirSync(join(cwd, '.claude/blueprint'), { recursive: true });
  writeFileSync(join(cwd, '.claude/blueprint/current-session.json'),
    JSON.stringify({ session_id: 'S', transcript_path: join(fx, 'main.jsonl') }));
  const r = cli('summarize');
  assert.equal(JSON.parse(r.stdout).total, 4233);
});

test('record appends a metrics line even when an existing line is corrupt', () => {
  const bp = join(cwd, '.claude/blueprint');
  mkdirSync(join(bp, 'features/x'), { recursive: true });
  writeFileSync(join(bp, 'current-session.json'), JSON.stringify({ session_id: 'S', transcript_path: join(fx, 'main.jsonl') }));
  writeFileSync(join(bp, 'metrics.jsonl'), '{bad line\n');
  writeFileSync(join(bp, 'features/x/result.json'), JSON.stringify({ slug: 'x', outcome: 'done' }));
  const r = cli('record', '--result', join(bp, 'features/x/result.json'));
  assert.equal(r.status, 0);
  const lines = readFileSync(join(bp, 'metrics.jsonl'), 'utf8').trim().split('\n');
  assert.equal(lines.length, 2);
  const rec = JSON.parse(lines[1]);
  assert.equal(rec.slug, 'x');
  assert.equal(rec.session_id, 'S');
  assert.equal(rec.usage.total, 4233);
  assert.ok('plugin_sha' in rec);
});

test('sumUsage counts a message split over several lines once', () => {
  const u = sumUsage(join(fx, 'split.jsonl'));
  assert.equal(u.total, 116 + 55);
});

test('record and summarize accept --root instead of the working directory', () => {
  const bp = join(cwd, '.claude/blueprint');
  mkdirSync(join(bp, 'features/y'), { recursive: true });
  writeFileSync(join(bp, 'current-session.json'), JSON.stringify({ session_id: 'S', transcript_path: join(fx, 'main.jsonl') }));
  writeFileSync(join(bp, 'features/y/result.json'), JSON.stringify({ slug: 'y' }));
  const other = mkdtempSync(join(tmpdir(), 'bp-other-'));
  const r = spawnSync(process.execPath, [join(root, 'scripts/measure.mjs'), 'record', '--root', cwd, '--result', 'features/y/result.json'],
    { cwd: other, encoding: 'utf8' });
  assert.equal(r.status, 0);
  const rec = JSON.parse(readFileSync(join(bp, 'metrics.jsonl'), 'utf8').trim());
  assert.equal(rec.slug, 'y');
  assert.equal(rec.usage.total, 4233);
  const s = spawnSync(process.execPath, [join(root, 'scripts/measure.mjs'), 'summarize', '--root', cwd], { cwd: other, encoding: 'utf8' });
  assert.equal(JSON.parse(s.stdout).total, 4233);
});
