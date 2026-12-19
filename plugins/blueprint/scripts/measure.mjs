#!/usr/bin/env node
import { closeSync, constants, fstatSync, readSync, writeSync } from 'node:fs';
import { join } from 'node:path';
import {
  childUsage, isMain, openStateFile, tokenBreakdown as breakdown, readState, runCli, slugPattern, stateDirectory, threadId, threadUsage, usageSince,
} from './lib/state.mjs';
import { readClaim } from './session-lock.mjs';
import { readMetrics } from './review-stats.mjs';

const resultFormat = new RegExp(`^features/(${slugPattern})/result\\.json$`);

function appendMetric(path, observation) {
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

function validateCounts(result) {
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

async function main(args, root = process.cwd()) {
  const [command, option, target = '', ...extra] = args;
  const slug = resultFormat.exec(target)?.[1];
  if (command !== 'record' || option !== '--result' || !slug || slug.length > 100 || extra.length) {
    throw new Error('Usage: measure.mjs record --result features/<slug>/result.json');
  }

  const dir = stateDirectory(root, ['features', slug]);
  const result = JSON.parse(readState(join(dir, 'result.json')));
  if (result?.slug !== slug) throw new Error('Result slug must match the feature directory.');
  validateCounts(result);
  const sessionId = threadId();
  const claim = sessionId ? readClaim(root, sessionId) : null;
  const usage = claim?.command === 'feature' && claim.slug === slug && claim.baseline
    ? usageSince(await threadUsage(sessionId), claim.baseline)
    : null;

  const tokenBreakdown = breakdown(usage);
  const agentUsage = claim?.command === 'feature' && claim.slug === slug
    ? await childUsage(sessionId, claim.startedAt, result.agent_attempts) : null;
  const journal = join(stateDirectory(root), 'metrics.jsonl');
  appendMetric(journal, {
    ...result, session_id: sessionId, runtime: 'codex', recorded_at: new Date().toISOString(), usage, tokenBreakdown, agentUsage,
  });
  return { body: { recorded: journal, usage, tokenBreakdown, agentUsage, count: readMetrics(journal).length } };
}

if (isMain(import.meta.url)) await runCli(() => main(process.argv.slice(2)));
