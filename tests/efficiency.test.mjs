import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { runtime } from './fixtures/runtime.mjs';
import { readMetrics, reviewStats } from '../plugins/blueprint/scripts/review-stats.mjs';

const run = (cli, path) => cli('measure.mjs', 'main', 'record', '--result', path);
const feature = { size: 'medium', writers: { frontend: 'codex' }, retries: { frontend: 1 },
  test_failures: { frontend: 3 }, expected_red: { frontend: 2 }, agent_attempts: 2 };

function child(rollout, id, parent, created = new Date().toISOString()) {
  const track = rollout(id);
  const payload = { id, timestamp: created, source: { subagent: { thread_spawn: {
    parent_thread_id: parent, depth: 1, agent_role: 'worker',
  } } } };
  writeFileSync(track.path, JSON.stringify({ type: 'session_meta', payload }) + '\n');
  track.tokens(50, 25, 10, 3);
}

test('an isolated project reports the main delta and only verified new direct children', t => {
  const { cli, result, rollout } = runtime(t);
  const main = rollout('main');
  main.tokens(200, 100, 20, 10);
  cli('session-lock.mjs', 'main', 'claim', 'feature', 'task');
  child(rollout, 'other', 'different');
  child(rollout, 'older', 'main', '2001-01-01T00:00:00Z');
  child(rollout, 'child-one', 'main');
  child(rollout, 'nested', 'child-one');
  main.tokens(300, 170, 40, 17);
  const path = result('task', { ...feature, agentUsage: [{ total: 999 }], tokenBreakdown: { total: 999 } });
  const response = run(cli, path);
  assert.equal(response.status, 0);
  const { tokenBreakdown, agentUsage, recorded } = response.body;
  assert.deepEqual(tokenBreakdown, { cachedInput: 70, uncachedInput: 30, output: 20, total: 120 });
  assert.deepEqual(agentUsage, [{ role: 'worker', cachedInput: 25, uncachedInput: 25, output: 10, total: 60 }]);
  const [row] = readMetrics(recorded);
  assert.deepEqual(row.agentUsage, agentUsage);
  assert.deepEqual(row.tokenBreakdown, tokenBreakdown);
  assert.equal(row.usage.total, 120);
  assert.doesNotMatch(readFileSync(recorded, 'utf8'), /child-one|older|different/);
  assert.equal(run(cli, path).body.count, 1);
  const report = cli('review-stats.mjs', 'main').body.bySize.medium;
  assert.equal(report.agentSamples, 1);
  assert.equal(report.agentAttempts, 2);
});

test('unavailable telemetry stays unknown, and impossible RED counts are rejected', t => {
  const { cli, result } = runtime(t);
  const path = result('task', feature);
  const response = run(cli, path);
  assert.equal(response.body.tokenBreakdown, null);
  assert.equal(response.body.agentUsage, null);
  for (const invalid of [{ expected_red: { frontend: 4 } }, { expected_red: { frontend: -1 } },
    { agent_attempts: -1 }, { agent_attempts: '2' }]) {
    assert.equal(run(cli, result('task', { ...feature, ...invalid })).status, 1);
  }
});

test('same-size comparisons separate missing data, actual zero, legacy failures and unknown sizes', () => {
  const usage = { input: 90, cachedInput: 70, output: 10, total: 100 };
  const stats = reviewStats([
    { ...feature, usage, design_rounds: 2 },
    { ...feature, usage: null, expected_red: undefined, outcome: 'stopped' },
    { ...feature, size: 'small', usage: { total: 0 } },
    { ...feature, size: 'cross-stack', usage: { total: 600 } },
    { ...feature, size: 'large', usage: { total: -10 } },
    { usage: { total: 800 } },
  ]);
  const medium = stats.bySize.medium;
  assert.equal(medium.count, 2);
  assert.equal(medium.measuredCount, 1);
  assert.equal(medium.avgTotal, 100);
  assert.equal(medium.avgDesignRounds, 2);
  assert.equal(medium.designSamples, 1);
  assert.equal(medium.outcomeSamples, 1);
  assert.equal(medium.stoppedCount, 1);
  assert.deepEqual(medium.tokens, { count: 1, avgCachedInput: 70, avgUncachedInput: 20, avgOutput: 10 });
  assert.deepEqual(medium.failures['frontend:codex'], { classifiedRuns: 1, expectedRed: 2, unexpected: 1, unclassified: 3 });
  assert.equal(stats.bySize.small.avgTotal, 0);
  assert.equal(stats.bySize.small.tokens.avgCachedInput, null);
  assert.equal(stats.bySize['cross-stack'].avgTotal, 600);
  assert.equal(stats.bySize.large.measuredCount, 0);
  assert.equal(stats.bySize.unknown.count, 1);
});

test('review CLI can split dated, deduplicated runs around a change', t => {
  const { cli, project } = runtime(t);
  const path = join(project, 'journal.jsonl');
  const row = (slug, date) => JSON.stringify({ ...feature, slug, runtime: 'codex', session_id: 'one', recorded_at: date });
  writeFileSync(path, [row('a','2026-01-01T00:00:00Z'), row('b','2026-01-01T00:00:00Z'),
    row('b','2026-04-01T00:00:00Z'), row('c', null), row('d', '0')].join('\n'));
  const { body } = cli('review-stats.mjs', 'one', path, '--since', '2026-03-01T00:00:00Z');
  assert.equal(body.count, 4);
  assert.equal(body.comparison.before.medium.count, 1);
  assert.equal(body.comparison.after.medium.count, 1);
  assert.equal(body.comparison.undated, 2);
  for (const date of ['invalid', '0', '2026-01-01T12:00:00']) {
    assert.equal(cli('review-stats.mjs', 'one', '--since', date).status, 1);
  }
});

test('solo, unknown and ambiguous agent samples remain distinguishable', t => {
  const { cli, result, rollout } = runtime(t);
  cli('session-lock.mjs', 'main', 'claim', 'feature', 'task');
  const record = attempts => run(cli, result('task', { agent_attempts: attempts })).body.agentUsage;
  assert.deepEqual(record(0), []);
  assert.equal(record(undefined), null);
  child(rollout, 'first', 'main');
  child(rollout, 'second', 'main');
  assert.equal(record(1), null);
  assert.equal(record(2).length, 2);
});
