#!/usr/bin/env node
import { appendMetric, validateCounts } from './lib/metrics.mjs';
import { isAbsolute, join, relative, resolve, dirname } from 'node:path';
import { realpathSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { validateAutopilotState } from './lib/autopilot.mjs';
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

function pluginSha() {
  const dir = join(dirname(fileURLToPath(import.meta.url)), '..');
  const r = spawnSync('git', ['-C', dir, 'rev-parse', '--short', 'HEAD'], { encoding: 'utf8' });
  return r.status === 0 ? r.stdout.trim() : null;
}

// The Autopilot runner calls this with --root and no thread, so nothing is read from a session.
function recordAutopilot(args) {
  const options = new Map();
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--unmeasured' && !options.has(args[i])) continue;
    if (!['--root', '--run'].includes(args[i]) || !args[i + 1] || options.has(args[i])) throw new Error('Invalid measurement arguments.');
    options.set(args[i], args[++i]);
  }
  if (!options.has('--run')) throw new Error('Usage: measure.mjs record-autopilot --run autopilot/state.json');
  const project = resolve(options.get('--root') ?? process.cwd());
  const root = stateDirectory(project);
  const target = options.get('--run');
  const file = isAbsolute(target) ? relative(root, realpathSync(target)) : target;
  if (file !== 'autopilot/state.json') throw new Error('Expected autopilot/state.json.');
  const state = JSON.parse(readState(join(stateDirectory(project, ['autopilot']), 'state.json')));
  validateAutopilotState(state);
  const counts = {};
  for (const job of state.jobs) counts[job.status] = (counts[job.status] ?? 0) + 1;
  const used = state.jobs.map(j => j.usage).filter(u => u && typeof u === 'object');
  const tokens = used.length ? used.reduce((sum, u) => sum + u.input_tokens + u.output_tokens, 0) : null;
  const journal = join(root, 'autopilot.jsonl');
  appendMetric(journal, {
    run: state.run, night_branch: state.night_branch, jobs_total: state.jobs.length, counts, runtime: 'codex', tokens,
    limit_waits: state.limit_waits.length, limit_wait_minutes: state.limit_waits.reduce((sum, w) => sum + w.minutes, 0),
    recorded_at: new Date().toISOString(), plugin_sha: pluginSha(),
  });
  return { body: { recorded: journal, counts, tokens } };
}

async function main(args, root = process.cwd()) {
  const [command, option, target = '', ...extra] = args;
  if (command === 'record-autopilot') return recordAutopilot(args.slice(1));
  if (command === 'record-ideas' && option === '--run' && !extra.length) return recordIdeas(target, root);
  if (command === 'record-flow' && option === '--run' && !extra.length) return recordFlow(target, root);
  if (command === 'record-goals' && option === '--run' && !extra.length) return recordGoals(target, root);
  const slug = resultFormat.exec(target)?.[1];
  if (command !== 'record' || option !== '--result' || !slug || slug.length > 100 || extra.length) {
    throw new Error('Usage: measure.mjs record --result features/<slug>/result.json | record-ideas --run ideas/<run>.json | record-flow --run flows/<flow>/<run>.json | record-goals --run goals/<run>.json | record-autopilot --run autopilot/state.json');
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
