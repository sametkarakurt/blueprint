#!/usr/bin/env node
// Aggregates .claude/blueprint/metrics.jsonl for /blueprint:feature-review.
import { readFileSync } from 'node:fs';
import { isMain } from './lib/state.mjs';

const round2 = (n) => Math.round(n * 100) / 100;

function writerOf(writers) {
  const used = Object.values(writers ?? {}).filter(Boolean);
  if (used.length && used.every((w) => w === 'codex')) return 'codex';
  if (used.length && used.every((w) => w === 'claude')) return 'claude';
  return 'mixed';
}

export function reviewStats(lines) {
  if (!lines.length) return { count: 0 };
  const steps = {};
  const totals = [];
  const quality = {};
  const addQ = (key, retries, fails) => {
    const q = (quality[key] ??= { count: 0, retries: 0, testFailures: 0 });
    q.count++;
    q.retries += Number(retries) || 0;
    q.testFailures += Number(fails) || 0;
  };
  let rounds = 0;
  let stopped = 0;
  const add = (k, v) => (steps[k] ??= []).push(v);
  for (const l of lines) {
    if (l.usage) {
      totals.push(l.usage.total ?? 0);
      add('orchestrator', l.usage.main?.total ?? 0);
      for (const [k, v] of Object.entries(l.usage.agents ?? {})) add(k, v.total ?? 0);
    }
    rounds += Number(l.design_rounds) || 0;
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
  const avg = (a) => (a.length ? Math.round(a.reduce((x, y) => x + y, 0) / a.length) : 0);
  const avgByStep = Object.fromEntries(Object.entries(steps).map(([k, v]) => [k, avg(v)]));
  const topStep = Object.entries(avgByStep).sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  return {
    count: lines.length,
    avgTotal: avg(totals),
    avgByStep,
    topStep,
    avgDesignRounds: round2(rounds / lines.length),
    stoppedCount: stopped,
    quality,
  };
}

export function readMetrics(path) {
  let text = '';
  try { text = readFileSync(path, 'utf8'); } catch { return []; }
  const out = [];
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    try { out.push(JSON.parse(line)); } catch { /* skip */ }
  }
  return out;
}

if (isMain(import.meta.url)) {
  process.stdout.write(JSON.stringify(reviewStats(readMetrics(process.argv[2] ?? '.claude/blueprint/metrics.jsonl'))) + '\n');
  process.exit(0);
}
