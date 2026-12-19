import { join } from 'node:path';
import { blueprintHome, readJson, writeJson } from './state.mjs';

export const DEFAULT_BACKOFF_MINUTES = 60;
export const DEFAULT_TIMEOUT_MINUTES = 20;

// How long one Codex job may run. Env (tests) > ~/.claude/blueprint/config.json > 20 minutes.
export function codexTimeoutMs() {
  const env = Number(process.env.BLUEPRINT_CODEX_TIMEOUT_MS);
  if (env > 0) return env;
  const minutes = Number(readJson(join(blueprintHome(), 'config.json'), {})?.codexTimeoutMinutes);
  return (minutes > 0 ? minutes : DEFAULT_TIMEOUT_MINUTES) * 60000;
}

const LIMIT_RE = /usage limit|usage_limit_reached|rate_limit_reached|rate limit|too many requests|credits_depleted/i;
const IN_RE = /try again in (\d+)\s*(hours?|hrs?|h|minutes?|mins?|m)\b/i;
const AT_RE = /try again at (\d{1,2}):(\d{2})\s*(AM|PM)?/i;

const statusPath = () => join(blueprintHome(), 'codex-status.json');

export function readStatus() {
  const s = readJson(statusPath(), null);
  return { limitedUntil: s && typeof s.limitedUntil === 'string' ? s.limitedUntil : null };
}

export function isAvailable(now = new Date()) {
  const { limitedUntil } = readStatus();
  if (!limitedUntil) return true;
  const until = new Date(limitedUntil);
  return Number.isNaN(until.getTime()) || now >= until;
}

export function markLimited(now, resetAt) {
  const until = resetAt ?? new Date(now.getTime() + DEFAULT_BACKOFF_MINUTES * 60000);
  writeJson(statusPath(), { limitedUntil: until.toISOString(), markedAt: now.toISOString() });
  return until;
}

// Only Codex's own error lines count: its output also contains the session log
// (test output, source code), which can mention 429, "rate limit" or 401.
export function errorLines(output) {
  return String(output ?? '')
    .split('\n')
    .filter((l) => /^\s*error\b/i.test(l) || l.includes('"type":"error"'))
    .join('\n');
}

export function detectLimit(output, now = new Date()) {
  const text = errorLines(output);
  if (!LIMIT_RE.test(text)) return { limited: false, resetAt: null };
  const inM = text.match(IN_RE);
  if (inM) {
    const n = Number(inM[1]);
    const minutes = /^h/i.test(inM[2]) ? n * 60 : n;
    return { limited: true, resetAt: new Date(now.getTime() + minutes * 60000) };
  }
  const atM = text.match(AT_RE);
  if (atM) {
    let h = Number(atM[1]) % (atM[3] ? 12 : 24);
    if (atM[3] && atM[3].toUpperCase() === 'PM') h += 12;
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate(), h, Number(atM[2]));
    if (d <= now) d.setDate(d.getDate() + 1);
    return { limited: true, resetAt: d };
  }
  return { limited: true, resetAt: null };
}
