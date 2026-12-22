#!/usr/bin/env node
// Claude Code transcript adapter. Keep native totals separate from Codex thread deltas.
import { readdirSync, realpathSync } from 'node:fs';
import { join, dirname, resolve, isAbsolute, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { blueprintHome, readJson } from './lib/state.mjs';
import { appendMetric, claudeBreakdown, validateCounts } from '../plugins/blueprint/scripts/lib/metrics.mjs';
import { isMain, readState, runCli, slugPattern, stateDirectory } from '../plugins/blueprint/scripts/lib/state.mjs';
import { readMetrics } from '../plugins/blueprint/scripts/review-stats.mjs';
import { ideasRunFormat, validateRun } from '../plugins/blueprint/scripts/lib/ideas.mjs';
import { flowRunFormat, validateFlowRun } from '../plugins/blueprint/scripts/lib/flows.mjs';
import { goalsRunFormat, validateGoalsRun } from '../plugins/blueprint/scripts/lib/goals.mjs';
import { validateAutopilotState } from '../plugins/blueprint/scripts/lib/autopilot.mjs';

const empty = () => ({ input: 0, cacheWrite: 0, cacheRead: 0, output: 0, total: 0, byModel: {} });
const count = n => Number.isSafeInteger(n) && n >= 0;
const format = new RegExp(`^features/(${slugPattern})/result\\.json$`);

function combine(a, b) {
  const models = new Set([...Object.keys(a.byModel), ...Object.keys(b.byModel)]);
  return {
    input: a.input + b.input, cacheWrite: a.cacheWrite + b.cacheWrite,
    cacheRead: a.cacheRead + b.cacheRead, output: a.output + b.output, total: a.total + b.total,
    byModel: Object.fromEntries([...models].map(m => [m, (a.byModel[m] ?? 0) + (b.byModel[m] ?? 0)])),
  };
}

function readLog(path, start) {
  let text;
  try { text = readState(path); }
  catch (error) {
    if (['ENOENT','EACCES','EPERM','ELOOP'].includes(error.code)) return null;
    throw error;
  }
  const seen = new Set();
  let sum = null;
  for (const line of text.split('\n')) {
    if (!line.includes('"usage"')) continue;
    let row;
    try { row = JSON.parse(line); } catch { continue; }
    if (row?.type !== 'assistant' || (start !== undefined && !(Date.parse(row.timestamp) >= start))) continue;
    const msg = row.message;
    const u = msg?.usage;
    if (!u) continue;
    const { input_tokens: input, output_tokens: output,
      cache_creation_input_tokens: cacheWrite = 0, cache_read_input_tokens: cacheRead = 0 } = u;
    if (![input, output, cacheWrite, cacheRead].every(count)) continue;
    // Split content blocks repeat a request's usage.
    const key = JSON.stringify([msg.id, row.requestId]);
    if (msg.id && seen.has(key)) continue;
    if (msg.id) seen.add(key);
    const total = input + output + cacheWrite + cacheRead;
    const model = typeof msg.model === 'string' && /^[a-zA-Z0-9_.:-]{1,128}$/.test(msg.model) ? msg.model : 'unknown';
    sum = combine(sum ?? empty(), { input, output, cacheWrite, cacheRead, total, byModel: { [model]: total } });
  }
  return sum;
}

export function sumUsage(path) {
  return readLog(path) ?? empty();
}

export function sessionUsage(path, start) {
  const main = readLog(path, start);
  if (!main) return null;
  const dir = join(path.replace(/\.jsonl$/, ''), 'subagents');
  let files;
  try { files = readdirSync(dir).filter(f => /^agent-[\w-]+\.jsonl$/.test(f)).sort(); }
  catch (error) {
    if (!['ENOENT','EACCES','EPERM'].includes(error.code)) throw error;
    files = [];
  }
  const roles = new Map();
  const samples = [];
  for (const file of files) {
    const data = readLog(join(dir,file), start);
    if (!data) continue;
    const base = file.slice(0,-6);
    const type = readJson(join(dir, base + '.meta.json'), null)?.agentType;
    const role = typeof type === 'string' && /^[\w:-]{1,80}$/.test(type) ? type : base;
    roles.set(role, combine(roles.get(role) ?? empty(), data));
    samples.push({ role: role === base ? 'subagent' : role, ...claudeBreakdown({main:data,total:data.total}) });
  }
  const total = samples.reduce((sum, sample) => sum + sample.total, main.total);
  return {main, agents: roles.size ? Object.fromEntries(roles) : null, total, samples};
}

function currentSession(cwd, id) {
  if (id) {
    if (!/^[\w-]{1,128}$/.test(id)) throw new Error('Invalid Claude session ID.');
    const marker = readJson(join(blueprintHome(), 'sessions', id + '.json'), null);
    if (marker?.session_id === id && marker.cwd && realpathSync(marker.cwd) === realpathSync(cwd) && ['feature', 'discover', 'flow-review', 'goals'].includes(marker.command)) return marker;
    return {session_id:id};
  }
  // Compatibility for invocations from older commands.
  return readJson(join(cwd, '.claude', 'blueprint', 'current-session.json'), null);
}

function pluginSha() {
  const root = join(dirname(fileURLToPath(import.meta.url)), '..');
  const r = spawnSync('git', ['-C', root, 'rev-parse', '--short', 'HEAD'], { encoding: 'utf8' });
  return r.status === 0 ? r.stdout.trim() : null;
}

function record(cwd, target, session, measured) {
  const root = stateDirectory(cwd, [], false, 'claude');
  const file = isAbsolute(target) ? relative(root, realpathSync(target)) : target;
  const slug = format.exec(file)?.[1];
  if (!slug || slug.length > 100) throw new Error('Expected features/<slug>/result.json.');
  const dir = stateDirectory(cwd,['features',slug],false,'claude');
  const result = JSON.parse(readState(join(dir,'result.json')));
  if (result?.slug !== slug) throw new Error('Result slug does not match its directory.');
  validateCounts(result);
  const { samples = [], ...counters } = measured ?? {};
  const usage = measured ? counters : null;
  const tokenBreakdown = usage ? claudeBreakdown(usage) : null;
  const agentUsage = samples.length ? samples : result.agent_attempts === 0 ? [] : null;
  const metrics = join(root,'metrics.jsonl');
  appendMetric(metrics, { ...result, session_id: session?.session_id ?? null, runtime: 'claude',
    recorded_at: new Date().toISOString(), plugin_sha: pluginSha(), usage, tokenBreakdown, agentUsage });
  return { recorded: metrics, count:readMetrics(metrics).length, tokenBreakdown, agentUsage,
    main:usage ? claudeBreakdown({main:usage.main,total:usage.main.total}) : null };
}

function recordIdeas(cwd, target, session, measured) {
  const root = stateDirectory(cwd, [], false, 'claude');
  const file = isAbsolute(target) ? relative(root, realpathSync(target)) : target;
  const slug = ideasRunFormat.exec(file)?.[1];
  if (!slug || slug.length > 100) throw new Error('Expected ideas/<run>.json.');
  const run = JSON.parse(readState(join(stateDirectory(cwd, ['ideas'], false, 'claude'), slug + '.json')));
  validateRun(run, slug);
  // Only a discover session's window belongs to this run.
  const own = session?.command === 'discover' ? measured : null;
  const { samples = [], ...counters } = own ?? {};
  const usage = own ? counters : null;
  const tokenBreakdown = usage ? claudeBreakdown(usage) : null;
  const agentUsage = samples.length ? samples : run.agent_attempts === 0 ? [] : null;
  const journal = join(root, 'ideas.jsonl');
  appendMetric(journal, { ...run, session_id: session?.session_id ?? null, runtime: 'claude',
    recorded_at: new Date().toISOString(), plugin_sha: pluginSha(), usage, tokenBreakdown, agentUsage });
  return { recorded: journal, tokenBreakdown, agentUsage,
    main: usage ? claudeBreakdown({ main: usage.main, total: usage.main.total }) : null };
}

function recordFlow(cwd, target, session, measured) {
  const root = stateDirectory(cwd, [], false, 'claude');
  const file = isAbsolute(target) ? relative(root, realpathSync(target)) : target;
  const [, flow, slug] = flowRunFormat.exec(file) ?? [];
  if (!slug || flow.length > 100 || slug.length > 100) throw new Error('Expected flows/<flow>/<run>.json.');
  const run = JSON.parse(readState(join(stateDirectory(cwd, ['flows', flow], false, 'claude'), slug + '.json')));
  validateFlowRun(run, flow, slug);
  // Only a flow-review session's window, walker included, belongs to this run.
  const own = session?.command === 'flow-review' ? measured : null;
  const { samples = [], ...counters } = own ?? {};
  const usage = own ? counters : null;
  const tokenBreakdown = usage ? claudeBreakdown(usage) : null;
  const agentUsage = samples.length ? samples : run.agent_attempts === 0 ? [] : null;
  const journal = join(root, 'flows.jsonl');
  appendMetric(journal, { ...run, session_id: session?.session_id ?? null, runtime: 'claude',
    recorded_at: new Date().toISOString(), plugin_sha: pluginSha(), usage, tokenBreakdown, agentUsage });
  return { recorded: journal, tokenBreakdown, agentUsage,
    main: usage ? claudeBreakdown({ main: usage.main, total: usage.main.total }) : null };
}

function recordGoals(cwd, target, session, measured) {
  const root = stateDirectory(cwd, [], false, 'claude');
  const file = isAbsolute(target) ? relative(root, realpathSync(target)) : target;
  const slug = goalsRunFormat.exec(file)?.[1];
  if (!slug) throw new Error('Expected goals/<run>.json.');
  const run = JSON.parse(readState(join(stateDirectory(cwd, ['goals'], false, 'claude'), slug + '.json')));
  validateGoalsRun(run, slug);
  // Only a goals session's window belongs to this run.
  const own = session?.command === 'goals' ? measured : null;
  const { samples = [], ...counters } = own ?? {};
  const usage = own ? counters : null;
  const tokenBreakdown = usage ? claudeBreakdown(usage) : null;
  const agentUsage = samples.length ? samples : run.agent_attempts === 0 ? [] : null;
  const journal = join(root, 'goals.jsonl');
  appendMetric(journal, { ...run, session_id: session?.session_id ?? null, runtime: 'claude',
    recorded_at: new Date().toISOString(), plugin_sha: pluginSha(), usage, tokenBreakdown, agentUsage });
  return { recorded: journal, tokenBreakdown, agentUsage,
    main: usage ? claudeBreakdown({ main: usage.main, total: usage.main.total }) : null };
}

function recordAutopilot(cwd, target) {
  const root = stateDirectory(cwd, [], false, 'claude');
  const file = isAbsolute(target) ? relative(root, realpathSync(target)) : target;
  if (file !== 'autopilot/state.json') throw new Error('Expected autopilot/state.json.');
  const state = JSON.parse(readState(join(stateDirectory(cwd, ['autopilot'], false, 'claude'), 'state.json')));
  validateAutopilotState(state);
  const counts = {};
  for (const job of state.jobs) counts[job.status] = (counts[job.status] ?? 0) + 1;
  const journal = join(root, 'autopilot.jsonl');
  appendMetric(journal, { run: state.run, night_branch: state.night_branch, jobs_total: state.jobs.length, counts,
    limit_waits: state.limit_waits.length, limit_wait_minutes: state.limit_waits.reduce((sum, w) => sum + w.minutes, 0),
    recorded_at: new Date().toISOString(), plugin_sha: pluginSha() });
  return { recorded: journal, counts };
}

export function main([cmd, ...args], cwd = process.cwd()) {
  const options = new Map();
  for (let i=0; i<args.length; i+=2) {
    if (args[i] === '--unmeasured' && !options.has('--unmeasured')) {
      options.set('--unmeasured',true);
      i--;
      continue;
    }
    if (!['--root','--result','--run','--session'].includes(args[i]) || !args[i+1] || options.has(args[i])) {
      throw new Error('Invalid measurement arguments.');
    }
    options.set(args[i],args[i+1]);
  }
  const root = resolve(cwd, options.get('--root') ?? '.');
  const session = options.has('--unmeasured') ? null : currentSession(root,options.get('--session'));
  const start = session?.at ? Date.parse(session.at) : undefined;
  const usage = session?.transcript_path ? sessionUsage(session.transcript_path,start) : null;
  if (cmd === 'summarize') return usage ?? {error:'no-session'};
  if (cmd === 'record' && options.has('--result')) return record(root,options.get('--result'),session,usage);
  if (cmd === 'record-ideas' && options.has('--run') && !options.has('--result')) {
    return recordIdeas(root, options.get('--run'), session, usage);
  }
  if (cmd === 'record-flow' && options.has('--run') && !options.has('--result')) {
    return recordFlow(root, options.get('--run'), session, usage);
  }
  if (cmd === 'record-goals' && options.has('--run') && !options.has('--result')) {
    return recordGoals(root, options.get('--run'), session, usage);
  }
  if (cmd === 'record-autopilot' && options.has('--run') && !options.has('--result')) {
    return recordAutopilot(root, options.get('--run'));
  }
  throw new Error('Usage: measure.mjs summarize | record --result features/<slug>/result.json | record-ideas --run ideas/<run>.json | record-flow --run flows/<flow>/<run>.json | record-goals --run goals/<run>.json | record-autopilot --run autopilot/state.json');
}

if (isMain(import.meta.url)) await runCli(() => ({body:main(process.argv.slice(2))}));
