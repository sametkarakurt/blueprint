#!/usr/bin/env node
// Real token usage from Claude Code transcripts.
//   measure.mjs summarize                 -> JSON {main, agents, total} for the current blueprint session
//   measure.mjs record --result <file>    -> appends result + usage to .claude/blueprint/metrics.jsonl
//   --root <project dir> overrides the working directory; a relative --result is read from <root>/.claude/blueprint/
import { readFileSync, readdirSync, appendFileSync, mkdirSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { readJson, isMain } from './lib/state.mjs';

const empty = () => ({ input: 0, cacheWrite: 0, cacheRead: 0, output: 0, total: 0, byModel: {} });

// Claude Code writes one transcript line per content block, repeating the same usage.
// Count each (message.id, requestId) once.
const seenKey = Symbol('seen');

function addLine(acc, d) {
  const u = d?.message?.usage;
  if (d?.type !== 'assistant' || !u) return;
  if (d.message.id) {
    const key = `${d.message.id}|${d.requestId ?? ''}`;
    acc[seenKey] ??= new Set();
    if (acc[seenKey].has(key)) return;
    acc[seenKey].add(key);
  }
  const parts = [u.input_tokens, u.cache_creation_input_tokens, u.cache_read_input_tokens, u.output_tokens].map((n) => Number(n) || 0);
  acc.input += parts[0];
  acc.cacheWrite += parts[1];
  acc.cacheRead += parts[2];
  acc.output += parts[3];
  const sum = parts.reduce((a, b) => a + b, 0);
  acc.total += sum;
  const model = d.message.model ?? 'unknown';
  acc.byModel[model] = (acc.byModel[model] ?? 0) + sum;
}

export function sumUsage(jsonlPath, acc = empty()) {
  let text = '';
  try { text = readFileSync(jsonlPath, 'utf8'); } catch { return acc; }
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    try { addLine(acc, JSON.parse(line)); } catch { /* skip corrupt line */ }
  }
  return acc;
}

export function sessionUsage(transcriptPath) {
  const main = sumUsage(transcriptPath);
  const dir = join(transcriptPath.replace(/\.jsonl$/, ''), 'subagents');
  let files;
  try { files = readdirSync(dir).filter((f) => /^agent-.*\.jsonl$/.test(f)); } catch { files = null; }
  let agents = null;
  let total = main.total;
  if (files) {
    agents = {};
    for (const f of files) {
      const base = f.replace(/\.jsonl$/, '');
      const meta = readJson(join(dir, `${base}.meta.json`), null);
      const key = meta?.agentType ?? base;
      agents[key] = sumUsage(join(dir, f), agents[key] ?? empty());
    }
    for (const a of Object.values(agents)) total += a.total;
  }
  return { main, agents, total };
}

function currentSession(cwd) {
  return readJson(join(cwd, '.claude', 'blueprint', 'current-session.json'), null);
}

function pluginSha() {
  const root = join(dirname(fileURLToPath(import.meta.url)), '..');
  const r = spawnSync('git', ['-C', root, 'rev-parse', '--short', 'HEAD'], { encoding: 'utf8' });
  return r.status === 0 ? r.stdout.trim() : null;
}

export function main(argv, cwd = process.cwd()) {
  const [cmd, ...rest] = argv;
  const rootIdx = rest.indexOf('--root');
  if (rootIdx >= 0) cwd = resolve(rest[rootIdx + 1]);
  const session = currentSession(cwd);
  const usage = session?.transcript_path ? sessionUsage(session.transcript_path) : null;
  if (cmd === 'summarize') return usage ?? { error: 'no-session' };
  if (cmd === 'record') {
    const resultPath = rest[rest.indexOf('--result') + 1];
    const result = readJson(resolve(cwd, '.claude', 'blueprint', resultPath ?? ''), {});
    const line = { ...result, session_id: session?.session_id ?? null, usage, plugin_sha: pluginSha() };
    const metrics = join(cwd, '.claude', 'blueprint', 'metrics.jsonl');
    mkdirSync(dirname(metrics), { recursive: true });
    appendFileSync(metrics, JSON.stringify(line) + '\n');
    return { recorded: metrics };
  }
  return { error: 'usage: measure.mjs summarize | record --result <file>' };
}

if (isMain(import.meta.url)) {
  process.stdout.write(JSON.stringify(main(process.argv.slice(2))) + '\n');
  process.exit(0);
}
