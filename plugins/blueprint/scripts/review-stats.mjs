#!/usr/bin/env node
// Aggregates Blueprint feature observations for both Blueprint runtimes.
import { readFileSync } from 'node:fs';
import { claudeBreakdown } from './lib/metrics.mjs';
import { isMain, runCli } from './lib/state.mjs';

const round2 = (n) => Math.round(n * 100) / 100;

function writerOf(writers) {
  const used = Object.values(writers ?? {}).filter(Boolean);
  if (used.length && used.every((w) => w === 'codex')) return 'codex';
  if (used.length && used.every((w) => w === 'claude')) return 'claude';
  return 'mixed';
}

const isCount = n => Number.isSafeInteger(n) && n >= 0;
const mean = numbers => numbers.length
  ? Math.round(numbers.reduce((sum, n) => sum + n, 0) / numbers.length) : null;

function validTotal(usage) {
  if (!isCount(usage?.total)) return false;
  if (usage.main && 'cacheRead' in usage.main) return claudeBreakdown(usage) !== null;
  if (!('input' in usage || 'output' in usage)) return true;
  return isCount(usage.input) && isCount(usage.output) && usage.input + usage.output === usage.total &&
    (usage.cachedInput == null || (isCount(usage.cachedInput) && usage.cachedInput <= usage.input));
}

function summarize(lines) {
  if (!lines.length) return { count: 0 };
  const steps = Object.create(null);
  const totals = [];
  const quality = {};
  const addQ = (key, retries, fails) => {
    const q = (quality[key] ??= { count: 0, retries: 0, testFailures: 0 });
    q.count++;
    q.retries += Number(retries) || 0;
    q.testFailures += Number(fails) || 0;
  };
  let rounds = 0;
  let designSamples = 0;
  let outcomeSamples = 0;
  let stopped = 0;
  const add = (k, v) => (steps[k] ??= []).push(v);
  for (const l of lines) {
    if (validTotal(l.usage)) {
      totals.push(l.usage.total);
      if (isCount(l.usage.main?.total)) add('orchestrator', l.usage.main.total);
      for (const [k, v] of Object.entries(l.usage.agents ?? {})) {
        if (isCount(v?.total)) add(k, v.total);
      }
    }
    if (isCount(l.design_rounds)) {
      rounds += l.design_rounds;
      designSamples++;
    }
    if (['done', 'stopped'].includes(l.outcome)) outcomeSamples++;
    if (l.outcome === 'stopped') stopped++;
    if (l.retries && typeof l.retries === 'object') {
      for (const role of ['backend', 'frontend']) {
        const w = l.writers?.[role];
        if (w) addQ(`${role}:${w}`, l.retries[role], l.test_failures?.[role]);
      }
    } else {
      addQ(`all:${writerOf(l.writers)}`, l.retries, l.test_failures);
    }
  }
  const avgByStep = Object.fromEntries(Object.entries(steps).map(([k, v]) => [k, mean(v)]));
  const topStep = Object.entries(avgByStep).sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  return {
    count: lines.length,
    measuredCount: totals.length,
    avgTotal: mean(totals),
    avgByStep,
    topStep,
    designSamples,
    avgDesignRounds: designSamples ? round2(rounds / designSamples) : null,
    outcomeSamples,
    stoppedCount: stopped,
    quality,
  };
}

function failureBreakdown(lines) {
  const result = {};
  for (const row of lines) {
    for (const area of ['backend', 'frontend']) {
      const writer = row.writers?.[area];
      const total = row.test_failures?.[area];
      if (!writer || !isCount(total)) continue;
      const red = row.expected_red?.[area];
      const key = `${area}:${writer}`;
      const counts = result[key] ?? { classifiedRuns: 0, expectedRed: 0, unexpected: 0, unclassified: 0 };
      result[key] = isCount(red) && red <= total
        ? { ...counts, classifiedRuns: counts.classifiedRuns + 1,
          expectedRed: counts.expectedRed + red, unexpected: counts.unexpected + total - red }
        : { ...counts, unclassified: counts.unclassified + total };
    }
  }
  return result;
}

function sizeSummary(rows) {
  const measured = rows.map(row => row.usage).filter(validTotal).map(usage => {
    if (usage.main) return claudeBreakdown(usage);
    if (!isCount(usage.input) || !isCount(usage.cachedInput)) return null;
    return { ...usage, uncachedInput: usage.input - usage.cachedInput };
  }).filter(Boolean);
  const attempts = rows.map(row => row.agent_attempts).filter(isCount);
  const agents = rows.flatMap(row => Array.isArray(row.agentUsage) ? row.agentUsage : [])
    .filter(agent => isCount(agent?.total));
  return {
    ...summarize(rows),
    tokens: {
      count: measured.length,
      avgCachedInput: mean(measured.map(u => u.cachedInput)),
      avgUncachedInput: mean(measured.map(u => u.uncachedInput)),
      avgOutput: mean(measured.map(u => u.output)),
    },
    agentAttemptRuns: attempts.length,
    agentAttempts: attempts.reduce((sum, n) => sum + n, 0),
    agentSamples: agents.length,
    avgPerMeasuredAgent: mean(agents.map(a => a.total)),
    failures: failureBreakdown(rows),
  };
}

function bySize(lines) {
  const sizes = ['small', 'medium', 'cross-stack', 'large'];
  const groups = Object.groupBy(lines, row => sizes.includes(row.size) ? row.size : 'unknown');
  return Object.fromEntries(Object.entries(groups).map(([size, rows]) => [size, sizeSummary(rows)]));
}

const modeOf = row => row.mode === 'otomatik' ? 'otomatik' : 'etkileşimli';
const byMode = (lines, split = rows => bySize(rows)) => {
  const groups = Object.groupBy(lines, modeOf);
  return Object.fromEntries(['etkileşimli', 'otomatik'].map(mode => [mode, split(groups[mode] ?? [])]));
};

function timestamp(value) {
  const iso = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/;
  return typeof value === 'string' && iso.test(value) ? Date.parse(value) : NaN;
}

export function reviewStats(lines, since) {
  const stats = summarize(lines);
  const boundary = timestamp(since);
  if (since !== undefined && !Number.isFinite(boundary)) throw new Error('Invalid --since timestamp.');
  if (!lines.length) return stats;
  const report = { ...stats, bySize: bySize(lines), byMode: byMode(lines) };
  if (since === undefined) return report;
  const dated = lines.filter(row => Number.isFinite(timestamp(row.recorded_at)));
  return { ...report, comparison: {
    since,
    before: bySize(dated.filter(row => Date.parse(row.recorded_at) < boundary)),
    after: bySize(dated.filter(row => Date.parse(row.recorded_at) >= boundary)),
    byMode: byMode(dated, rows => ({
      before: bySize(rows.filter(row => Date.parse(row.recorded_at) < boundary)),
      after: bySize(rows.filter(row => Date.parse(row.recorded_at) >= boundary)),
    })),
    undated: lines.length - dated.length,
  } };
}

export function readMetrics(path) {
  let text;
  try { text = readFileSync(path, 'utf8'); }
  catch (error) {
    if (error.code === 'ENOENT') return [];
    throw error;
  }
  const observations = new Map();
  for (const [index, line] of text.split('\n').entries()) {
    if (!line.trim()) continue;
    let observation;
    try { observation = JSON.parse(line); } catch { continue; }
    if (observation === null || typeof observation !== 'object' || Array.isArray(observation)) continue;

    // Retries and same-thread follow-ups revise the observation without rewriting the journal.
    const key = ['claude', 'codex'].includes(observation.runtime) &&
      typeof observation.session_id === 'string' && observation.session_id && typeof observation.slug === 'string'
      ? JSON.stringify([observation.runtime, observation.session_id ?? null, observation.slug])
      : index;
    observations.set(key, observation);
  }
  return [...observations.values()];
}

export function reviewCli(defaultPath) {
  const args = process.argv.slice(2);
  const path = args[0] && !args[0].startsWith('--') ? args.shift() : defaultPath;
  if (args.length && (args.length !== 2 || args[0] !== '--since')) {
    throw new Error('Usage: review-stats.mjs [journal] [--since ISO-timestamp]');
  }
  return { body: reviewStats(readMetrics(path), args[1]) };
}

if (isMain(import.meta.url)) await runCli(() => reviewCli('.codex/blueprint/metrics.jsonl'));
