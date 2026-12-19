#!/usr/bin/env node
// UserPromptSubmit hook: allows one /blueprint:feature or /blueprint:build per session.
import { readdirSync, statSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { blueprintHome, readJson, writeJson, readStdinJson, isMain } from './lib/state.mjs';

const MAX_AGE_MS = 30 * 86400000;

export function parseCommand(prompt) {
  const m = String(prompt ?? '').match(/^\s*\/(?:blueprint:)?(feature|build)(?:\s+([\s\S]*))?$/);
  if (!m) return null;
  return { command: m[1], args: (m[2] ?? '').trim() };
}

function cleanOld(dir, now) {
  let names = [];
  try { names = readdirSync(dir); } catch { return; }
  for (const name of names) {
    const p = join(dir, name);
    try {
      if (now.getTime() - statSync(p).mtimeMs > MAX_AGE_MS) unlinkSync(p);
    } catch { /* ignore */ }
  }
}

export function handlePrompt(input, now = new Date()) {
  const cmd = parseCommand(input?.prompt);
  if (!cmd || !input?.session_id) return { block: false };
  const dir = join(blueprintHome(), 'sessions');
  cleanOld(dir, now);
  const markerPath = join(dir, `${input.session_id}.json`);
  const marker = readJson(markerPath, null);
  if (marker && typeof marker.title === 'string') {
    return {
      block: true,
      reason: `Bu sohbette zaten bir feature çalıştı: "${marker.title}". Yeni iş için /clear yaz ya da yeni sohbet aç.`,
    };
  }
  const title = cmd.command === 'build' ? 'build' : cmd.args.slice(0, 60) || 'feature';
  const at = now.toISOString();
  writeJson(markerPath, { command: cmd.command, title, at });
  if (input.cwd) {
    writeJson(join(input.cwd, '.claude', 'blueprint', 'current-session.json'), {
      session_id: input.session_id,
      transcript_path: input.transcript_path ?? null,
      command: cmd.command,
      title,
      at,
    });
  }
  return { block: false };
}

if (isMain(import.meta.url)) {
  const input = await readStdinJson();
  const r = handlePrompt(input);
  if (r.block) process.stdout.write(JSON.stringify({ decision: 'block', reason: r.reason }));
  process.exit(0);
}
