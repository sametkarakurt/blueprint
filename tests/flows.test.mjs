import { test } from 'node:test';
import assert from 'node:assert/strict';
import { flowRunFile, flowRunFormat, validateFlowRun, validateScenario } from '../plugins/blueprint/scripts/lib/flows.mjs';

const finding = (extra = {}) => ({ id: 'alerjiler-geri-veri-kaybi', level: 'akış', type: 'hata',
  step: 'Alerjiler → geri → Öğün tercihleri', title: 'Seçimler sıfırlanıyor', evidence: 'MealPrefs.tsx:41',
  severity: 3, effort: 1, on_screen: 'gerekmez', status: 'picked', ...extra });
const run = (extra = {}) => ({ run: 'r1', date: '2026-12-20T10:00:00Z', flow: 'beslenme',
  input: 'beslenme programı oluşturma', incremental: false, walked: false, screens: 5, agent_attempts: 0,
  findings: [finding()], ...extra });

test('the run path names one run file inside its flow folder', () => {
  assert.deepEqual([...flowRunFormat.exec('flows/beslenme/2026-12-20-a1b2.json')].slice(1), ['beslenme', '2026-12-20-a1b2']);
  for (const path of ['flows/beslenme/x', 'flows/../x.json', 'flows/x.json', 'ideas/r1.json', 'flows/beslenme/../x.json']) {
    assert.equal(flowRunFormat.exec(path), null, path);
  }
});

test('a valid run passes', () => {
  assert.doesNotThrow(() => validateFlowRun(run(), 'beslenme', 'r1'));
});

test('fixed and rejected findings do not count toward the 12-item short list', () => {
  const findings = [...Array.from({ length: 12 }, () => finding({ status: 'listed' })),
    ...Array.from({ length: 3 }, () => finding({ status: 'fixed' })),
    ...Array.from({ length: 3 }, () => finding({ status: 'rejected' }))];
  assert.doesNotThrow(() => validateFlowRun(run({ findings }), 'beslenme', 'r1'));
});

test('invalid runs are rejected', () => {
  const bad = [
    [run(), 'beslenme', 'r2'],
    [run(), 'odeme', 'r1'],
    [run({ screens: 0 }), 'beslenme', 'r1'],
    [run({ screens: 9 }), 'beslenme', 'r1'],
    [run({ incremental: 'no' }), 'beslenme', 'r1'],
    [run({ walked: 1 }), 'beslenme', 'r1'],
    [run({ agent_attempts: -1 }), 'beslenme', 'r1'],
    [run({ input: 7 }), 'beslenme', 'r1'],
    [run({ findings: 'none' }), 'beslenme', 'r1'],
    [run({ findings: Array.from({ length: 13 }, () => finding({ status: 'listed' })) }), 'beslenme', 'r1'],
    ...[{ level: 'sayfa' }, { type: 'öneri' }, { severity: 4 }, { effort: 0 }, { on_screen: 'belki' },
      { status: 'done' }, { title: '' }, { step: ' ' }, { evidence: '' }, { id: 'Büyük Harf' }]
      .map(extra => [run({ findings: [finding(extra)] }), 'beslenme', 'r1']),
  ];
  for (const [value, flow, slug] of bad) {
    assert.throws(() => validateFlowRun(value, flow, slug), undefined, JSON.stringify(value));
  }
});

const hashes = { 'web/app.js': 'a'.repeat(40) };
const results = [{ step: 'Liste', result: 'geçti', observed: '' }, { step: 'Kaydet', result: 'atlandı', observed: 'izin yok' }];

test('older runs without test fields stay valid', () => {
  assert.doesNotThrow(() => validateFlowRun(run(), 'beslenme', 'r1'));
});

test('a tested run needs a walk, results and file hashes', () => {
  assert.doesNotThrow(() => validateFlowRun(run({ walked: true, tested: true, scenario_results: results, file_hashes: hashes }), 'beslenme', 'r1'));
  assert.doesNotThrow(() => validateFlowRun(run({ parent_flow: 'beslenme-ana' }), 'beslenme', 'r1'));
  for (const extra of [
    { tested: true, walked: false, scenario_results: results, file_hashes: hashes },
    { tested: true, walked: true, scenario_results: [], file_hashes: hashes },
    { tested: true, walked: true, scenario_results: results, file_hashes: {} },
    { tested: true, walked: true, scenario_results: results, file_hashes: { 'a.js': 'xyz' } },
    { tested: true, walked: true, scenario_results: [{ step: 'Kaydet', result: 'kaldı', observed: '' }], file_hashes: hashes },
    { tested: true, walked: true, scenario_results: [{ step: 'Kaydet', result: 'olmadı', observed: 'x' }], file_hashes: hashes },
    { tested: 'yes' },
    { parent_flow: 'Büyük' },
  ]) assert.throws(() => validateFlowRun(run(extra), 'beslenme', 'r1'), undefined, JSON.stringify(extra));
});

test('a scenario lists typed steps with expectations', () => {
  const step = (extra = {}) => ({ step: 'Kaydet', action: 'Kaydet butonuna bas', input: 'seed: meals[0]',
    expected: 'Kayıt listede görünür', kind: 'irreversible', approved: true, ...extra });
  const scenario = (extra = {}) => ({ flow: 'beslenme', approved_at: '2026-12-22T10:00:00Z', data_source: 'server/seed.mjs', steps: [step()], ...extra });
  assert.doesNotThrow(() => validateScenario(scenario(), 'beslenme'));
  assert.doesNotThrow(() => validateScenario(scenario({ approved_at: null, steps: [step({ approved: false, input: '' })] }), 'beslenme'));
  for (const bad of [scenario({ flow: 'odeme' }), scenario({ steps: [] }), scenario({ data_source: '' }),
    scenario({ approved_at: 5 }), scenario({ steps: Array.from({ length: 31 }, () => step()) }),
    ...[{ kind: 'maybe' }, { expected: '' }, { action: ' ' }, { approved: 'yes' }, { input: 3 }].map(e => scenario({ steps: [step(e)] }))]) {
    assert.throws(() => validateScenario(bad, 'beslenme'), undefined, JSON.stringify(bad));
  }
  assert.ok(flowRunFile.test('2026-12-22-a1b2c3d4.json'));
  for (const name of ['map.json', 'scenario.json', 'r1.json']) assert.equal(flowRunFile.test(name), false, name);
});
