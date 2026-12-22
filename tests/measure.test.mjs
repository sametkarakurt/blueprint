import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appendFileSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { runtime } from './fixtures/runtime.mjs';
import { readMetrics } from '../plugins/blueprint/scripts/review-stats.mjs';

const script = 'measure.mjs';
const claim = (cli, id, slug) => cli('session-lock.mjs', id, 'claim', 'feature', slug);
const record = (cli, id, path) => cli(script, id, 'record', '--result', path);

test('uses cumulative deltas from only the claimed thread with cached and reasoning subsets', (t) => {
  const { cli, result, rollout } = runtime(t);
  const track = rollout('thread-one');
  rollout('thread-two').tokens(9000, 5000, 2000, 1200);
  track.tokens(100, 60, 90, 30, 100);
  claim(cli, 'thread-one', 'weekly-summary');
  track.tokens(160, 120, 130, 40, 110);
  claim(cli, 'thread-one', 'weekly-summary');
  track.tokens(180, 130, 140, 50, 112);
  appendFileSync(track.path, '{"unfinished":');
  const response = record(cli, 'thread-one', result('weekly-summary'));
  assert.equal(response.status, 0);
  assert.equal(response.body.count, 1);
  assert.deepEqual(response.body.usage,
    { input: 80, cachedInput: 70, cacheWrite: 12, output: 50, reasoningOutput: 20, total: 130 });
  const [row] = readMetrics(response.body.recorded);
  assert.equal(row.slug, 'weekly-summary');
  assert.equal(row.session_id, 'thread-one');
  assert.equal(row.runtime, 'codex');
  assert.ok(Number.isFinite(Date.parse(row.recorded_at)));
});

test('records null when usage provenance or baseline is unavailable', (t) => {
  const { cli, result, rollout } = runtime(t);
  const path = result('weekly-summary');
  assert.equal(record(cli, '', path).body.usage, null);
  rollout('thread-one', { metaId: 'unrelated' }).tokens(100, 0, 50, 0);
  claim(cli, 'thread-one', 'weekly-summary');
  assert.equal(record(cli, 'thread-one', path).body.usage, null);
  rollout('thread-two').tokens(200, 100, 100, 0);
  claim(cli, 'thread-two', 'monthly-summary');
  assert.equal(record(cli, 'thread-two', path).body.usage, null);
});

test('finds an archived thread and treats a counter reset as unknown usage', (t) => {
  const { cli, result, rollout } = runtime(t);
  const track = rollout('thread-one', { archived: true });
  track.tokens(100, 0, 50, 0);
  claim(cli, 'thread-one', 'weekly-summary');
  track.tokens(110, 0, 60, 0);
  const path = result('weekly-summary');
  assert.equal(record(cli, 'thread-one', path).body.usage.total, 20);
  track.tokens(50, 0, 10, 0);
  assert.equal(record(cli, 'thread-one', path).body.usage, null);
});

test('retries revise the same observation without losing concurrent feature records', async (t) => {
  const { cli, concurrent, result, state } = runtime(t);
  const slugs = ['first', 'second', 'third', 'fourth'];
  const paths = slugs.map((slug) => result(slug));
  const journal = join(state, 'metrics.jsonl');
  writeFileSync(journal, '{"partial":');
  const responses = await Promise.all(paths.map((path, index) =>
    record(concurrent, `thread-${index}`, path)));
  assert.ok(responses.every((response) => response.status === 0));
  assert.equal(readMetrics(journal).length, 4);
  const response = record(cli, 'thread-0', result('first', { outcome: 'stopped' }));
  assert.equal(response.body.count, 4);
  const records = readMetrics(journal);
  assert.deepEqual(records.map(({ slug }) => slug).sort(), slugs.toSorted());
  assert.equal(records.find(({ slug }) => slug === 'first').outcome, 'stopped');
  assert.match(readFileSync(journal, 'utf8'), /^{"partial":\n/);
});

test('rejects paths or symlinks outside project state and a mismatched result slug', (t) => {
  const { cli, project, state, result } = runtime(t);
  const path = result('weekly-summary', { slug: 'other' });
  assert.equal(record(cli, 'thread-one', path).status, 1);
  assert.equal(record(cli, 'thread-one', '../other.json').status, 1);
  const outside = join(project, 'outside.json');
  writeFileSync(outside, JSON.stringify({ slug: 'external', outcome: 'done' }));
  const symlinkPath = 'features/external/result.json';
  const link = join(state, symlinkPath);
  mkdirSync(dirname(link), { recursive: true });
  symlinkSync(outside, link);
  assert.equal(record(cli, 'thread-one', symlinkPath).status, 1);
});

test('rejects a metrics journal symlink before writing', (t) => {
  const { cli, result, project, state } = runtime(t);
  const path = result('weekly-summary');
  const outside = join(project, 'outside.jsonl');
  writeFileSync(outside, '');
  symlinkSync(outside, join(state, 'metrics.jsonl'));
  assert.equal(record(cli, 'thread-one', path).status, 1);
  assert.equal(readFileSync(outside, 'utf8'), '');
});

const ideasRun = (state, slug, extra = {}) => {
  mkdirSync(join(state, 'ideas'), { recursive: true });
  writeFileSync(join(state, 'ideas', `${slug}.json`), JSON.stringify({ run: slug, date: '2026-12-20T10:00:00Z',
    focus: 'ödeme', market_refreshed: false, agent_attempts: 0,
    ideas: [{ title: 'Abonelik', group: 'segment', impact: 3, effort: 3, status: 'listed' }], ...extra }));
  return `ideas/${slug}.json`;
};

test('record-ideas stores the discover thread delta in ideas.jsonl only', (t) => {
  const { cli, rollout, state } = runtime(t);
  const track = rollout('thread-one');
  track.tokens(100, 50, 20, 5);
  cli('session-lock.mjs', 'thread-one', 'claim', 'discover', 'r1');
  track.tokens(140, 80, 30, 6);
  const response = cli(script, 'thread-one', 'record-ideas', '--run', ideasRun(state, 'r1'));
  assert.equal(response.status, 0);
  assert.equal(response.body.usage.total, 50);
  assert.deepEqual(response.body.agentUsage, []);
  const [row] = readMetrics(join(state, 'ideas.jsonl'));
  assert.equal(row.run, 'r1');
  assert.equal(row.runtime, 'codex');
  assert.equal(readMetrics(join(state, 'metrics.jsonl')).length, 0);
});

test('record-ideas does not borrow another claim and rejects invalid runs', (t) => {
  const { cli, rollout, state } = runtime(t);
  rollout('thread-one').tokens(100, 50, 20, 5);
  claim(cli, 'thread-one', 'weekly-summary');
  assert.equal(cli(script, 'thread-one', 'record-ideas', '--run', ideasRun(state, 'r1')).body.usage, null);
  assert.equal(cli(script, 'thread-one', 'record-ideas', '--run', ideasRun(state, 'r2', { run: 'r3' })).status, 1);
  assert.equal(cli(script, 'thread-one', 'record-ideas', '--run', '../x.json').status, 1);
});

const flowRun = (state, flow, slug, extra = {}) => {
  mkdirSync(join(state, 'flows', flow), { recursive: true });
  writeFileSync(join(state, 'flows', flow, `${slug}.json`), JSON.stringify({ run: slug, date: '2026-12-20T10:00:00Z',
    flow, input: 'beslenme programı oluşturma', incremental: false, walked: false, screens: 5, agent_attempts: 0,
    findings: [{ id: 'alerjiler-geri', level: 'akış', type: 'hata', step: 'Alerjiler → geri', title: 'Seçimler sıfırlanıyor',
      evidence: 'MealPrefs.tsx:41', severity: 3, effort: 1, on_screen: 'gerekmez', status: 'picked' }], ...extra }));
  return `flows/${flow}/${slug}.json`;
};

test('record-flow stores the flow-review thread delta in flows.jsonl only', (t) => {
  const { cli, rollout, state } = runtime(t);
  const track = rollout('thread-one');
  track.tokens(100, 50, 20, 5);
  cli('session-lock.mjs', 'thread-one', 'claim', 'flow-review', 'r1');
  track.tokens(140, 80, 30, 6);
  const response = cli(script, 'thread-one', 'record-flow', '--run', flowRun(state, 'beslenme', 'r1'));
  assert.equal(response.status, 0);
  assert.equal(response.body.usage.total, 50);
  assert.deepEqual(response.body.agentUsage, []);
  const [row] = readMetrics(join(state, 'flows.jsonl'));
  assert.equal(row.run, 'r1');
  assert.equal(row.flow, 'beslenme');
  assert.equal(row.runtime, 'codex');
  assert.equal(readMetrics(join(state, 'metrics.jsonl')).length, 0);
  assert.equal(readMetrics(join(state, 'ideas.jsonl')).length, 0);
});

test('record-flow does not borrow another claim and rejects invalid runs', (t) => {
  const { cli, rollout, state } = runtime(t);
  rollout('thread-one').tokens(100, 50, 20, 5);
  rollout('thread-two').tokens(100, 50, 20, 5);
  cli('session-lock.mjs', 'thread-one', 'claim', 'discover', 'r1');
  cli('session-lock.mjs', 'thread-two', 'claim', 'flow-review', 'r2');
  assert.equal(cli(script, 'thread-one', 'record-flow', '--run', flowRun(state, 'beslenme', 'r1')).body.usage, null);
  assert.equal(cli(script, 'thread-two', 'record-flow', '--run', flowRun(state, 'beslenme', 'r1')).body.usage, null);
  assert.equal(cli(script, 'thread-two', 'record-flow', '--run', flowRun(state, 'beslenme', 'r3', { flow: 'odeme' })).status, 1);
  writeFileSync(join(state, 'flows', 'beslenme', 'map.json'), '{"steps":[]}');
  assert.equal(cli(script, 'thread-two', 'record-flow', '--run', 'flows/beslenme/map.json').status, 1);
  assert.equal(cli(script, 'thread-two', 'record-flow', '--run', '../x.json').status, 1);
});

const goalsRun = (state, slug, extra = {}) => {
  mkdirSync(join(state, 'goals'), { recursive: true });
  writeFileSync(join(state, 'goals', `${slug}.json`), JSON.stringify({ run: slug, date: '2026-12-22T10:00:00Z', mode: 'ilk',
    source: 'kod', goals_total: 1, counts: { 'hatalı': 0, 'yarım': 0, yok: 1, var: 0, 'geçti': 0 },
    picked: [{ id: 'sifre-sifirlama', request: '$blueprint:feature Şifre sıfırlama' }], agent_attempts: 0, ...extra }));
  return `goals/${slug}.json`;
};

test('record-goals stores the goals thread delta in goals.jsonl only', (t) => {
  const { cli, rollout, state } = runtime(t);
  const track = rollout('thread-one');
  track.tokens(100, 50, 20, 5);
  cli('session-lock.mjs', 'thread-one', 'claim', 'goals', '2026-12-22-a1b2c3d4');
  track.tokens(140, 80, 30, 6);
  const response = cli(script, 'thread-one', 'record-goals', '--run', goalsRun(state, '2026-12-22-a1b2c3d4'));
  assert.equal(response.status, 0);
  assert.equal(response.body.usage.total, 50);
  const [row] = readMetrics(join(state, 'goals.jsonl'));
  assert.equal(row.run, '2026-12-22-a1b2c3d4');
  assert.equal(row.runtime, 'codex');
  for (const other of ['metrics.jsonl', 'ideas.jsonl', 'flows.jsonl']) assert.equal(readMetrics(join(state, other)).length, 0);
});

test('record-goals never borrows another claim and rejects list.json', (t) => {
  const { cli, rollout, state } = runtime(t);
  rollout('thread-one').tokens(100, 50, 20, 5);
  cli('session-lock.mjs', 'thread-one', 'claim', 'flow-review', '2026-12-22-a1b2c3d4');
  assert.equal(cli(script, 'thread-one', 'record-goals', '--run', goalsRun(state, '2026-12-22-a1b2c3d4')).body.usage, null);
  writeFileSync(join(state, 'goals', 'list.json'), '{}');
  assert.equal(cli(script, 'thread-one', 'record-goals', '--run', 'goals/list.json').status, 1);
  assert.equal(cli(script, 'thread-one', 'record-goals', '--run', goalsRun(state, '2026-12-22-b1b2c3d4', { goals_total: 2 })).status, 1);
});

const measureScript = fileURLToPath(new URL('../plugins/blueprint/scripts/measure.mjs', import.meta.url));
function autopilotState(state, jobs) {
  mkdirSync(join(state, 'autopilot'), { recursive: true });
  const run = { run: '2026-12-22-a1b2c3d4', root: dirname(dirname(state)), base: 'main', night_branch: 'blueprint/night-x',
    worktree: '/tmp/wt', started_at: '2026-12-22T01:00:00Z', consecutive_failures: 0, host: 'codex',
    limit_waits: [{ at: 'a', until: 'b', minutes: 30 }, { at: 'c', until: 'd', minutes: 45 }], jobs };
  writeFileSync(join(state, 'autopilot', 'state.json'), JSON.stringify(run));
}
const job = (id, status, extra = {}) => ({ id, title: id, request: id, status, attempts: 1, ...extra });
const recordAutopilot = (project, ...argv) => spawnSync(process.execPath, [measureScript, 'record-autopilot', ...argv],
  { cwd: tmpdirOutside(), encoding: 'utf8' });
const tmpdirOutside = () => dirname(measureScript);

test('codex record-autopilot appends one row with counts and tokens', (t) => {
  const { project, state } = runtime(t);
  autopilotState(state, [job('a', 'done', { usage: { input_tokens: 100, output_tokens: 20 } }),
    job('b', 'needs_review', { usage: { input_tokens: 10, output_tokens: 5 } }), job('c', 'held', { reason: 'risk' })]);
  const r = recordAutopilot(project, '--root', project, '--run', 'autopilot/state.json', '--unmeasured');
  assert.equal(r.status, 0, r.stderr);
  const [row] = readMetrics(join(state, 'autopilot.jsonl'));
  assert.equal(row.runtime, 'codex');
  assert.equal(row.run, '2026-12-22-a1b2c3d4');
  assert.equal(row.jobs_total, 3);
  assert.deepEqual(row.counts, { done: 1, needs_review: 1, held: 1 });
  assert.equal(row.limit_waits, 2);
  assert.equal(row.limit_wait_minutes, 75);
  assert.equal(row.tokens, 135);
  assert.ok(row.recorded_at);
  assert.ok('plugin_sha' in row);
  assert.equal(readMetrics(join(state, 'metrics.jsonl')).length, 0);
  // absolute run path and no --unmeasured also work; no usage anywhere -> null tokens
  autopilotState(state, [job('a', 'done')]);
  const again = recordAutopilot(project, '--root', project, '--run', join(state, 'autopilot', 'state.json'));
  assert.equal(again.status, 0, again.stderr);
  assert.equal(readMetrics(join(state, 'autopilot.jsonl')).at(-1).tokens, null);
});

test('codex record-autopilot rejects another run path', (t) => {
  const { project, state } = runtime(t);
  autopilotState(state, [job('a', 'done')]);
  writeFileSync(join(state, 'autopilot', 'other.json'), '{}');
  for (const path of ['autopilot/other.json', join(state, 'autopilot', 'other.json'), '../x.json']) {
    const r = recordAutopilot(project, '--root', project, '--run', path);
    assert.notEqual(r.status, 0, path);
  }
  assert.equal(readMetrics(join(state, 'autopilot.jsonl')).length, 0);
});
