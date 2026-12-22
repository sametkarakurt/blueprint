import { join } from 'node:path';
import { blueprintHome, readJson, writeJson } from './state.mjs';
import { detectLimit, errorLines } from '../../plugins/blueprint/scripts/lib/codex-limit.mjs';

export { detectLimit, errorLines };

export const DEFAULT_BACKOFF_MINUTES = 60;
export const DEFAULT_TIMEOUT_MINUTES = 20;

// How long one Codex job may run. Env (tests) > ~/.claude/blueprint/config.json > 20 minutes.
export function codexTimeoutMs() {
  const env = Number(process.env.BLUEPRINT_CODEX_TIMEOUT_MS);
  if (env > 0) return env;
  const minutes = Number(readJson(join(blueprintHome(), 'config.json'), {})?.codexTimeoutMinutes);
  return (minutes > 0 ? minutes : DEFAULT_TIMEOUT_MINUTES) * 60000;
}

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
