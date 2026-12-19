import { closeSync, constants, fstatSync, readSync, writeSync } from 'node:fs';
import { openStateFile } from './state.mjs';

export function appendMetric(path, observation) {
  const journal = openStateFile(path, constants.O_APPEND | constants.O_CREAT | constants.O_RDWR);
  try {
    const { size, nlink } = fstatSync(journal);
    if (nlink !== 1) throw new Error('Blueprint metrics must not link to another file.');
    const lastByte = Buffer.alloc(1);
    if (size > 0) readSync(journal, lastByte, 0, 1, size - 1);
    // Keep a previously truncated line separate. O_APPEND lets parallel writers publish in one write.
    const prefix = size > 0 && lastByte[0] !== 10 ? '\n' : '';
    const row = Buffer.from(prefix + JSON.stringify(observation) + '\n');
    if (writeSync(journal, row) !== row.length) throw new Error('Incomplete Blueprint metrics write. Retry recording.');
  } finally { closeSync(journal); }
}

export function validateCounts(result) {
  const count = n => Number.isSafeInteger(n) && n >= 0;
  if ('agent_attempts' in result && !count(result.agent_attempts)) {
    throw new Error('Expected a nonnegative agent_attempts count.');
  }
  if (!('expected_red' in result)) return;
  const red = result.expected_red;
  if (!red || typeof red !== 'object' || Array.isArray(red)) throw new Error('Invalid expected_red.');
  for (const [area, n] of Object.entries(red)) {
    const failures = result.test_failures?.[area];
    if (!['frontend', 'backend'].includes(area) || !count(n) || !count(failures) || n > failures) {
      throw new Error('Each expected_red count must be a subset of test_failures.');
    }
  }
}

// Claude transcripts split new input into ordinary input and cache writes.
// A session total already includes all measured subagents.
export function claudeBreakdown(usage) {
  const parts = [usage?.main, ...Object.values(usage?.agents ?? {})];
  const count = n => Number.isSafeInteger(n) && n >= 0;
  if (!parts.every(p => p && [p.input, p.cacheRead, p.cacheWrite, p.output].every(count))) return null;
  const sum = key => parts.reduce((total, p) => total + p[key], 0);
  const cachedInput = sum('cacheRead');
  const cacheWrite = sum('cacheWrite');
  const uncachedInput = sum('input') + cacheWrite;
  const output = sum('output');
  const total = cachedInput + uncachedInput + output;
  if (!count(total) || total !== usage.total) return null;
  return { cachedInput, uncachedInput, cacheWrite, output, total };
}
