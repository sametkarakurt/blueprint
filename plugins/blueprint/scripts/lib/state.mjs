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

export function stateDirectory(root, parts = [], create = false, host = 'codex') {
  if (!['claude', 'codex'].includes(host)) throw new Error('Unknown Blueprint runtime.');
  let path = realpathSync(root);
  for (const part of ['.' + host, 'blueprint', ...parts]) {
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

export function tokenBreakdown(usage) {
  if (!isUsage(usage)) return null;
  const { cachedInput, input, output, total } = usage;
  return { cachedInput, uncachedInput: input - cachedInput, output, total };
}

function directChild(meta, scope) {
  const spawn = meta?.source?.subagent?.thread_spawn;
  const created = Date.parse(meta?.timestamp);
  return spawn?.parent_thread_id === scope.parent && spawn.depth === 1 &&
    created >= scope.start && created <= scope.end;
}

async function readRollout(path, id, scope) {
  const source = createReadStream(path, { flags: constants.O_RDONLY | constants.O_NOFOLLOW });
  let metadata = null;
  let snapshot = null;
  try {
    for await (const line of createInterface({ input: source, crlfDelay: Infinity })) {
      // Do not scan unrelated transcripts when the first record cannot verify ownership.
      if (scope && !metadata && !line.includes('"session_meta"')) return null;
      if (!line.includes('"session_meta"') && !line.includes('"token_count"')) continue;
      let entry;
      try { entry = JSON.parse(line); } catch {
        if (scope && !metadata) return null;
        continue; // A running writer may have a partial last line.
      }
      if (scope && !metadata && entry?.type !== 'session_meta') return null;
      if (!metadata && entry?.type === 'session_meta') {
        metadata = entry.payload;
        if (!metadata?.id || (id && metadata.id !== id)) return null;
        if (scope && !directChild(metadata, scope)) return null;
      }
      if (metadata && entry?.type === 'event_msg' && entry.payload?.type === 'token_count') {
        snapshot = tokenSnapshot(entry.payload.info) ?? snapshot;
      }
    }
    if (!scope || !snapshot) return snapshot;
    const role = metadata.source.subagent.thread_spawn.agent_role;
    return { id: metadata.id, role: typeof role === 'string' && /^[a-zA-Z0-9_-]{1,64}$/.test(role)
      ? role : 'subagent', ...tokenBreakdown(snapshot) };
  } catch (error) {
    if (['ENOENT', 'EACCES', 'EPERM', 'ELOOP'].includes(error.code)) return null;
    throw error;
  } finally { source.destroy(); }
}

function* rolloutFiles(env, stores = ['sessions', 'archived_sessions']) {
  const home = env.CODEX_HOME || join(homedir(), '.codex');
  for (const store of stores) {
    let files;
    try { files = readdirSync(join(home, store), { recursive: true, withFileTypes: true }); }
    catch (error) {
      if (['ENOENT', 'EACCES', 'EPERM'].includes(error.code)) continue;
      throw error;
    }
    for (const file of files) {
      if (file.isFile() && file.name.startsWith('rollout-') && file.name.endsWith('.jsonl')) yield file;
    }
  }
}

const effortLevels = new Set(['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max', 'ultra']);
const settingId = value => typeof value === 'string' && /^[a-zA-Z0-9_.-]{1,128}$/.test(value) ? value : null;

async function readTurnSettings(path, id) {
  const source = createReadStream(path, { flags: constants.O_RDONLY | constants.O_NOFOLLOW });
  let owned = false;
  let settings = null;
  try {
    for await (const line of createInterface({ input: source, crlfDelay: Infinity })) {
      if (!owned && !line.includes('"session_meta"')) return null;
      if (owned && !line.includes('"turn_context"')) continue;
      let entry;
      try { entry = JSON.parse(line); } catch { continue; }
      if (!owned) {
        if (entry.type !== 'session_meta' || entry.payload?.id !== id) return null;
        owned = true;
      } else if (entry.type === 'turn_context') {
        const { turn_id, model, effort } = entry.payload ?? {};
        settings = { turnId: settingId(turn_id), model: settingId(model), effort: effortLevels.has(effort) ? effort : null };
      }
    }
    return settings;
  } catch (error) {
    if (['ENOENT', 'EACCES', 'EPERM', 'ELOOP'].includes(error.code)) return null;
    throw error;
  } finally { source.destroy(); }
}

// Inspect only the current thread's live rollout and return settings, never its messages.
export async function threadSettings(id, env = process.env) {
  if (id) {
    for (const file of rolloutFiles(env, ['sessions'])) {
      if (!file.name.endsWith(`-${id}.jsonl`)) continue;
      const settings = await readTurnSettings(join(file.parentPath, file.name), id);
      if (settings) return { threadId: id, ...settings };
    }
  }
  return { threadId: id, turnId: null, model: null, effort: null };
}

export async function threadUsage(id, env = process.env) {
  for (const file of rolloutFiles(env)) {
    if (!file.name.endsWith(`-${id}.jsonl`)) continue;
    const usage = await readRollout(join(file.parentPath, file.name), id);
    if (usage) return usage;
  }
  return null;
}

// Only direct children created during this claim can contribute a lifetime snapshot.
// Never add these counters to the main thread delta or persist session identifiers.
export async function childUsage(parent, startedAt, attempts, env = process.env) {
  if (attempts === 0) return [];
  const start = Date.parse(startedAt);
  if (!parent || !attempts || !Number.isFinite(start)) return null;
  const scope = { parent, start, end: Date.now() };
  const children = new Map();
  for (const file of rolloutFiles(env)) {
    if (file.name.endsWith(`-${parent}.jsonl`)) continue;
    const path = join(file.parentPath, file.name);
    try {
      if (lstatSync(path).mtimeMs < start - 1000) continue;
    } catch (error) {
      if (['ENOENT', 'EACCES', 'EPERM'].includes(error.code)) continue;
      throw error;
    }
    const child = await readRollout(path, null, scope);
    if (!child || !file.name.endsWith(`-${child.id}.jsonl`)) continue;
    const { id, ...counters } = child;
    children.set(id, counters);
  }
  return children.size && children.size <= attempts ? [...children.values()] : null;
}

export function usageSince(latest, baseline) {
  if (!isUsage(latest) || !isUsage(baseline)) return null;
  const delta = Object.fromEntries(Object.keys(usageFields).map((key) => [key, latest[key] - baseline[key]]));
  return isUsage(delta) ? delta : null;
}
