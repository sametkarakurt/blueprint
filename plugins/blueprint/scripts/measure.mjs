#!/usr/bin/env node
import { appendMetric, validateCounts } from './lib/metrics.mjs';
import { join } from 'node:path';
import {
  childUsage, isMain, tokenBreakdown as breakdown, readState, runCli, slugPattern, stateDirectory, threadId, threadUsage, usageSince,
} from './lib/state.mjs';
import { readClaim } from './session-lock.mjs';
import { readMetrics } from './review-stats.mjs';

const resultFormat = new RegExp(`^features/(${slugPattern})/result\\.json$`);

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
