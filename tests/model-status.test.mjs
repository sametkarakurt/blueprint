import { test } from 'node:test';
import assert from 'node:assert/strict';
import { appendFileSync, existsSync } from 'node:fs';
import { runtime } from './fixtures/runtime.mjs';

function turn(path, payload) {
  appendFileSync(path, JSON.stringify({ type: 'turn_context', payload }) + '\n');
}

test('reads model and effort from the latest turn of the current thread without creating project state', (t) => {
  const { cli, rollout, state } = runtime(t);
  const { path } = rollout('thread-one');
  turn(path, { turn_id: 'turn-1', model: 'gpt-6-luna', effort: 'high' });
  turn(path, { turn_id: 'turn-2', model: 'gpt-6-luna', effort: 'low' });
  turn(rollout('thread-two').path, { turn_id: 'turn-3', model: 'gpt-6.3-astra', effort: 'max' });
  assert.deepEqual(cli('model-status.mjs', 'thread-one'), {
    status: 0, body: { threadId: 'thread-one', turnId: 'turn-2', model: 'gpt-6-luna', effort: 'low' },
  });
  assert.equal(existsSync(state), false);
});

test('missing turn settings, missing thread, and mismatched thread metadata stay unknown', (t) => {
  const { cli, rollout } = runtime(t);
  const { path } = rollout('thread-one');
  turn(path, { turn_id: 'turn-1', model: 'gpt-6-luna', effort: 'high' });
  turn(path, { turn_id: 'turn-2', model: 'gpt-6-luna' });
  assert.deepEqual(cli('model-status.mjs', 'thread-one').body, {
    threadId: 'thread-one', turnId: 'turn-2', model: 'gpt-6-luna', effort: null,
  });
  turn(rollout('thread-two', { metaId: 'different-thread' }).path, { turn_id: 'turn-3', model: 'gpt-6-luna', effort: 'low' });
  assert.deepEqual(cli('model-status.mjs', 'thread-two').body, {
    threadId: 'thread-two', turnId: null, model: null, effort: null,
  });
  assert.deepEqual(cli('model-status.mjs', '').body, {
    threadId: null, turnId: null, model: null, effort: null,
  });
});
