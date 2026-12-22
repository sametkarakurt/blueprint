#!/usr/bin/env node
// UserPromptSubmit hook: allows one /blueprint:feature, /blueprint:build, /blueprint:discover, /blueprint:flow-review, /blueprint:goals or /blueprint:autopilot per session.
import { randomUUID } from 'node:crypto';
import { stateDirectory } from '../plugins/blueprint/scripts/lib/state.mjs';
import { readdirSync, statSync, unlinkSync, writeFileSync, renameSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { blueprintHome, readJson, writeJson, readStdinJson, isMain } from './lib/state.mjs';

const MAX_AGE_MS = 30 * 86400000;

export function parseCommand(prompt) {
  const m = String(prompt ?? '').match(/^\s*\/(?:blueprint:)?(feature|build|discover|flow-review|goals|autopilot)(?:\s+([\s\S]*))?$/);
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
  if (!cmd || !input?.session_id || !/^[a-zA-Z0-9_-]{1,128}$/.test(input.session_id)) return { block: false };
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
  const title = cmd.command === 'feature' ? cmd.args.slice(0, 60) || 'feature' : cmd.command;
  const at = now.toISOString();
  const session = {
    command: cmd.command, title, at, session_id: input.session_id,
    cwd: input.cwd ? resolve(input.cwd) : null, transcript_path: input.transcript_path ?? null,
  };
  if (input.cwd) {
    const project = stateDirectory(input.cwd, [], true, 'claude');
    const temp = join(project, randomUUID() + '.tmp');
    writeFileSync(temp, JSON.stringify(session) + '\n', { mode: 0o600, flag: 'wx' });
    renameSync(temp, join(project, 'current-session.json'));
  }
  writeJson(markerPath, session);
  return { block: false };
}

if (isMain(import.meta.url)) {
  const input = await readStdinJson();
  const r = handlePrompt(input);
  if (r.block) process.stdout.write(JSON.stringify({ decision: 'block', reason: r.reason }));
  process.exit(0);
}
