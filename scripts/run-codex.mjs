#!/usr/bin/env node
// Runs Codex jobs for Blueprint.
//   run-codex.mjs start --cd <dir> --prompt-file <file> --out <file>   -> "JOB <dir>" (runs in the background)
//   run-codex.mjs wait --job <dir> [--max-ms <n>]                       -> the job's result, or exit 6 while running
//   run-codex.mjs --cd <dir> --prompt-file <file> --out <file>         -> runs in the foreground
//   run-codex.mjs --check                                              -> available | limited until … | unavailable
// Exit: 0 done, 3 limited, 4 unavailable, 5 timed out (continue from its changes), 6 still running, 1 other failure.
// A Bash tool call can wait at most 10 minutes, so long jobs use start + repeated wait (default 9 minutes each).
import { readFileSync, readdirSync, statSync, rmSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { isMain, blueprintHome, readJson, writeJson } from './lib/state.mjs';
import { detectLimit, errorLines, markLimited, isAvailable, readStatus, codexTimeoutMs } from './lib/codex-status.mjs';

const UNAVAILABLE_RE = /not logged in|codex login|please (?:log|sign) in|unauthorized|\b401\b|model_not_found|model_not_in_accessible_catalog|not supported when using Codex/i;
const DEFAULT_WAIT_MS = 540000;
const EFFORTS = ['none', 'minimal', 'low', 'medium', 'high', 'xhigh'];
const JOB_MAX_AGE_MS = 7 * 86400000;

function parseArgs(argv) {
  const a = { check: false };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    if (k === '--check') a.check = true;
    else if (k === '--cd') a.cd = argv[++i];
    else if (k === '--prompt-file') a.promptFile = argv[++i];
    else if (k === '--out') a.out = argv[++i];
    else if (k === '--job') a.job = argv[++i];
    else if (k === '--max-ms') a.maxMs = Number(argv[++i]);
  }
  return a;
}

const tail = (text, n = 40) => text.trim().split('\n').slice(-n).join('\n');
const limited = () => ({ code: 3, out: `LIMITED until ${readStatus().limitedUntil}` });
function alive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return e.code === 'EPERM';
  }
}
const sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

export function runJob(a, now = new Date()) {
  const bin = process.env.BLUEPRINT_CODEX_BIN || 'codex';
  if (!isAvailable(now)) return limited();
  let prompt;
  try {
    prompt = readFileSync(a.promptFile, 'utf8');
  } catch (e) {
    return { code: 1, out: `cannot read prompt file: ${e.message}` };
  }
  const model = process.env.BLUEPRINT_CODEX_MODEL ? ['-m', process.env.BLUEPRINT_CODEX_MODEL] : [];
  const effortValue = process.env.BLUEPRINT_CODEX_EFFORT;
  if (effortValue && !EFFORTS.includes(effortValue)) {
    return { code: 1, out: `unsupported BLUEPRINT_CODEX_EFFORT "${effortValue}"; use one of: ${EFFORTS.join(', ')}` };
  }
  const effort = effortValue ? ['-c', `model_reasoning_effort=${effortValue}`] : [];
  const r = spawnSync(bin, ['exec', ...model, ...effort, '-C', a.cd, '-s', 'workspace-write', '--skip-git-repo-check', '-o', a.out, '-'], {
    input: prompt,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    timeout: codexTimeoutMs(),
  });
  if (r.error?.code === 'ETIMEDOUT') {
    return { code: 5, out: 'TIMEOUT: Codex did not finish in time; continue from the changes it made.' };
  }
  if (r.error) return { code: 4, out: `UNAVAILABLE: ${r.error.code === 'ENOENT' ? 'codex not installed' : r.error.message}` };
  const output = `${r.stdout ?? ''}\n${r.stderr ?? ''}`;
  if (r.status === 0) return { code: 0, out: `DONE ${a.out}` };
  const limit = detectLimit(output, now);
  if (limit.limited) {
    const until = markLimited(now, limit.resetAt);
    return { code: 3, out: `LIMITED until ${until.toISOString()}` };
  }
  if (UNAVAILABLE_RE.test(errorLines(output))) return { code: 4, out: `UNAVAILABLE: ${tail(output, 3)}` };
  return { code: 1, out: tail(output) };
}

function cleanOldJobs(dir, now) {
  let names = [];
  try { names = readdirSync(dir); } catch { return; }
  for (const n of names) {
    const p = join(dir, n);
    try { if (now - statSync(p).mtimeMs > JOB_MAX_AGE_MS) rmSync(p, { recursive: true, force: true }); } catch { /* ignore */ }
  }
}

function startJob(a, now) {
  if (!isAvailable(now)) return limited();
  const jobs = join(blueprintHome(), 'jobs');
  cleanOldJobs(jobs, now.getTime());
  const dir = join(jobs, `${now.getTime()}-${Math.random().toString(36).slice(2, 8)}`);
  mkdirSync(dir, { recursive: true });
  writeJson(join(dir, 'job.json'), { cd: a.cd, promptFile: a.promptFile, out: a.out, startedAt: now.toISOString() });
  const child = spawn(process.execPath, [fileURLToPath(import.meta.url), '__run', dir], { detached: true, stdio: 'ignore' });
  child.unref();
  writeJson(join(dir, 'job.json'), { cd: a.cd, promptFile: a.promptFile, out: a.out, startedAt: now.toISOString(), pid: child.pid });
  return { code: 0, out: `JOB ${dir}` };
}

function waitJob(a) {
  const maxMs = a.maxMs > 0 ? a.maxMs : DEFAULT_WAIT_MS;
  const deadline = Date.now() + maxMs;
  for (;;) {
    const result = readJson(join(a.job, 'result.json'), null);
    if (result) return result;
    const job = readJson(join(a.job, 'job.json'), {});
    if (job.pid && !alive(job.pid)) {
      return readJson(join(a.job, 'result.json'), null) ?? { code: 1, out: 'JOB DIED without a result; check the repo for partial changes.' };
    }
    if (Date.now() >= deadline) {
      const job = readJson(join(a.job, 'job.json'), {});
      return { code: 6, out: `RUNNING since ${job.startedAt ?? '?'}; call wait again.` };
    }
    sleep(Math.min(200, Math.max(1, deadline - Date.now())));
  }
}

export function main(argv, now = new Date()) {
  const [sub, ...rest] = argv;
  if (sub === '__run') {
    const job = readJson(join(rest[0], 'job.json'), {});
    writeJson(join(rest[0], 'result.json'), runJob(job, now));
    return null;
  }
  if (sub === 'wait') {
    const a = parseArgs(rest);
    if (!a.job) return { code: 1, out: 'usage: run-codex.mjs wait --job <dir> [--max-ms <n>]' };
    return waitJob(a);
  }
  const isStart = sub === 'start';
  const a = parseArgs(isStart ? rest : argv);
  if (a.check) {
    if (!isAvailable(now)) return { code: 0, out: `limited until ${readStatus().limitedUntil}` };
    const probe = spawnSync(process.env.BLUEPRINT_CODEX_BIN || 'codex', ['--version'], { encoding: 'utf8' });
    return { code: 0, out: probe.error ? 'unavailable' : 'available' };
  }
  if (!a.cd || !a.promptFile || !a.out) {
    return { code: 1, out: 'usage: run-codex.mjs [start] --cd <dir> --prompt-file <file> --out <file> | wait --job <dir> | --check' };
  }
  return isStart ? startJob(a, now) : runJob(a, now);
}

if (isMain(import.meta.url)) {
  const r = main(process.argv.slice(2));
  if (r) {
    process.stdout.write(r.out + '\n');
    process.exit(r.code);
  }
}
