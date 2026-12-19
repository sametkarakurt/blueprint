import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { detectLimit, markLimited, isAvailable, readStatus, DEFAULT_BACKOFF_MINUTES } from '../scripts/lib/codex-status.mjs';

const now = new Date(2026, 11, 19, 12, 0, 0); // local time
let home;
beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), 'bp-home-'));
  process.env.BLUEPRINT_HOME = home;
});

test('default backoff is 60 minutes', () => {
  assert.equal(DEFAULT_BACKOFF_MINUTES, 60);
});

test('detectLimit parses "try again in N hours"', () => {
  const r = detectLimit("You've hit your usage limit. Try again in 2 hours.", now);
  assert.equal(r.limited, true);
  assert.equal(r.resetAt.getTime(), now.getTime() + 2 * 3600000);
});

test('detectLimit parses "try again at 11:30 PM" as later today', () => {
  const r = detectLimit("You've hit your usage limit for Plus. Upgrade to Pro or try again at 11:30 PM.", now);
  assert.equal(r.limited, true);
  assert.equal(r.resetAt.getTime(), new Date(2026, 11, 19, 23, 30).getTime());
});

test('detectLimit rolls a past clock time to tomorrow', () => {
  const r = detectLimit('usage limit reached, try again at 9:15 AM', now);
  assert.equal(r.resetAt.getTime(), new Date(2026, 11, 20, 9, 15).getTime());
});

test('detectLimit flags 429 without a reset time', () => {
  const r = detectLimit('ERROR: 429 Too Many Requests', now);
  assert.equal(r.limited, true);
  assert.equal(r.resetAt, null);
});

test('detectLimit ignores ordinary failures', () => {
  assert.equal(detectLimit('compile error in foo.ts', now).limited, false);
});

test('markLimited without reset uses the default backoff', () => {
  markLimited(now, null);
  assert.equal(isAvailable(new Date(now.getTime() + 59 * 60000)), false);
  assert.equal(isAvailable(new Date(now.getTime() + 61 * 60000)), true);
});

test('a corrupt status file means available', () => {
  writeFileSync(join(home, 'codex-status.json'), 'nope');
  assert.equal(isAvailable(now), true);
  assert.deepEqual(readStatus(), { limitedUntil: null });
});
