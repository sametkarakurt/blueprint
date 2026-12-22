// Git worktree, night branch, job branches and state sync for Blueprint Autopilot.
// Every git call is spawnSync('git', ['-C', dir, ...]) with no shell. State is synced by
// copying files (stateDirectory rejects symlinks), never by linking the user's directory.
import {
  closeSync, constants, existsSync, fstatSync, lstatSync, mkdirSync, readdirSync, realpathSync, writeSync,
} from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { openStateFile, readState, stateDirectory } from './state.mjs';

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const JOURNALS = ['metrics.jsonl', 'goals.jsonl'];

function run(dir, args, { allowFail = false } = {}) {
  const result = spawnSync('git', ['-C', dir, ...args], { encoding: 'utf8' });
  if (result.error) throw new Error(`git ${args.join(' ')}: ${result.error.message}`);
  if (result.status !== 0 && !allowFail) {
    const first = (result.stderr || result.stdout || '').split('\n').find(Boolean) ?? `exit ${result.status}`;
    throw new Error(`git ${args.join(' ')}: ${first}`);
  }
  return result;
}
const out = (dir, args) => run(dir, args).stdout.trim();
const lineList = text => text.split('\n').filter(Boolean);
const branchExists = (dir, name) =>
  run(dir, ['rev-parse', '--verify', '--quiet', `refs/heads/${name}`], { allowFail: true }).status === 0;

// stateHost names the Blueprint state folder: 'claude' → .claude/blueprint, 'codex' → .codex/blueprint.
const STATE_FOLDERS = ['.claude/blueprint', '.codex/blueprint'];

export function stateTracked(root, stateHost = 'claude') {
  return out(root, ['ls-files', '--', `.${stateHost}/blueprint`]).length > 0;
}

export function uncommitted(root) {
  return lineList(run(root, ['status', '--porcelain']).stdout);
}

export function ensureWorktree(root, base, date) {
  const real = realpathSync(root);
  const worktree = join(dirname(real), `${basename(real)}-autopilot`);
  const night = `blueprint/autopilot-${date}`;
  if (!branchExists(real, night)) run(real, ['branch', night, base]);
  const listed = run(real, ['worktree', 'list', '--porcelain']).stdout.split('\n')
    .filter(l => l.startsWith('worktree ')).map(l => l.slice(9));
  // Our own worktree was deleted by hand: drop just its registration, never prune the user's other worktrees.
  if (!existsSync(worktree) && listed.includes(worktree)) run(real, ['worktree', 'remove', '--force', worktree]);
  if (existsSync(worktree)) {
    // Never run git in a directory that is not this repo's own worktree: git would walk up to a parent repo.
    const wanted = realpathSync(worktree);
    const known = listed.some(p => { try { return realpathSync(p) === wanted; } catch { return false; } });
    const top = known ? run(worktree, ['rev-parse', '--show-toplevel'], { allowFail: true }).stdout.trim() : '';
    if (!known || !top || realpathSync(top) !== wanted) {
      throw new Error(`${worktree} exists but is not a git worktree of this repository. Move or remove it.`);
    }
    run(worktree, ['switch', night]);
  } else run(real, ['worktree', 'add', worktree, night]);
  return { worktree, night };
}

// True when blueprint/<slug> or the user's features/<slug>/ already exists: a new job must not reuse either.
export function jobTaken(root, slug, stateHost = 'claude') {
  if (!SLUG.test(slug)) throw new Error(`Invalid job slug: ${slug}`);
  return branchExists(root, `blueprint/${slug}`) || existsSync(join(root, `.${stateHost}`, 'blueprint', 'features', slug));
}

// reuse: the branch was created by this run (resume or retry). Any other existing branch is never switched to.
export function startJob(worktree, night, slug, { reuse = false } = {}) {
  if (!SLUG.test(slug)) throw new Error(`Invalid job slug: ${slug}`);
  const branch = `blueprint/${slug}`;
  if (branchExists(worktree, branch)) {
    if (!reuse) throw new Error(`${branch} already exists and was not created by this run.`);
    run(worktree, ['switch', branch]);
  } else run(worktree, ['switch', '-c', branch, night]);
  return branch;
}

// Copied Blueprint state of either host is never job work, so it does not count as dirty or get committed.
const NOT_STATE = ['--', '.', ...STATE_FOLDERS.map(f => `:(exclude)${f}`)];

export function dirtyPaths(worktree) {
  return lineList(run(worktree, ['status', '--porcelain', ...NOT_STATE]).stdout);
}

export function isDirty(worktree) {
  return dirtyPaths(worktree).length > 0;
}

// `add -A` for job work only. An exclude pathspec naming an ignored path makes `git add` exit 1; ignored state is never added anyway.
function addJobWork(worktree) {
  const ignored = f => run(worktree, ['check-ignore', '-q', f], { allowFail: true }).status === 0;
  run(worktree, ['add', '-A', '--', '.', ...STATE_FOLDERS.filter(f => !ignored(f)).map(f => `:(exclude)${f}`)]);
}

export function saveWip(worktree, slug) {
  if (!isDirty(worktree)) return false;
  addJobWork(worktree);
  // --no-verify: a salvage commit on a job branch that never reaches the night branch; an unattended hook failure must not crash the runner.
  run(worktree, ['commit', '-q', '--no-verify', '-m', `wip: autopilot ${slug}`]);
  return true;
}

// Codex can edit a project's hook scripts and their config, and the runner's git runs outside the sandbox. So no
// project hook runs on Codex-written code: --no-verify alone still runs prepare-commit-msg and post-commit.
const NO_HOOKS = ['core.hooksPath', '/dev/null'];

// The same rule for every later git call of this process (switch, merge, wip commits), through git's own environment.
export function disableHooks(env = process.env) {
  const n = Number(env.GIT_CONFIG_COUNT) || 0;
  env[`GIT_CONFIG_KEY_${n}`] = NO_HOOKS[0];
  env[`GIT_CONFIG_VALUE_${n}`] = NO_HOOKS[1];
  env.GIT_CONFIG_COUNT = String(n + 1);
}

// The runner commits a finished Codex job itself (Codex gets no commit permission), without project hooks.
// When the commit fails the index is reset so the changes stay in the working tree for saveWip.
export function commitJob(worktree, slug, title) {
  if (!isDirty(worktree)) return 'nothing';
  addJobWork(worktree);
  const result = run(worktree, ['-c', NO_HOOKS.join('='), 'commit', '-q', '--no-verify', '-m', `feat: ${title}\n\nBlueprint Autopilot (Codex) · ${slug}`], { allowFail: true });
  if (result.status === 0) return 'committed';
  run(worktree, ['reset', '-q']);
  return 'failed';
}

export function changedPaths(worktree, night, branch) {
  return lineList(out(worktree, ['diff', '--name-only', `${night}...${branch}`]));
}

export function mergeJob(worktree, night, branch) {
  run(worktree, ['switch', night]);
  const result = run(worktree, ['merge', '--no-ff', '--no-edit', branch], { allowFail: true });
  if (result.status === 0) return 'merged';
  const merging = run(worktree, ['rev-parse', '--verify', '--quiet', 'MERGE_HEAD'], { allowFail: true }).status === 0;
  if (!merging) {
    const first = (result.stderr || result.stdout || '').split('\n').find(Boolean) ?? `exit ${result.status}`;
    throw new Error(`git merge --no-ff ${branch}: ${first}`);
  }
  run(worktree, ['merge', '--abort']);
  return 'conflict';
}

// ---- state sync (copy, never link) ----

const stateDir = (root, parts, create, stateHost) => {
  try { return stateDirectory(root, parts, create, stateHost); }
  catch (error) { if (!create && error.code === 'ENOENT') return null; throw error; }
};

function copyFile(from, to) {
  const data = readState(from);
  const file = openStateFile(to, constants.O_WRONLY | constants.O_CREAT | constants.O_TRUNC);
  try {
    if (fstatSync(file).nlink !== 1) throw new Error('Blueprint state must not link to another file.');
    writeSync(file, data);
  } finally { closeSync(file); }
}

function copyPath(from, to) {
  let info;
  try { info = lstatSync(from); } catch (error) { if (error.code === 'ENOENT') return; throw error; }
  if (info.isSymbolicLink()) return;
  if (info.isDirectory()) {
    try { mkdirSync(to, { mode: 0o700, recursive: true }); } catch (error) { if (error.code !== 'EEXIST') throw error; }
    if (!lstatSync(to).isDirectory()) throw new Error('Blueprint state must use real directories inside the project.');
    for (const name of readdirSync(from)) copyPath(join(from, name), join(to, name));
  } else if (info.isFile()) {
    copyFile(from, to);
  }
}

function lineCount(path) {
  try { return lineList(readState(path)).length; }
  catch (error) { if (error.code === 'ENOENT') return 0; throw error; }
}

function readCounters(root, stateHost) {
  const dir = stateDir(root, ['autopilot'], false, stateHost);
  if (!dir) return {};
  try {
    const parsed = JSON.parse(readState(join(dir, 'sync.json')));
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch (error) {
    if (error.code === 'ENOENT' || error instanceof SyntaxError) return {};
    throw error;
  }
}

function writeCounters(root, counters, stateHost) {
  const dir = stateDir(root, ['autopilot'], true, stateHost);
  const file = openStateFile(join(dir, 'sync.json'), constants.O_WRONLY | constants.O_CREAT | constants.O_TRUNC);
  try { writeSync(file, JSON.stringify(counters, null, 2) + '\n'); } finally { closeSync(file); }
}

function appendLines(path, text) {
  const file = openStateFile(path, constants.O_APPEND | constants.O_CREAT | constants.O_RDWR);
  try {
    if (fstatSync(file).nlink !== 1) throw new Error('Blueprint journals must not link to another file.');
    const data = Buffer.from(text);
    if (writeSync(file, data) !== data.length) throw new Error('Incomplete journal write. Retry the sync.');
  } finally { closeSync(file); }
}

export function syncIn(root, worktree, stateHost = 'claude') {
  const from = stateDir(root, [], false, stateHost);
  const to = stateDir(worktree, [], true, stateHost);
  if (from) {
    for (const name of ['profile.md', 'design-notes.md', 'goals', 'flows']) copyPath(join(from, name), join(to, name));
  }
  const counters = readCounters(root, stateHost);
  // Keep an existing counter: lines written by an earlier job whose syncOut never ran must still go out.
  for (const name of JOURNALS) if (!Number.isSafeInteger(counters[name])) counters[name] = lineCount(join(to, name));
  writeCounters(root, counters, stateHost);
}

export function syncOut(root, worktree, { slug, goals = false, stateHost = 'claude' } = {}) {
  const from = stateDir(worktree, [], false, stateHost);
  if (!from) return;
  const to = stateDir(root, [], true, stateHost);
  if (slug) {
    if (!SLUG.test(slug)) throw new Error(`Invalid job slug: ${slug}`);
    copyPath(join(from, 'features', slug), join(to, 'features', slug));
  }
  if (goals) copyPath(join(from, 'goals'), join(to, 'goals'));
  const counters = readCounters(root, stateHost);
  for (const name of JOURNALS) {
    let all;
    try { all = lineList(readState(join(from, name))); }
    catch (error) { if (error.code === 'ENOENT') continue; throw error; }
    const seen = Number.isSafeInteger(counters[name]) && counters[name] <= all.length ? counters[name] : 0;
    const fresh = all.slice(seen);
    if (fresh.length) {
      const target = join(to, name);
      const last = existsSync(target) ? readState(target) : '';
      appendLines(target, (last && !last.endsWith('\n') ? '\n' : '') + fresh.join('\n') + '\n');
    }
    counters[name] = all.length;
  }
  writeCounters(root, counters, stateHost);
}
