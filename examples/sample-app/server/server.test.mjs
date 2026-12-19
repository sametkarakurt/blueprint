import { test } from 'node:test';
import assert from 'node:assert/strict';
import { handle } from './server.mjs';

test('GET /api/meals lists meals', () => {
  const r = handle({ method: 'GET', url: '/api/meals' });
  assert.equal(r.status, 200);
  assert.equal(r.body.items.length, 2);
});
