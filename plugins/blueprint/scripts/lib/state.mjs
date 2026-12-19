import {
  closeSync, constants, createReadStream, fstatSync, lstatSync, mkdirSync, openSync, readFileSync,
  readdirSync, realpathSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';

export const slugPattern = '[a-z0-9]+(?:-[a-z0-9]+)*';

export function threadId(env = process.env) {
  const id = env.CODEX_THREAD_ID;
  if (!id) return null;
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(id)) throw new Error('Invalid Codex thread ID.');
  return id;
}

export function stateDirectory(root, parts = [], create = false) {
  let path = realpathSync(root);
  for (const part of ['.codex', 'blueprint', ...parts]) {
    path = join(path, part);
    if (create) {
      try { mkdirSync(path, { mode: 0o700 }); }
      catch (error) { if (error.code !== 'EEXIST') throw error; }
    }
    if (!lstatSync(path).isDirectory()) throw new Error('Blueprint state must use real directories inside the project.');
  }
  return path;
}

export function openStateFile(path, flags) {
  const file = openSync(path, flags | constants.O_NOFOLLOW | constants.O_NONBLOCK, 0o600);
  if (!fstatSync(file).isFile()) {
    closeSync(file);
    throw new Error('Blueprint state must use regular files.');
  }
  return file;
}

export function readState(path) {
  const file = openStateFile(path, constants.O_RDONLY);
  try { return readFileSync(file, 'utf8'); }
  finally { closeSync(file); }
}

export function isMain(metaUrl) {
  if (!process.argv[1]) return false;
  try {
    return realpathSync(fileURLToPath(metaUrl)) === realpathSync(process.argv[1]);
  } catch {
    return false;
  }
}

export async function runCli(run) {
  try {
    const { status = 0, body } = await run();
    process.exitCode = status;
    process.stdout.write(JSON.stringify(body) + '\n');
  } catch (error) {
    process.exitCode = 1;
    process.stdout.write(JSON.stringify({ status: 'error', reason: error.message }) + '\n');
  }
}

const usageFields = {
  input: 'input_tokens',
  cachedInput: 'cached_input_tokens',
  cacheWrite: 'cache_write_input_tokens',
  output: 'output_tokens',
  reasoningOutput: 'reasoning_output_tokens',
  total: 'total_tokens',
};

function tokenSnapshot(info) {
  const usage = info?.total_token_usage;
  if (!usage) return null;
  const snapshot = Object.fromEntries(Object.entries(usageFields)
    .map(([key, field]) => [key, key === 'cacheWrite' ? usage[field] ?? 0 : usage[field]]));
  return isUsage(snapshot) ? snapshot : null;
}

function isUsage(snapshot) {
  return snapshot !== null &&
    Object.keys(usageFields).every((key) => Number.isSafeInteger(snapshot?.[key]) && snapshot[key] >= 0) &&
    snapshot.cachedInput <= snapshot.input && snapshot.reasoningOutput <= snapshot.output &&
    snapshot.total === snapshot.input + snapshot.output;
}

async function readRollout(path, id) {
  const source = createReadStream(path, { flags: constants.O_RDONLY | constants.O_NOFOLLOW });
  let matched = false;
  let snapshot = null;
  try {
    for await (const line of createInterface({ input: source, crlfDelay: Infinity })) {
      if (!line.includes('"session_meta"') && !line.includes('"token_count"')) continue;
      let entry;
      try { entry = JSON.parse(line); } catch { continue; } // A running writer may have a partial last line.
      if (!matched && entry?.type === 'session_meta') {
        if (entry.payload?.id !== id) return null;
        matched = true;
      }
      if (matched && entry?.type === 'event_msg' && entry.payload?.type === 'token_count') {
        snapshot = tokenSnapshot(entry.payload.info) ?? snapshot;
      }
    }
    return snapshot;
  } catch (error) {
    if (['ENOENT', 'EACCES', 'EPERM', 'ELOOP'].includes(error.code)) return null;
    throw error;
  } finally { source.destroy(); }
}

export async function threadUsage(id, env = process.env) {
  const home = env.CODEX_HOME || join(homedir(), '.codex');
  for (const store of ['sessions', 'archived_sessions']) {
    let files;
    try { files = readdirSync(join(home, store), { recursive: true, withFileTypes: true }); }
    catch (error) {
      if (['ENOENT', 'EACCES', 'EPERM'].includes(error.code)) continue;
      throw error;
    }
    const rollout = files.find((file) => file.isFile() && file.name.startsWith('rollout-') &&
      file.name.endsWith(`-${id}.jsonl`));
    if (rollout) {
      const usage = await readRollout(join(rollout.parentPath, rollout.name), id);
      if (usage) return usage;
    }
  }
  return null;
}

export function usageSince(latest, baseline) {
  if (!isUsage(latest) || !isUsage(baseline)) return null;
  const delta = Object.fromEntries(Object.keys(usageFields).map((key) => [key, latest[key] - baseline[key]]));
  return isUsage(delta) ? delta : null;
}
