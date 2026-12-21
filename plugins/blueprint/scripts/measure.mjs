#!/usr/bin/env node
import { appendMetric, validateCounts } from './lib/metrics.mjs';
import { join } from 'node:path';
import {
  childUsage, isMain, tokenBreakdown as breakdown, readState, runCli, slugPattern, stateDirectory, threadId, threadUsage, usageSince,
} from './lib/state.mjs';
import { readClaim } from './session-lock.mjs';
import { readMetrics } from './review-stats.mjs';
import { ideasRunFormat, validateRun } from './lib/ideas.mjs';
import { flowRunFormat, validateFlowRun } from './lib/flows.mjs';
import { goalsRunFormat, validateGoalsRun } from './lib/goals.mjs';

const resultFormat = new RegExp(`^features/(${slugPattern})/result\\.json$`);

// Discover runs go to ideas.jsonl so Feature Review statistics stay feature-only.
async function recordIdeas(target, root) {
  const slug = ideasRunFormat.exec(target)?.[1];
  if (!slug || slug.length > 100) throw new Error('Usage: measure.mjs record-ideas --run ideas/<run>.json');
  const run = JSON.parse(readState(join(stateDirectory(root, ['ideas']), `${slug}.json`)));
  validateRun(run, slug);
  const sessionId = threadId();
  const claim = sessionId ? readClaim(root, sessionId) : null;
  const own = claim?.command === 'discover' && claim.slug === slug;
  const usage = own && claim.baseline ? usageSince(await threadUsage(sessionId), claim.baseline) : null;
  const tokenBreakdown = breakdown(usage);
  const agentUsage = own ? await childUsage(sessionId, claim.startedAt, run.agent_attempts) : null;
  const journal = join(stateDirectory(root), 'ideas.jsonl');
  appendMetric(journal, {
    ...run, session_id: sessionId, runtime: 'codex', recorded_at: new Date().toISOString(), usage, tokenBreakdown, agentUsage,
  });
  return { body: { recorded: journal, usage, tokenBreakdown, agentUsage } };
}

// Flow Review runs go to flows.jsonl, apart from feature metrics and Discover runs.
async function recordFlow(target, root) {
  const [, flow, slug] = flowRunFormat.exec(target) ?? [];
  if (!slug || flow.length > 100 || slug.length > 100) {
    throw new Error('Usage: measure.mjs record-flow --run flows/<flow>/<run>.json');
  }
  const run = JSON.parse(readState(join(stateDirectory(root, ['flows', flow]), `${slug}.json`)));
  validateFlowRun(run, flow, slug);
  const sessionId = threadId();
  const claim = sessionId ? readClaim(root, sessionId) : null;
  const own = claim?.command === 'flow-review' && claim.slug === slug;
  const usage = own && claim.baseline ? usageSince(await threadUsage(sessionId), claim.baseline) : null;
  const tokenBreakdown = breakdown(usage);
  const agentUsage = own ? await childUsage(sessionId, claim.startedAt, run.agent_attempts) : null;
  const journal = join(stateDirectory(root), 'flows.jsonl');
  appendMetric(journal, {
    ...run, session_id: sessionId, runtime: 'codex', recorded_at: new Date().toISOString(), usage, tokenBreakdown, agentUsage,
  });
  return { body: { recorded: journal, usage, tokenBreakdown, agentUsage } };
}

// Goals runs go to goals.jsonl; goals/list.json is never a run.
async function recordGoals(target, root) {
  const slug = goalsRunFormat.exec(target)?.[1];
  if (!slug) throw new Error('Usage: measure.mjs record-goals --run goals/<run>.json');
  const run = JSON.parse(readState(join(stateDirectory(root, ['goals']), `${slug}.json`)));
  validateGoalsRun(run, slug);
  const sessionId = threadId();
  const claim = sessionId ? readClaim(root, sessionId) : null;
  const own = claim?.command === 'goals' && claim.slug === slug;
  const usage = own && claim.baseline ? usageSince(await threadUsage(sessionId), claim.baseline) : null;
  const tokenBreakdown = breakdown(usage);
  const agentUsage = own ? await childUsage(sessionId, claim.startedAt, run.agent_attempts) : null;
  const journal = join(stateDirectory(root), 'goals.jsonl');
  appendMetric(journal, {
    ...run, session_id: sessionId, runtime: 'codex', recorded_at: new Date().toISOString(), usage, tokenBreakdown, agentUsage,
  });
  return { body: { recorded: journal, usage, tokenBreakdown, agentUsage } };
}

async function main(args, root = process.cwd()) {
  const [command, option, target = '', ...extra] = args;
  if (command === 'record-ideas' && option === '--run' && !extra.length) return recordIdeas(target, root);
  if (command === 'record-flow' && option === '--run' && !extra.length) return recordFlow(target, root);
  if (command === 'record-goals' && option === '--run' && !extra.length) return recordGoals(target, root);
  const slug = resultFormat.exec(target)?.[1];
  if (command !== 'record' || option !== '--result' || !slug || slug.length > 100 || extra.length) {
    throw new Error('Usage: measure.mjs record --result features/<slug>/result.json | record-ideas --run ideas/<run>.json | record-flow --run flows/<flow>/<run>.json | record-goals --run goals/<run>.json');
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
