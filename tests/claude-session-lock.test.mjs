import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, existsSync, readFileSync, writeFileSync, mkdirSync, utimesSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseCommand, handlePrompt } from '../scripts/session-lock.mjs';

let home, cwd;
const now = new Date('2026-12-19T12:00:00Z');
const input = (session_id, prompt) => ({ session_id, prompt, cwd, transcript_path: `/t/${session_id}.jsonl` });

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), 'bp-home-'));
  cwd = mkdtempSync(join(tmpdir(), 'bp-cwd-'));
  process.env.BLUEPRINT_HOME = home;
});

test('parseCommand recognises feature with arguments', () => {
  assert.deepEqual(parseCommand('/blueprint:feature haftalık özet'), { command: 'feature', args: 'haftalık özet' });
});

test('parseCommand accepts leading spaces, short form and build', () => {
  assert.equal(parseCommand('  /feature x').command, 'feature');
  assert.deepEqual(parseCommand('/build'), { command: 'build', args: '' });
});

test('parseCommand ignores feature-review and mid-sentence mentions', () => {
  assert.equal(parseCommand('/blueprint:feature-review'), null);
  assert.equal(parseCommand('bunu /feature ile yap'), null);
});

test('first feature in a session is allowed and recorded', () => {
  assert.deepEqual(handlePrompt(input('S', '/feature a'), now), { block: false });
  assert.ok(existsSync(join(home, 'sessions', 'S.json')));
  const cur = JSON.parse(readFileSync(join(cwd, '.claude/blueprint/current-session.json'), 'utf8'));
  assert.equal(cur.session_id, 'S');
  assert.equal(cur.transcript_path, '/t/S.jsonl');
  assert.equal(cur.title, 'a');
});

test('second feature in the same session is blocked with the first title', () => {
  handlePrompt(input('S', '/feature a'), now);
  const r = handlePrompt(input('S', '/feature b'), now);
  assert.equal(r.block, true);
  assert.equal(r.reason, 'Bu sohbette zaten bir feature çalıştı: "a". Yeni iş için /clear yaz ya da yeni sohbet aç.');
});

test('feature after build in the same session is blocked', () => {
  handlePrompt(input('S', '/blueprint:build'), now);
  assert.equal(handlePrompt(input('S', '/feature x'), now).block, true);
});

test('a new session is not blocked', () => {
  handlePrompt(input('S', '/feature a'), now);
  assert.equal(handlePrompt(input('S2', '/feature a'), now).block, false);
});

test('non-blueprint prompts are never blocked', () => {
  handlePrompt(input('S', '/feature a'), now);
  assert.equal(handlePrompt(input('S', 'şu rengi değiştir'), now).block, false);
  assert.equal(handlePrompt(input('S', '/blueprint:feature-review'), now).block, false);
});

test('a corrupt marker is treated as absent and rewritten', () => {
  mkdirSync(join(home, 'sessions'), { recursive: true });
  writeFileSync(join(home, 'sessions', 'S.json'), '{nope');
  assert.equal(handlePrompt(input('S', '/feature a'), now).block, false);
  assert.equal(JSON.parse(readFileSync(join(home, 'sessions', 'S.json'), 'utf8')).title, 'a');
});

test('markers older than 30 days are deleted', () => {
  mkdirSync(join(home, 'sessions'), { recursive: true });
  const old = join(home, 'sessions', 'OLD.json');
  writeFileSync(old, '{}');
  const t = new Date(now.getTime() - 31 * 86400000);
  utimesSync(old, t, t);
  handlePrompt(input('S', '/feature a'), now);
  assert.equal(existsSync(old), false);
});

test('two concurrent Claude features measure only their own sessions after the start', async () => {
  const { main } = await import('../scripts/measure.mjs');
  const path = join(cwd,'sample.jsonl');
  const row = timestamp => JSON.stringify({type:'assistant',timestamp,message:{usage:{input_tokens:3,output_tokens:2}}});
  writeFileSync(path,[row('2026-12-19T11:00:00Z'), row('2026-12-19T12:01:00Z')].join('\n'));
  handlePrompt({...input('X','/feature x'),transcript_path:path},now);
  handlePrompt(input('Y','/feature y'),now);
  assert.equal(main(['summarize','--session','X'],cwd).total,5);
  assert.equal(main(['summarize','--session','Y'],cwd).error,'no-session');
});

test('Claude does not write session metadata through project symlinks', async () => {
  const { symlinkSync } = await import('node:fs');
  symlinkSync(home, join(cwd,'.claude'));
  assert.throws(() => handlePrompt(input('Z','/feature x'), now), /real directories/);
  assert.equal(existsSync(join(home,'blueprint/current-session.json')), false);
});

test('discover is a Blueprint command that shares the one-command-per-chat rule', () => {
  assert.deepEqual(parseCommand('/blueprint:discover ödeme'), { command: 'discover', args: 'ödeme' });
  assert.deepEqual(parseCommand('/discover'), { command: 'discover', args: '' });
  assert.equal(handlePrompt(input('D', '/blueprint:discover'), now).block, false);
  const cur = JSON.parse(readFileSync(join(cwd, '.claude/blueprint/current-session.json'), 'utf8'));
  assert.equal(cur.command, 'discover');
  assert.equal(cur.title, 'discover');
  handlePrompt(input('F', '/feature a'), now);
  assert.equal(handlePrompt(input('F', '/blueprint:discover'), now).block, true);
});

test('flow-review is a Blueprint command that shares the one-command-per-chat rule', () => {
  assert.deepEqual(parseCommand('/blueprint:flow-review beslenme programı'), { command: 'flow-review', args: 'beslenme programı' });
  assert.deepEqual(parseCommand('/flow-review'), { command: 'flow-review', args: '' });
  assert.equal(parseCommand('/blueprint:feature-review'), null);
  assert.equal(handlePrompt(input('R', '/blueprint:flow-review beslenme'), now).block, false);
  const cur = JSON.parse(readFileSync(join(cwd, '.claude/blueprint/current-session.json'), 'utf8'));
  assert.equal(cur.command, 'flow-review');
  assert.equal(cur.title, 'flow-review');
  assert.equal(handlePrompt(input('R', '/feature a'), now).block, true);
});

test('goals is a Blueprint command that shares the one-command-per-chat rule', () => {
  assert.deepEqual(parseCommand('/blueprint:goals docs/prd.md'), { command: 'goals', args: 'docs/prd.md' });
  assert.deepEqual(parseCommand('/goals'), { command: 'goals', args: '' });
  assert.equal(parseCommand('/blueprint:goals-x'), null);
  assert.equal(handlePrompt(input('G', '/blueprint:goals'), now).block, false);
  const cur = JSON.parse(readFileSync(join(cwd, '.claude/blueprint/current-session.json'), 'utf8'));
  assert.equal(cur.command, 'goals');
  assert.equal(handlePrompt(input('G', '/blueprint:flow-review x'), now).block, true);
});

test('parseCommand recognises autopilot', () => {
  assert.deepEqual(parseCommand('/blueprint:autopilot kuru'), { command: 'autopilot', args: 'kuru' });
});
