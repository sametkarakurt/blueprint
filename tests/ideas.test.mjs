import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ideasRunFormat, validateRun } from '../plugins/blueprint/scripts/lib/ideas.mjs';

const idea = (extra = {}) => ({ title: 'Paylaşılabilir rapor', group: 'segment', impact: 3, effort: 2, status: 'picked', ...extra });
const run = (extra = {}) => ({ run: 'r1', date: '2026-12-20T10:00:00Z', focus: null, market_refreshed: false,
  agent_attempts: 0, ideas: [idea()], ...extra });

test('the run path names one run file inside ideas/', () => {
  assert.equal(ideasRunFormat.exec('ideas/2026-12-20-a1b2')?.[1], undefined);
  assert.equal(ideasRunFormat.exec('ideas/2026-12-20-a1b2.json')[1], '2026-12-20-a1b2');
  assert.equal(ideasRunFormat.exec('ideas/../x.json'), null);
  assert.equal(ideasRunFormat.exec('ideas/market.md'), null);
});

test('a valid run passes', () => {
  assert.doesNotThrow(() => validateRun(run(), 'r1'));
});

test('invalid runs are rejected', () => {
  const bad = [
    [run(), 'r2'],
    [run({ ideas: [idea({ group: 'premium' })] }), 'r1'],
    [run({ ideas: [idea({ impact: 4 })] }), 'r1'],
    [run({ ideas: [idea({ effort: 0 })] }), 'r1'],
    [run({ ideas: [idea({ status: 'done' })] }), 'r1'],
    [run({ ideas: [idea({ title: '' })] }), 'r1'],
    [run({ market_refreshed: 'yes' }), 'r1'],
    [run({ agent_attempts: -1 }), 'r1'],
    [run({ ideas: Array.from({ length: 9 }, () => idea()) }), 'r1'],
    [run({ ideas: 'none' }), 'r1'],
  ];
  for (const [value, slug] of bad) assert.throws(() => validateRun(value, slug), undefined, JSON.stringify(value));
});
