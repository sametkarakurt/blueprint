#!/usr/bin/env node
// Aggregates Blueprint feature observations for the Codex review skill.
import { readFileSync } from 'node:fs';
import { isMain, runCli } from './lib/state.mjs';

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
    if (Number.isFinite(l.usage?.total)) {
      totals.push(l.usage.total);
      if (Number.isFinite(l.usage.main?.total)) add('orchestrator', l.usage.main.total);
      for (const [k, v] of Object.entries(l.usage.agents ?? {})) {
        if (Number.isFinite(v?.total)) add(k, v.total);
      }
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
    measuredCount: totals.length,
    avgTotal: totals.length ? avg(totals) : null,
    avgByStep,
    topStep,
    avgDesignRounds: round2(rounds / lines.length),
    stoppedCount: stopped,
    quality,
  };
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
    const key = observation.runtime === 'codex' && typeof observation.slug === 'string'
      ? JSON.stringify([observation.session_id ?? null, observation.slug])
      : index;
    observations.set(key, observation);
  }
  return [...observations.values()];
}

if (isMain(import.meta.url)) {
  await runCli(() => ({ body: reviewStats(readMetrics(process.argv[2] ?? '.codex/blueprint/metrics.jsonl')) }));
}
