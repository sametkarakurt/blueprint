import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { flowStatus, goalStatus, lastTestedRun, goalsRunFormat, statuses, validateGoalList, validateGoalsRun }
  from '../plugins/blueprint/scripts/lib/goals.mjs';

const script = fileURLToPath(new URL('../plugins/blueprint/scripts/goal-status.mjs', import.meta.url));
const H = 'a'.repeat(40);
const finding = (extra = {}) => ({ id: 'kaydet-hata', level: 'ekran', type: 'hata', step: 'Kaydet', title: 'Kayıt oluşmuyor',
  evidence: 'ekranda: hata mesajı', severity: 3, effort: 1, on_screen: 'doğrulandı', status: 'listed', ...extra });
const flowRun = (extra = {}) => ({ run: '2026-12-22-a1b2c3d4', date: '2026-12-22T10:00:00Z', flow: 'beslenme', input: 'beslenme',
  incremental: false, walked: true, screens: 3, agent_attempts: 1, findings: [], ...extra });
const tested = (results, extra = {}) => flowRun({ tested: true, scenario_results: results, file_hashes: { 'web/app.js': H }, ...extra });
const pass = { step: 'Liste', result: 'geçti', observed: '' };

test('statuses run from worst to best', () => {
  assert.deepEqual(statuses, ['hatalı', 'yarım', 'yok', 'var', 'geçti']);
});

test('a failed step beats everything', () => {
  const run = tested([pass, { step: 'Kaydet', result: 'kaldı', observed: 'hata' }]);
  assert.equal(flowStatus([run], { 'web/app.js': H }).status, 'hatalı');
});

test('an open hata finding gives hatalı even without a test', () => {
  assert.equal(flowStatus([flowRun({ findings: [finding()] })], {}).status, 'hatalı');
});

test('an open eksik finding gives yarım', () => {
  assert.equal(flowStatus([flowRun({ findings: [finding({ type: 'eksik' }), finding({ status: 'fixed' })] })], {}).status, 'yarım');
});

test('tested with skipped steps passes and lists them', () => {
  const run = tested([pass, { step: 'Ödeme', result: 'atlandı', observed: 'never' }]);
  assert.deepEqual(flowStatus([run], { 'web/app.js': H }), { status: 'geçti', skipped: ['Ödeme'], stale: false });
});

test('a changed hash after a pass drops to var', () => {
  assert.deepEqual(flowStatus([tested([pass])], { 'web/app.js': 'b'.repeat(40) }), { status: 'var', skipped: [], stale: true });
});

test('a deleted file counts as changed', () => {
  assert.equal(flowStatus([tested([pass])], { 'web/app.js': null }).stale, true);
});

test('only the latest run decides', () => {
  const old = tested([{ step: 'Kaydet', result: 'kaldı', observed: 'hata' }], { date: '2026-12-20T10:00:00Z' });
  assert.equal(flowStatus([old, tested([pass])], { 'web/app.js': H }).status, 'geçti');
});

test('a plain review after a pass keeps the pass and still sees changes', () => {
  const review = flowRun({ date: '2026-12-23T10:00:00Z', walked: false });
  assert.deepEqual(flowStatus([tested([pass]), review], { 'web/app.js': H }), { status: 'geçti', skipped: [], stale: false });
  assert.deepEqual(flowStatus([tested([pass]), review], { 'web/app.js': 'b'.repeat(40) }), { status: 'var', skipped: [], stale: true });
  assert.equal(lastTestedRun([tested([pass]), review]).date, '2026-12-22T10:00:00Z');
});

test('a failed test stays hatalı until a newer test passes', () => {
  const failed = tested([{ step: 'Kaydet', result: 'kaldı', observed: 'hata' }]);
  assert.equal(flowStatus([failed, flowRun({ date: '2026-12-23T10:00:00Z', walked: false })], { 'web/app.js': H }).status, 'hatalı');
});

test('an untested clean run or no run gives null', () => {
  assert.equal(flowStatus([flowRun({ walked: false })], {}).status, null);
  assert.equal(flowStatus([], {}).status, null);
});

const goal = (extra = {}) => ({ id: 'beslenme-programi', title: 'Beslenme programı oluşturma', source: 'kod',
  evidence: 'app/plans/page.tsx:1', priority: 3, status: 'var', flows: ['beslenme'], skipped: [], ...extra });

test('the worst sub-flow wins and skipped steps merge', () => {
  const r = goalStatus(goal(), [{ status: 'geçti', skipped: ['Ödeme'], stale: false }, { status: 'geçti', skipped: ['Sil'], stale: false }]);
  assert.deepEqual(r, { status: 'geçti', skipped: ['Ödeme', 'Sil'], stale: false });
  assert.equal(goalStatus(goal(), [{ status: 'geçti', skipped: [], stale: false }, { status: 'hatalı', skipped: [], stale: false }]).status, 'hatalı');
});

test('a stored pass keeps its skipped steps when no run is found', () => {
  assert.deepEqual(goalStatus(goal({ status: 'geçti', skipped: ['Ödeme'] }), [null]), { status: 'geçti', skipped: ['Ödeme'], stale: false });
  assert.deepEqual(goalStatus(goal({ status: 'geçti', skipped: ['Ödeme'], flows: [] }), []).skipped, ['Ödeme']);
  assert.deepEqual(goalStatus(goal({ status: 'geçti', skipped: ['Ödeme'], flows: ['a', 'b'] }), [null, null]).skipped, ['Ödeme']);
});

test('no runs fall back to the stored status', () => {
  assert.equal(goalStatus(goal({ status: 'yarım' }), [null]).status, 'yarım');
  assert.equal(goalStatus(goal({ status: 'yok', flows: [] }), []).status, 'yok');
  assert.equal(goalStatus(goal(), [{ status: 'var', skipped: [], stale: true }]).stale, true);
});

const list = (extra = {}) => ({ source: 'kod', doc: null, updated: '2026-12-22T10:00:00Z', file_hashes: { 'web/app.js': H },
  goals: [goal()], ...extra });

test('a goal list is validated', () => {
  assert.doesNotThrow(() => validateGoalList(list()));
  assert.doesNotThrow(() => validateGoalList(list({ source: 'doküman', doc: { path: 'docs/prd.md', hash: H } })));
  for (const bad of [
    list({ goals: Array.from({ length: 41 }, (_, i) => goal({ id: `g-${i}` })) }),
    list({ goals: [goal(), goal()] }),
    list({ source: 'doküman' }),
    list({ source: 'pazar' }),
    ...[{ id: 'Büyük' }, { source: 'web' }, { priority: 4 }, { status: 'bitti' }, { flows: ['A B'] }, { skipped: 'x' }, { title: '' }, { evidence: ' ' }]
      .map(extra => list({ goals: [goal(extra)] })),
  ]) assert.throws(() => validateGoalList(bad), undefined, JSON.stringify(bad));
});

const goalsRun = (extra = {}) => ({ run: '2026-12-22-a1b2c3d4', date: '2026-12-22T10:00:00Z', mode: 'ilk', source: 'kod', goals_total: 3,
  counts: { 'hatalı': 0, 'yarım': 1, yok: 1, var: 0, 'geçti': 1 },
  picked: [{ id: 'sifre-sifirlama', request: '/blueprint:feature Şifre sıfırlama akışı' }], agent_attempts: 0, ...extra });

test('a goals run is validated and list.json is never a run', () => {
  assert.doesNotThrow(() => validateGoalsRun(goalsRun(), '2026-12-22-a1b2c3d4'));
  assert.doesNotThrow(() => validateGoalsRun(goalsRun({ picked: [{ id: 'x', request: '$blueprint:flow-review x akış=x test' }] }), '2026-12-22-a1b2c3d4'));
  for (const bad of [goalsRun({ run: 'x' }), goalsRun({ mode: 'hızlı' }), goalsRun({ goals_total: 4 }),
    goalsRun({ counts: { 'yarım': 3 } }), goalsRun({ picked: [{ id: 'x', request: 'şunu yap' }] }), goalsRun({ agent_attempts: -1 })]) {
    assert.throws(() => validateGoalsRun(bad, '2026-12-22-a1b2c3d4'), undefined, JSON.stringify(bad));
  }
  assert.deepEqual(goalsRunFormat.exec('goals/2026-12-22-a1b2c3d4.json')?.[1], '2026-12-22-a1b2c3d4');
  for (const path of ['goals/list.json', 'goals/r1.json', 'goals/../x.json']) assert.equal(goalsRunFormat.exec(path), null, path);
});

function project() {
  const root = mkdtempSync(join(tmpdir(), 'goal-status-'));
  spawnSync('git', ['init', '-q', root]);
  mkdirSync(join(root, 'web'));
  writeFileSync(join(root, 'web/app.js'), 'export {};\n');
  const hash = spawnSync('git', ['-C', root, 'hash-object', '--', 'web/app.js'], { encoding: 'utf8' }).stdout.trim();
  const state = join(root, '.claude/blueprint');
  mkdirSync(join(state, 'goals'), { recursive: true });
  mkdirSync(join(state, 'flows/beslenme'), { recursive: true });
  mkdirSync(join(state, 'flows/odeme'), { recursive: true });
  writeFileSync(join(state, 'goals/list.json'), JSON.stringify(list({ goals: [
    goal({ flows: ['beslenme'] }), goal({ id: 'odeme', title: 'Ödeme', flows: ['odeme'], status: 'yarım' })] })));
  writeFileSync(join(state, 'flows/beslenme/map.json'), '{"steps":[]}');
  writeFileSync(join(state, 'flows/beslenme/scenario.json'), '{}');
  writeFileSync(join(state, 'flows/beslenme/2026-12-22-a1b2c3d4.json'), JSON.stringify(
    tested([pass, { step: 'Ödeme', result: 'atlandı', observed: 'never' }], { file_hashes: { 'web/app.js': hash } })));
  writeFileSync(join(state, 'flows/odeme/2026-12-22-b1b2c3d4.json'), '{');
  return root;
}
const status = (...args) => spawnSync(process.execPath, [script, ...args], { encoding: 'utf8' });

test('goal-status prints one line per goal and the completion count', () => {
  const root = project();
  const r = status('--root', root, '--state', '.claude/blueprint');
  assert.equal(r.status, 0, r.stderr);
  const out = r.stdout.trim().split('\n');
  assert.equal(out[0], 'beslenme-programi · geçti (1 adım atlandı: Ödeme)');
  assert.equal(out.at(-1), 'Tamamlanma: 1/2 geçti');
});

test('map and scenario files are not taken for runs', () => {
  const r = status('--root', project(), '--state', '.claude/blueprint');
  assert.doesNotMatch(r.stdout, /map\.json|scenario\.json/);
});

test('a broken run file falls back to the stored status', () => {
  const r = status('--root', project(), '--state', '.claude/blueprint');
  assert.match(r.stdout, /^odeme · yarım · okunamadı: flows\/odeme\/2026-12-22-b1b2c3d4\.json$/m);
});

test('a changed file after a pass is flagged for a new test', () => {
  const root = project();
  writeFileSync(join(root, 'web/app.js'), 'export const x = 1;\n');
  const r = status('--root', root, '--state', '.claude/blueprint');
  assert.match(r.stdout, /^beslenme-programi · var · değişti, yeniden test edilmeli$/m);
});

test('goal-status fails without a goal list or with an unknown state folder', () => {
  const root = mkdtempSync(join(tmpdir(), 'goal-status-'));
  assert.equal(status('--root', root, '--state', '.claude/blueprint').status, 1);
  assert.equal(status('--root', project(), '--state', 'elsewhere').status, 1);
});

test('sub-flows split off with parent_flow count for their goal', () => {
  const root = mkdtempSync(join(tmpdir(), 'goal-status-'));
  spawnSync('git', ['init', '-q', root]);
  mkdirSync(join(root, 'web'));
  writeFileSync(join(root, 'web/app.js'), 'export {};\n');
  const hash = spawnSync('git', ['-C', root, 'hash-object', '--', 'web/app.js'], { encoding: 'utf8' }).stdout.trim();
  const state = join(root, '.claude/blueprint');
  mkdirSync(join(state, 'goals'), { recursive: true });
  writeFileSync(join(state, 'goals/list.json'), JSON.stringify(list({ goals: [goal({ id: 'kayit', flows: ['kayit'], status: 'var' })] })));
  const sub = (slug, run, parent = 'kayit') => {
    mkdirSync(join(state, 'flows', slug), { recursive: true });
    writeFileSync(join(state, 'flows', slug, '2026-12-22-a1b2c3d4.json'), JSON.stringify({ ...run, flow: slug, ...(parent && { parent_flow: parent }) }));
  };
  sub('kayit-1', tested([pass], { file_hashes: { 'web/app.js': hash } }));
  sub('kayit-2', tested([pass], { file_hashes: { 'web/app.js': hash } }));
  sub('baska', flowRun({ findings: [finding()] }), null);
  let r = status('--root', root, '--state', '.claude/blueprint');
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^kayit · geçti · alt akışlar: kayit-1, kayit-2$/m);
  sub('kayit-2', flowRun({ findings: [finding()] }));
  r = status('--root', root, '--state', '.claude/blueprint');
  assert.match(r.stdout, /^kayit · hatalı · alt akışlar: kayit-1, kayit-2$/m);
});
