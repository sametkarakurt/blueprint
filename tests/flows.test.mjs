import { test } from 'node:test';
import assert from 'node:assert/strict';
import { flowRunFormat, validateFlowRun } from '../plugins/blueprint/scripts/lib/flows.mjs';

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
