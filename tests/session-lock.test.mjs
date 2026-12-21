import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runtime } from './fixtures/runtime.mjs';

const script = 'session-lock.mjs';

test('one feature per thread with same-feature resume and a fresh thread for new work', (t) => {
  const { cli, state } = runtime(t);
  assert.deepEqual(cli(script, 'thread-one', 'claim', 'feature', 'weekly-summary'), {
    status: 0, body: { status: 'claimed', command: 'feature', slug: 'weekly-summary' },
  });
  assert.ok(existsSync(join(state, 'sessions', 'thread-one.json')));
  assert.equal(cli(script, 'thread-one', 'claim', 'feature', 'weekly-summary').body.status, 'resumed');
  const blocked = cli(script, 'thread-one', 'claim', 'feature', 'monthly-summary');
  assert.equal(blocked.body.status, 'blocked');
  assert.equal(blocked.body.slug, 'weekly-summary');
  assert.equal(blocked.status, 2);
  assert.equal(cli(script, 'thread-two', 'claim', 'feature', 'monthly-summary').body.status, 'claimed');
});

test('build counts as the first operation in the thread', (t) => {
  const { cli } = runtime(t);
  assert.equal(cli(script, 'thread-one', 'claim', 'build').body.status, 'claimed');
  assert.equal(cli(script, 'thread-one', 'claim', 'build').body.status, 'resumed');
  assert.equal(cli(script, 'thread-one', 'claim', 'feature', 'new-work').body.status, 'blocked');
});

test('absent thread id degrades explicitly before creating state', (t) => {
  const { cli, state } = runtime(t);
  const result = cli(script, '', 'claim', 'build');
  assert.equal(result.status, 0);
  assert.equal(result.body.status, 'unavailable');
  assert.equal(existsSync(state), false);
});

test('unsafe thread IDs and slugs are rejected before writing', (t) => {
  const { cli, state } = runtime(t);
  assert.equal(cli(script, '../../outside', 'claim', 'build').status, 1);
  assert.equal(cli(script, 'thread-one', 'claim', 'feature', '../outside').status, 1);
  assert.equal(existsSync(state), false);
});

test('state directory symlinks are rejected', (t) => {
  const { cli, project } = runtime(t);
  const outside = join(project, 'outside');
  mkdirSync(outside);
  symlinkSync(outside, join(project, '.codex'));
  assert.equal(cli(script, 'thread-one', 'claim', 'build').status, 1);
  assert.equal(existsSync(join(outside, 'blueprint')), false);
});

test('parallel claims on one thread publish one complete marker', async (t) => {
  const { concurrent } = runtime(t);
  const results = await Promise.all(['first', 'second', 'third', 'fourth'].map((slug) =>
    concurrent(script, 'thread-one', 'claim', 'feature', slug)));
  const winner = results.find((result) => result.body.status === 'claimed');
  assert.ok(winner);
  assert.deepEqual(results.map((result) => result.status).sort(), [0, 2, 2, 2]);
  assert.ok(results.every((result) => result.body.slug === winner.body.slug));
});

test('runs the installed CLI when invoked through a symbolic link', (t) => {
  const { project, state } = runtime(t);
  const target = new URL('../plugins/blueprint/scripts/session-lock.mjs', import.meta.url);
  const executable = join(project, 'blueprint-lock.mjs');
  symlinkSync(fileURLToPath(target), executable);
  const result = spawnSync(process.execPath, [executable, 'claim', 'build'], {
    cwd: project,
    env: { ...process.env, CODEX_THREAD_ID: 'thread-one' },
    encoding: 'utf8',
  });
  assert.equal(result.status, 0);
  assert.equal(JSON.parse(result.stdout).status, 'claimed');
  assert.ok(existsSync(join(state, 'sessions', 'thread-one.json')));
});

test('discover claims its own run and blocks other work in the thread', (t) => {
  const { cli } = runtime(t);
  assert.deepEqual(cli(script, 'thread-one', 'claim', 'discover', '2026-12-20-a1b2').body,
    { status: 'claimed', command: 'discover', slug: '2026-12-20-a1b2' });
  assert.equal(cli(script, 'thread-one', 'claim', 'discover', '2026-12-20-a1b2').body.status, 'resumed');
  assert.equal(cli(script, 'thread-one', 'claim', 'feature', 'x').body.status, 'blocked');
  assert.equal(cli(script, 'thread-two', 'claim', 'discover').status, 1);
});

test('flow-review claims its own run and blocks other work in the thread', (t) => {
  const { cli } = runtime(t);
  assert.deepEqual(cli(script, 'thread-one', 'claim', 'flow-review', '2026-12-20-a1b2').body,
    { status: 'claimed', command: 'flow-review', slug: '2026-12-20-a1b2' });
  assert.equal(cli(script, 'thread-one', 'claim', 'flow-review', '2026-12-20-a1b2').body.status, 'resumed');
  assert.equal(cli(script, 'thread-one', 'claim', 'feature', 'x').body.status, 'blocked');
  assert.equal(cli(script, 'thread-two', 'claim', 'flow-review').status, 1);
});

test('goals claims its own run and blocks other work in the thread', (t) => {
  const { cli } = runtime(t);
  assert.deepEqual(cli(script, 'thread-one', 'claim', 'goals', '2026-12-22-a1b2c3d4').body, { status: 'claimed', command: 'goals', slug: '2026-12-22-a1b2c3d4' });
  assert.equal(cli(script, 'thread-one', 'claim', 'goals', '2026-12-22-a1b2c3d4').body.status, 'resumed');
  assert.equal(cli(script, 'thread-one', 'claim', 'flow-review', 'x').body.status, 'blocked');
  assert.equal(cli(script, 'thread-two', 'claim', 'goals').status, 1);
});
