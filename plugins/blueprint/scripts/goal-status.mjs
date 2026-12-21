#!/usr/bin/env node
// Zero-token goal statuses for Blueprint Goals: reads goals/list.json and Flow Review runs, writes nothing.
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { isMain, readState, stateDirectory } from './lib/state.mjs';
import { flowRunFile, validateFlowRun } from './lib/flows.mjs';
import { flowStatus, goalStatus, validateGoalList } from './lib/goals.mjs';

const usage = 'Usage: goal-status.mjs --root <project> --state <.claude/blueprint|.codex/blueprint>';
const hosts = { '.claude/blueprint': 'claude', '.codex/blueprint': 'codex' };

function hashOf(root, path) {
  const r = spawnSync('git', ['-C', root, 'hash-object', '--', path], { encoding: 'utf8' });
  return r.status === 0 ? r.stdout.trim() : null;
}

function flowRuns(root, host, flow, broken) {
  let dir;
  let names;
  try {
    dir = stateDirectory(root, ['flows', flow], false, host);
    names = readdirSync(dir).filter(name => flowRunFile.test(name));
  } catch { return []; }
  const runs = [];
  for (const name of names) {
    try {
      const run = JSON.parse(readState(join(dir, name)));
      validateFlowRun(run, flow, name.slice(0, -5));
      runs.push(run);
    } catch { broken.push(`flows/${flow}/${name}`); }
  }
  return runs.sort((a, b) => Date.parse(a.date) - Date.parse(b.date));
}

export function main(args) {
  const options = new Map();
  for (let i = 0; i < args.length; i += 2) {
    if (!['--root', '--state'].includes(args[i]) || !args[i + 1] || options.has(args[i])) throw new Error(usage);
    options.set(args[i], args[i + 1]);
  }
  const root = options.get('--root') ?? '.';
  const host = hosts[options.get('--state')];
  if (!host) throw new Error(usage);
  const list = JSON.parse(readState(join(stateDirectory(root, ['goals'], false, host), 'list.json')));
  validateGoalList(list);
  const lines = [];
  let passed = 0;
  for (const goal of list.goals) {
    const broken = [];
    const results = goal.flows.map(flow => {
      const runs = flowRuns(root, host, flow, broken);
      const hashes = Object.fromEntries(Object.keys(runs.at(-1)?.file_hashes ?? {}).map(p => [p, hashOf(root, p)]));
      return runs.length ? flowStatus(runs, hashes) : null;
    });
    const { status, skipped, stale } = goalStatus(goal, results);
    if (status === 'geçti') passed++;
    let line = `${goal.id} · ${status}`;
    if (status === 'geçti' && skipped.length) line += ` (${skipped.length} adım atlandı: ${skipped.join(', ')})`;
    if (stale) line += ' · değişti, yeniden test edilmeli';
    if (broken.length) line += ` · okunamadı: ${broken.join(', ')}`;
    lines.push(line);
  }
  lines.push(`Tamamlanma: ${passed}/${list.goals.length} geçti`);
  return lines.join('\n');
}

if (isMain(import.meta.url)) {
  try {
    process.stdout.write(main(process.argv.slice(2)) + '\n');
  } catch (error) {
    process.stderr.write(error.message + '\n');
    process.exit(1);
  }
}
