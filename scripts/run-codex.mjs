#!/usr/bin/env node
// Runs one Codex job. Exit: 0 done, 3 limited, 4 unavailable, 5 timed out (continue from its changes), 1 other failure.
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { isMain } from './lib/state.mjs';
import { detectLimit, errorLines, markLimited, isAvailable, readStatus } from './lib/codex-status.mjs';

// Stays under the 10 minute ceiling of a Bash tool call.
const DEFAULT_TIMEOUT_MS = 570000;

const UNAVAILABLE_RE = /not logged in|codex login|please (?:log|sign) in|unauthorized|\b401\b|model_not_found|model_not_in_accessible_catalog|not supported when using Codex/i;

function parseArgs(argv) {
  const a = { check: false };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    if (k === '--check') a.check = true;
    else if (k === '--cd') a.cd = argv[++i];
    else if (k === '--prompt-file') a.promptFile = argv[++i];
    else if (k === '--out') a.out = argv[++i];
  }
  return a;
}

const tail = (text, n = 40) => text.trim().split('\n').slice(-n).join('\n');

export function main(argv, now = new Date()) {
  const bin = process.env.BLUEPRINT_CODEX_BIN || 'codex';
  const a = parseArgs(argv);
  if (a.check) {
    if (!isAvailable(now)) return { code: 0, out: `limited until ${readStatus().limitedUntil}` };
    const probe = spawnSync(bin, ['--version'], { encoding: 'utf8' });
    return { code: 0, out: probe.error ? 'unavailable' : 'available' };
  }
  if (!a.cd || !a.promptFile || !a.out) {
    return { code: 1, out: 'usage: run-codex.mjs --cd <dir> --prompt-file <file> --out <file> | --check' };
  }
  if (!isAvailable(now)) return { code: 3, out: `LIMITED until ${readStatus().limitedUntil}` };
  let prompt;
  try {
    prompt = readFileSync(a.promptFile, 'utf8');
  } catch (e) {
    return { code: 1, out: `cannot read prompt file: ${e.message}` };
  }
  const model = process.env.BLUEPRINT_CODEX_MODEL ? ['-m', process.env.BLUEPRINT_CODEX_MODEL] : [];
  const r = spawnSync(bin, ['exec', ...model, '-C', a.cd, '-s', 'workspace-write', '--skip-git-repo-check', '-o', a.out, '-'], {
    input: prompt,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    timeout: Number(process.env.BLUEPRINT_CODEX_TIMEOUT_MS) || DEFAULT_TIMEOUT_MS,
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

if (isMain(import.meta.url)) {
  const { code, out } = main(process.argv.slice(2));
  process.stdout.write(out + '\n');
  process.exit(code);
}
