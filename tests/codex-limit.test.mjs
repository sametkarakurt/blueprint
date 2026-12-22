import { test } from 'node:test';
import assert from 'node:assert/strict';
import { modelRejected } from '../plugins/blueprint/scripts/lib/codex-limit.mjs';

test('modelRejected reads only codex error lines', () => {
  assert.equal(modelRejected('ERROR: {"error":{"code":"model_not_found"}}'), true);
  assert.equal(modelRejected('FAIL model_not_found.test.ts'), false);
});
