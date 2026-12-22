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

test('Claude reports individual samples, deduplicates follow-ups and compares by size', () => {
  const bp = join(cwd, '.claude/blueprint');
  mkdirSync(join(bp, 'features/x'), {recursive:true});
  writeFileSync(join(bp,'current-session.json'),JSON.stringify({session_id:'S',transcript_path:join(fx,'main.jsonl')}));
  writeFileSync(join(bp,'features/x/result.json'), JSON.stringify({slug:'x',size:'medium',agent_attempts:4,
    writers:{frontend:'claude'},test_failures:{frontend:2},expected_red:{frontend:1}}));
  const record = () => JSON.parse(cli('record','--result','features/x/result.json').stdout);
  const data = record();
  assert.equal(data.agentUsage.length, 4);
  assert.equal(data.agentUsage.filter(x => x.role === 'blueprint:scout').length, 2);
  assert.equal(data.tokenBreakdown.total,4233);
  assert.equal(data.tokenBreakdown.cachedInput,3901);
  assert.equal(data.tokenBreakdown.uncachedInput,198);
  assert.equal(data.tokenBreakdown.cacheWrite,171);
  assert.equal(data.tokenBreakdown.output,134);
  assert.equal(record().count,1);
  const report = spawnSync(process.execPath,[join(root,'scripts/review-stats.mjs'),'--since','2000-01-01T00:00:00Z'],{cwd,encoding:'utf8'});
  const after = JSON.parse(report.stdout).comparison.after.medium;
  assert.equal(after.count,1);
  assert.equal(after.agentSamples,4);
  assert.equal(after.tokens.avgCachedInput,3901);
  assert.equal(after.failures['frontend:claude'].unexpected,1);
});

test('missing, unrelated and invalid Claude measurements never become zero-token features', () => {
  const bp = join(cwd,'.claude/blueprint');
  mkdirSync(join(bp,'features/x'),{recursive:true});
  const result = join(bp,'features/x/result.json');
  writeFileSync(result,JSON.stringify({slug:'x',agent_attempts:0,tokenBreakdown:{total:999}}));
  writeFileSync(join(bp,'current-session.json'),JSON.stringify({session_id:'old',transcript_path:join(fx,'main.jsonl')}));
  const record = () => cli('record','--result','features/x/result.json','--session','new');
  assert.equal(JSON.parse(record().stdout).tokenBreakdown,null);
  const row = JSON.parse(readFileSync(join(bp,'metrics.jsonl'),'utf8'));
  assert.equal(row.usage,null);
  assert.equal(row.session_id,'new');
  writeFileSync(result,JSON.stringify({slug:'x',expected_red:{frontend:2},test_failures:{frontend:1}}));
  assert.equal(record().status,1);
  assert.equal(cli('record','--result','../x.json').status,1);
});

test('unavailable session ID never borrows usage or merges two independent observations', () => {
  const bp = join(cwd,'.claude/blueprint');
  mkdirSync(join(bp,'features/x'),{recursive:true});
  writeFileSync(join(bp,'current-session.json'),JSON.stringify({session_id:'old',transcript_path:join(fx,'main.jsonl')}));
  writeFileSync(join(bp,'features/x/result.json'),JSON.stringify({slug:'x',size:'small'}));
  const record = () => JSON.parse(cli('record','--result','features/x/result.json','--unmeasured').stdout);
  assert.equal(record().tokenBreakdown,null);
  assert.equal(record().count,2);
});

const ideasRun = (bp, extra = {}) => {
  mkdirSync(join(bp, 'ideas'), { recursive: true });
  writeFileSync(join(bp, 'ideas/r1.json'), JSON.stringify({ run: 'r1', date: '2026-12-20T10:00:00Z', focus: null,
    market_refreshed: true, agent_attempts: 1,
    ideas: [{ title: 'Takım alanı', group: 'segment', impact: 3, effort: 2, status: 'picked' }], ...extra }));
};
const discoverSession = (bp, command = 'discover') => {
  writeFileSync(join(bp, 'current-session.json'),
    JSON.stringify({ command, session_id: 'S', transcript_path: join(fx, 'main.jsonl') }));
};

test('record-ideas journals a measured discover run apart from feature metrics', () => {
  const bp = join(cwd, '.claude/blueprint');
  ideasRun(bp);
  discoverSession(bp);
  const r = cli('record-ideas', '--run', 'ideas/r1.json');
  assert.equal(r.status, 0, r.stderr);
  const body = JSON.parse(r.stdout);
  assert.equal(body.tokenBreakdown.total, 4233);
  const [row] = readFileSync(join(bp, 'ideas.jsonl'), 'utf8').trim().split('\n').map(line => JSON.parse(line));
  assert.equal(row.run, 'r1');
  assert.equal(row.runtime, 'claude');
  assert.equal(row.usage.total, 4233);
  assert.equal(row.ideas[0].status, 'picked');
  assert.throws(() => readFileSync(join(bp, 'metrics.jsonl')), /ENOENT/);
});

test('record-ideas never borrows a feature session and rejects invalid runs', () => {
  const bp = join(cwd, '.claude/blueprint');
  ideasRun(bp);
  discoverSession(bp, 'feature');
  assert.equal(JSON.parse(cli('record-ideas', '--run', 'ideas/r1.json').stdout).tokenBreakdown, null);
  ideasRun(bp, { ideas: [{ title: 'x', group: 'premium', impact: 1, effort: 1, status: 'listed' }] });
  assert.equal(cli('record-ideas', '--run', 'ideas/r1.json').status, 1);
  assert.equal(cli('record-ideas', '--run', 'features/x/result.json').status, 1);
  assert.equal(readFileSync(join(bp, 'ideas.jsonl'), 'utf8').trim().split('\n').length, 1);
});

const flowRun = (bp, extra = {}) => {
  mkdirSync(join(bp, 'flows/beslenme'), { recursive: true });
  writeFileSync(join(bp, 'flows/beslenme/r1.json'), JSON.stringify({ run: 'r1', date: '2026-12-20T10:00:00Z',
    flow: 'beslenme', input: 'beslenme programı oluşturma', incremental: false, walked: true, screens: 5, agent_attempts: 1,
    findings: [{ id: 'alerjiler-geri', level: 'akış', type: 'hata', step: 'Alerjiler → geri', title: 'Seçimler sıfırlanıyor',
      evidence: 'MealPrefs.tsx:41', severity: 3, effort: 1, on_screen: 'doğrulandı', status: 'picked' }], ...extra }));
};

test('record-flow journals a measured flow review, walker included, apart from other journals', () => {
  const bp = join(cwd, '.claude/blueprint');
  flowRun(bp);
  discoverSession(bp, 'flow-review');
  const r = cli('record-flow', '--run', 'flows/beslenme/r1.json');
  assert.equal(r.status, 0, r.stderr);
  const body = JSON.parse(r.stdout);
  assert.equal(body.tokenBreakdown.total, 4233);
  assert.ok(body.agentUsage.length > 0);
  const [row] = readFileSync(join(bp, 'flows.jsonl'), 'utf8').trim().split('\n').map(line => JSON.parse(line));
  assert.equal(row.run, 'r1');
  assert.equal(row.flow, 'beslenme');
  assert.equal(row.runtime, 'claude');
  assert.throws(() => readFileSync(join(bp, 'metrics.jsonl')), /ENOENT/);
  assert.throws(() => readFileSync(join(bp, 'ideas.jsonl')), /ENOENT/);
});

test('record-flow never borrows another command session and rejects invalid runs', () => {
  const bp = join(cwd, '.claude/blueprint');
  flowRun(bp);
  for (const command of ['feature', 'discover']) {
    discoverSession(bp, command);
    assert.equal(JSON.parse(cli('record-flow', '--run', 'flows/beslenme/r1.json').stdout).tokenBreakdown, null);
  }
  flowRun(bp, { screens: 9 });
  assert.equal(cli('record-flow', '--run', 'flows/beslenme/r1.json').status, 1);
  assert.equal(cli('record-flow', '--run', 'features/x/result.json').status, 1);
  assert.equal(readFileSync(join(bp, 'flows.jsonl'), 'utf8').trim().split('\n').length, 2);
});

const goalsRun = (bp, extra = {}) => {
  mkdirSync(join(bp, 'goals'), { recursive: true });
  writeFileSync(join(bp, 'goals/2026-12-22-a1b2c3d4.json'), JSON.stringify({ run: '2026-12-22-a1b2c3d4', date: '2026-12-22T10:00:00Z', mode: 'ilk',
    source: 'kod', goals_total: 1, counts: { 'hatalı': 0, 'yarım': 0, yok: 1, var: 0, 'geçti': 0 },
    picked: [{ id: 'sifre-sifirlama', request: '/blueprint:feature Şifre sıfırlama' }], agent_attempts: 0, ...extra }));
};

test('record-goals journals a measured goals run apart from other journals', () => {
  const bp = join(cwd, '.claude/blueprint');
  goalsRun(bp);
  discoverSession(bp, 'goals');
  const r = cli('record-goals', '--run', 'goals/2026-12-22-a1b2c3d4.json');
  assert.equal(r.status, 0, r.stderr);
  assert.equal(JSON.parse(r.stdout).tokenBreakdown.total, 4233);
  const [row] = readFileSync(join(bp, 'goals.jsonl'), 'utf8').trim().split('\n').map(line => JSON.parse(line));
  assert.equal(row.run, '2026-12-22-a1b2c3d4');
  assert.equal(row.runtime, 'claude');
  for (const other of ['metrics.jsonl', 'ideas.jsonl', 'flows.jsonl']) assert.throws(() => readFileSync(join(bp, other)), /ENOENT/);
});

test('record-goals never borrows another command session and rejects list.json', () => {
  const bp = join(cwd, '.claude/blueprint');
  goalsRun(bp);
  discoverSession(bp, 'flow-review');
  assert.equal(JSON.parse(cli('record-goals', '--run', 'goals/2026-12-22-a1b2c3d4.json').stdout).tokenBreakdown, null);
  writeFileSync(join(bp, 'goals/list.json'), '{}');
  assert.equal(cli('record-goals', '--run', 'goals/list.json').status, 1);
});

const autopilotState = (bp, extra = {}) => {
  mkdirSync(join(bp, 'autopilot'), { recursive: true });
  const state = JSON.parse(readFileSync(join(root, 'plugins/blueprint/templates/autopilot-state.example.json'), 'utf8'));
  writeFileSync(join(bp, 'autopilot/state.json'), JSON.stringify({ ...state, ...extra }));
};

test('record-autopilot appends one summary row to autopilot.jsonl only', () => {
  const bp = join(cwd, '.claude/blueprint');
  autopilotState(bp);
  const r = cli('record-autopilot', '--run', 'autopilot/state.json', '--unmeasured');
  assert.equal(r.status, 0, r.stderr);
  const rows = readFileSync(join(bp, 'autopilot.jsonl'), 'utf8').trim().split('\n').map(line => JSON.parse(line));
  assert.equal(rows.length, 1);
  const [row] = rows;
  assert.equal(row.run, 'autopilot-2026-12-22');
  assert.equal(row.night_branch, 'blueprint/autopilot-2026-12-22');
  assert.equal(row.jobs_total, 5);
  assert.deepEqual(row.counts, { done: 1, needs_review: 1, waiting_limit: 1, queued: 1, held: 1 });
  assert.equal(row.limit_waits, 1);
  assert.equal(row.limit_wait_minutes, 112);
  assert.ok(row.recorded_at);
  assert.ok('plugin_sha' in row);
  for (const other of ['metrics.jsonl', 'ideas.jsonl', 'flows.jsonl', 'goals.jsonl']) assert.throws(() => readFileSync(join(bp, other)), /ENOENT/);
});

test('record-autopilot rejects an invalid state', () => {
  const bp = join(cwd, '.claude/blueprint');
  autopilotState(bp);
  const state = JSON.parse(readFileSync(join(bp, 'autopilot/state.json'), 'utf8'));
  state.jobs[0].status = 'bitti';
  writeFileSync(join(bp, 'autopilot/state.json'), JSON.stringify(state));
  assert.equal(cli('record-autopilot', '--run', 'autopilot/state.json', '--unmeasured').status, 1);
  assert.throws(() => readFileSync(join(bp, 'autopilot.jsonl')), /ENOENT/);
});
