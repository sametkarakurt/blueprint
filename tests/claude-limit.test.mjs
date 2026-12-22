import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseEvents, detectClaudeLimit, backoffMinutes, sessionIdOf } from '../plugins/blueprint/scripts/lib/claude-limit.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const fx = (name) => parseEvents(readFileSync(join(here, 'fixtures', 'claude-limit', `${name}.jsonl`), 'utf8'));
const now = new Date('2026-12-22T10:00:00');

test('epoch reset time is read', () => {
  assert.equal(detectClaudeLimit(fx('epoch'), now).resetAt.getTime(), 1766412000 * 1000);
});
test('a 3pm reset is today at 15:00 local time', () => {
  const r = detectClaudeLimit(fx('resets-pm'), now).resetAt;
  assert.equal(r.getHours(), 15);
  assert.equal(r.getDate(), 22);
});
test('a reset hour already past is tomorrow', () => {
  const r = detectClaudeLimit(fx('resets-hhmm'), new Date('2026-12-22T16:00:00')).resetAt;
  assert.equal(r.getDate(), 23);
  assert.equal(r.getHours(), 15);
});
test('an unreadable limit message is still a limit', () => {
  assert.deepEqual(detectClaudeLimit(fx('unknown'), now), { limited: true, resetAt: null });
});
test('tool output mentioning a rate limit is not a limit', () => {
  assert.equal(detectClaudeLimit(fx('tool-output'), now).limited, false);
});
test('a successful run is not limited', () => {
  assert.deepEqual(detectClaudeLimit(fx('ok'), now), { limited: false, resetAt: null });
});
test('3:30pm style times are read', () => {
  const events = parseEvents('{"type":"result","is_error":true,"result":"You\'ve hit your limit · resets 3:30pm (Europe/Istanbul)"}');
  const r = detectClaudeLimit(events, now).resetAt;
  assert.equal(r.getHours(), 15);
  assert.equal(r.getMinutes(), 30);
});
test('12am and 12pm map to midnight and noon', () => {
  const at = (t) => detectClaudeLimit(parseEvents(JSON.stringify({ type: 'result', is_error: true, result: `usage limit reached, resets ${t}` })), now).resetAt;
  assert.equal(at('12pm').getHours(), 12);
  assert.equal(at('12am').getHours(), 0);
});
test('backoff doubles from 30 minutes up to 120', () => {
  assert.deepEqual([0, 1, 2, 5].map(backoffMinutes), [30, 60, 120, 120]);
});
test('session id comes from the first event that has one', () => {
  assert.equal(sessionIdOf(fx('ok')), 'sess-ok-1');
  assert.equal(sessionIdOf([]), null);
});
test('parseEvents skips broken lines', () => {
  assert.equal(fx('ok').length, 3);
});
