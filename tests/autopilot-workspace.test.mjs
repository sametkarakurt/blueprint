import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { spawnSync } from 'node:child_process';
import {
  changedPaths, commitJob, ensureWorktree, isDirty, mergeJob, saveWip, startJob, stateTracked, syncIn, syncOut,
  uncommitted,
} from '../plugins/blueprint/scripts/lib/autopilot-workspace.mjs';

const made = [];
after(() => { for (const dir of made) rmSync(dir, { recursive: true, force: true }); });

const git = (dir, ...args) => {
  const r = spawnSync('git', ['-C', dir, ...args], { encoding: 'utf8' });
  assert.equal(r.status, 0, `git ${args.join(' ')}: ${r.stderr}`);
  return r.stdout.trim();
};
const write = (path, text) => { mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, text); };
const lines = path => readFileSync(path, 'utf8').split('\n').filter(Boolean);

function repo() {
  const parent = realpathSync(mkdtempSync(join(tmpdir(), 'bp-ws-')));
  made.push(parent);
  const root = join(parent, 'app');
  mkdirSync(root);
  spawnSync('git', ['init', '-q', '-b', 'main', root]);
  git(root, 'config', 'user.name', 'Test');
  git(root, 'config', 'user.email', 'test@example.com');
  git(root, 'config', 'commit.gpgsign', 'false');
  // An empty hooks folder: the machine's global core.hooksPath must never run in tests.
  mkdirSync(join(parent, 'no-hooks'));
  git(root, 'config', 'core.hooksPath', join(parent, 'no-hooks'));
  write(join(root, '.gitignore'), '.claude/\n');
  write(join(root, 'a.txt'), 'one\ntwo\nthree\n');
  git(root, 'add', '.'); git(root, 'commit', '-q', '-m', 'first');
  write(join(root, 'b.txt'), 'b\n');
  git(root, 'add', '.'); git(root, 'commit', '-q', '-m', 'second');
  return root;
}

const DATE = '2026-12-22';

test('the worktree and night branch are created from the base tip and reused', () => {
  const root = repo();
  const first = ensureWorktree(root, 'main', DATE);
  assert.equal(first.worktree, join(dirname(root), `${basename(root)}-autopilot`));
  assert.equal(first.night, `blueprint/autopilot-${DATE}`);
  assert.equal(git(first.worktree, 'rev-parse', 'HEAD'), git(root, 'rev-parse', 'main'));
  assert.equal(git(first.worktree, 'branch', '--show-current'), first.night);
  const second = ensureWorktree(root, 'main', DATE);
  assert.deepEqual(second, first);
  assert.equal(git(root, 'branch', '--show-current'), 'main');
});

test('uncommitted user changes stay untouched and are reported', () => {
  const root = repo();
  write(join(root, 'a.txt'), 'edited\n');
  write(join(root, 'new.txt'), 'new\n');
  const { worktree } = ensureWorktree(root, 'main', DATE);
  const report = uncommitted(root);
  assert.equal(report.length, 2);
  assert.ok(report.some(l => l.includes('a.txt')) && report.some(l => l.includes('new.txt')));
  assert.equal(isDirty(worktree), false);
  assert.equal(existsSync(join(worktree, 'new.txt')), false);
  assert.equal(readFileSync(join(root, 'a.txt'), 'utf8'), 'edited\n');
  assert.equal(readFileSync(join(worktree, 'a.txt'), 'utf8'), 'one\ntwo\nthree\n');
});

test('a tracked blueprint state is detected', () => {
  const root = repo();
  assert.equal(stateTracked(root), false);
  write(join(root, '.claude/blueprint/profile.md'), 'p\n');
  assert.equal(stateTracked(root), false);
  git(root, 'add', '-f', '.claude/blueprint/profile.md');
  assert.equal(stateTracked(root), true);
});

test('a job branch starts at the night tip and is merged with --no-ff', () => {
  const root = repo();
  const { worktree, night } = ensureWorktree(root, 'main', DATE);
  const branch = startJob(worktree, night, 'job-one');
  assert.equal(branch, 'blueprint/job-one');
  assert.equal(git(worktree, 'rev-parse', 'HEAD'), git(worktree, 'rev-parse', night));
  write(join(worktree, 'one.txt'), '1\n');
  git(worktree, 'add', '.'); git(worktree, 'commit', '-q', '-m', 'job one');
  assert.equal(mergeJob(worktree, night, branch), 'merged');
  assert.equal(git(worktree, 'branch', '--show-current'), night);
  const parents = git(worktree, 'log', '-1', '--format=%P', night).split(' ');
  assert.equal(parents.length, 2);
  assert.ok(existsSync(join(worktree, 'one.txt')));
  assert.throws(() => startJob(worktree, night, 'job-one'), /not created by this run/);
  assert.equal(git(worktree, 'branch', '--show-current'), night);
  assert.equal(startJob(worktree, night, 'job-one', { reuse: true }), branch);
  assert.equal(git(worktree, 'branch', '--show-current'), branch);
});

test('a conflicting merge is aborted and leaves the night branch unchanged', () => {
  const root = repo();
  const { worktree, night } = ensureWorktree(root, 'main', DATE);
  const a = startJob(worktree, night, 'job-a');
  write(join(worktree, 'a.txt'), 'A\ntwo\nthree\n');
  git(worktree, 'add', '.'); git(worktree, 'commit', '-q', '-m', 'a');
  const b = startJob(worktree, night, 'job-b');
  write(join(worktree, 'a.txt'), 'B\ntwo\nthree\n');
  git(worktree, 'add', '.'); git(worktree, 'commit', '-q', '-m', 'b');
  assert.equal(mergeJob(worktree, night, a), 'merged');
  const head = git(worktree, 'rev-parse', night);
  assert.equal(mergeJob(worktree, night, b), 'conflict');
  assert.equal(git(worktree, 'rev-parse', night), head);
  assert.equal(isDirty(worktree), false);
  assert.equal(readFileSync(join(worktree, 'a.txt'), 'utf8'), 'A\ntwo\nthree\n');
});

test('leftover changes are saved as a wip commit on the job branch', () => {
  const root = repo();
  const { worktree, night } = ensureWorktree(root, 'main', DATE);
  const branch = startJob(worktree, night, 'job-w');
  assert.equal(saveWip(worktree, 'job-w'), false);
  write(join(worktree, 'half.txt'), 'x\n');
  assert.equal(isDirty(worktree), true);
  assert.equal(saveWip(worktree, 'job-w'), true);
  assert.equal(git(worktree, 'log', '-1', '--format=%s', branch), 'wip: autopilot job-w');
  assert.equal(isDirty(worktree), false);
});

test('saveWip works when copied blueprint state is gitignored', () => {
  const root = repo();
  const { worktree, night } = ensureWorktree(root, 'main', DATE);
  const branch = startJob(worktree, night, 'job-i');
  write(join(worktree, '.claude/blueprint/profile.md'), 'p\n');
  write(join(worktree, 'half.txt'), 'x\n');
  assert.equal(saveWip(worktree, 'job-i'), true);
  assert.deepEqual(git(worktree, 'show', '--name-only', '--format=', branch).split('\n'), ['half.txt']);
  assert.equal(isDirty(worktree), false);
});

test('changedPaths lists only the job branch changes', () => {
  const root = repo();
  const { worktree, night } = ensureWorktree(root, 'main', DATE);
  const x = startJob(worktree, night, 'job-x');
  write(join(worktree, 'x.txt'), 'x\n');
  git(worktree, 'add', '.'); git(worktree, 'commit', '-q', '-m', 'x');
  git(worktree, 'switch', '-q', night);
  write(join(worktree, 'other.txt'), 'o\n');
  git(worktree, 'add', '.'); git(worktree, 'commit', '-q', '-m', 'night moves');
  assert.deepEqual(changedPaths(worktree, night, x), ['x.txt']);
});

test('syncIn copies profile, notes, goals and flows; syncOut brings back the feature and only new metric lines', () => {
  const root = repo();
  const bp = join(root, '.claude/blueprint');
  write(join(bp, 'profile.md'), 'profile\n');
  write(join(bp, 'design-notes.md'), 'notes\n');
  write(join(bp, 'goals/list.json'), '{"goals":[]}\n');
  write(join(bp, 'flows/signup/map.md'), 'map\n');
  write(join(bp, 'metrics.jsonl'), '{"n":1}\n');
  const { worktree } = ensureWorktree(root, 'main', DATE);
  const wbp = join(worktree, '.claude/blueprint');
  write(join(wbp, 'metrics.jsonl'), '{"n":1}\n');
  syncIn(root, worktree);
  assert.equal(readFileSync(join(wbp, 'profile.md'), 'utf8'), 'profile\n');
  assert.equal(readFileSync(join(wbp, 'design-notes.md'), 'utf8'), 'notes\n');
  assert.equal(readFileSync(join(wbp, 'goals/list.json'), 'utf8'), '{"goals":[]}\n');
  assert.equal(readFileSync(join(wbp, 'flows/signup/map.md'), 'utf8'), 'map\n');
  write(join(wbp, 'metrics.jsonl'), '{"n":1}\n{"n":2}\n{"n":3}\n');
  write(join(wbp, 'features/job-a/result.json'), '{"ok":true}\n');
  write(join(wbp, 'goals/list.json'), '{"goals":["done"]}\n');
  syncOut(root, worktree, { slug: 'job-a' });
  assert.equal(readFileSync(join(bp, 'features/job-a/result.json'), 'utf8'), '{"ok":true}\n');
  assert.deepEqual(lines(join(bp, 'metrics.jsonl')), ['{"n":1}', '{"n":2}', '{"n":3}']);
  assert.equal(readFileSync(join(bp, 'goals/list.json'), 'utf8'), '{"goals":[]}\n');
  syncOut(root, worktree, { slug: 'job-a', goals: true });
  assert.deepEqual(lines(join(bp, 'metrics.jsonl')), ['{"n":1}', '{"n":2}', '{"n":3}']);
  assert.equal(readFileSync(join(bp, 'goals/list.json'), 'utf8'), '{"goals":["done"]}\n');
  assert.equal(existsSync(join(bp, 'autopilot/sync.json')), true);
  // missing sources are skipped silently
  syncOut(root, worktree, { slug: 'no-such-job' });
});

const setup = () => {
  const root = repo();
  const { worktree } = ensureWorktree(root, 'main', DATE);
  return { root, worktree, bp: join(root, '.claude/blueprint'), wbp: join(worktree, '.claude/blueprint') };
};

test('lines written before a skipped syncOut still arrive exactly once', () => {
  const { root, worktree, bp, wbp } = setup();
  syncIn(root, worktree);
  write(join(wbp, 'metrics.jsonl'), '{"n":1}\n{"n":2}\n');
  syncIn(root, worktree);
  syncOut(root, worktree, {});
  syncOut(root, worktree, {});
  assert.deepEqual(lines(join(bp, 'metrics.jsonl')), ['{"n":1}', '{"n":2}']);
});

test('a counter larger than the worktree journal neither throws nor duplicates', () => {
  const { root, worktree, bp, wbp } = setup();
  write(join(bp, 'autopilot/sync.json'), '{"metrics.jsonl":9}\n');
  write(join(wbp, 'metrics.jsonl'), '{"n":1}\n');
  syncOut(root, worktree, {});
  syncOut(root, worktree, {});
  assert.deepEqual(lines(join(bp, 'metrics.jsonl')), ['{"n":1}']);
});

test('a worktree journal without a trailing newline and goals.jsonl are synced', () => {
  const { root, worktree, bp, wbp } = setup();
  write(join(bp, 'goals.jsonl'), '{"g":0}');
  syncIn(root, worktree);
  write(join(wbp, 'goals.jsonl'), '{"g":1}');
  syncOut(root, worktree, {});
  assert.deepEqual(lines(join(bp, 'goals.jsonl')), ['{"g":0}', '{"g":1}']);
  write(join(wbp, 'metrics.jsonl'), '{"n":1}\n{"n":2}');
  syncOut(root, worktree, {});
  assert.deepEqual(lines(join(bp, 'metrics.jsonl')), ['{"n":1}', '{"n":2}']);
});

test('a sibling directory that is not a worktree is refused', () => {
  const root = repo();
  const dir = join(dirname(root), `${basename(root)}-autopilot`);
  mkdirSync(dir);
  assert.throws(() => ensureWorktree(root, 'main', DATE), /not a git worktree/);
  assert.equal(git(root, 'branch', '--show-current'), 'main');
});

test('saveWip commits job files but not copied blueprint state', () => {
  const root = repo();
  git(root, 'rm', '-q', '--cached', '.gitignore');
  write(join(root, '.gitignore'), 'node_modules/\n');
  git(root, 'add', '.'); git(root, 'commit', '-q', '-m', 'no ignore');
  const { worktree, night } = ensureWorktree(root, 'main', DATE);
  const branch = startJob(worktree, night, 'job-s');
  write(join(worktree, '.claude/blueprint/profile.md'), 'p\n');
  assert.equal(saveWip(worktree, 'job-s'), false);
  write(join(worktree, 'work.txt'), 'w\n');
  assert.equal(saveWip(worktree, 'job-s'), true);
  assert.deepEqual(git(worktree, 'show', '--name-only', '--format=', branch).split('\n'), ['work.txt']);
});

test('saveWip excludes both state folders', () => {
  for (const ignore of ['', '.claude/\n', '.codex/\n', '.claude/\n.codex/\n']) {
    const root = repo();
    write(join(root, '.gitignore'), ignore);
    git(root, 'add', '.'); git(root, 'commit', '-q', '--allow-empty', '-m', 'ignore');
    const { worktree, night } = ensureWorktree(root, 'main', DATE);
    const branch = startJob(worktree, night, 'job-b');
    write(join(worktree, '.claude/blueprint/x'), 'x\n');
    write(join(worktree, '.codex/blueprint/y'), 'y\n');
    assert.equal(saveWip(worktree, 'job-b'), false, `ignore: ${JSON.stringify(ignore)}`);
    write(join(worktree, 'work.txt'), 'w\n');
    assert.equal(saveWip(worktree, 'job-b'), true);
    assert.deepEqual(git(worktree, 'show', '--name-only', '--format=', branch).split('\n'), ['work.txt']);
  }
});

test('a missing worktree of our own is re-registered without pruning unrelated ones', () => {
  const root = repo();
  const other = join(dirname(root), 'baska');
  git(root, 'worktree', 'add', '-q', '-b', 'baska', other);
  rmSync(other, { recursive: true, force: true });
  const first = ensureWorktree(root, 'main', DATE);
  rmSync(first.worktree, { recursive: true, force: true });
  const again = ensureWorktree(root, 'main', DATE);
  assert.deepEqual(again, first);
  assert.equal(git(again.worktree, 'branch', '--show-current'), first.night);
  const listed = git(root, 'worktree', 'list', '--porcelain');
  assert.ok(listed.includes(`worktree ${other}`), listed);
});

test('commitJob commits project changes with the autopilot message', () => {
  const root = repo();
  write(join(root, 'src/a.txt'), 'x\n');
  write(join(root, '.codex/blueprint/features/x/result.json'), '{}\n');
  assert.equal(commitJob(root, 'arama', 'Arama'), 'committed');
  assert.equal(git(root, 'log', '-1', '--format=%s'), 'feat: Arama');
  assert.equal(git(root, 'log', '-1', '--format=%b'), 'Blueprint Autopilot (Codex) · arama');
  assert.equal(git(root, 'show', '--name-only', '--format=', 'HEAD'), 'src/a.txt');
});

test('commitJob reports nothing when only state changed', () => {
  const root = repo();
  const before = git(root, 'rev-parse', 'HEAD');
  write(join(root, '.codex/blueprint/features/x/result.json'), '{}\n');
  assert.equal(commitJob(root, 'arama', 'Arama'), 'nothing');
  assert.equal(git(root, 'rev-parse', 'HEAD'), before);
});

test('the runner commit skips every project hook, even a failing one', () => {
  const root = repo();
  // An explicit hooksPath keeps the test independent of any global core.hooksPath.
  const hooks = join(root, '.git/test-hooks');
  git(root, 'config', 'core.hooksPath', hooks);
  const ran = join(dirname(root), 'hook-ran.txt');
  write(join(hooks, 'pre-commit'), '#!/bin/sh\nexit 1\n');
  for (const name of ['prepare-commit-msg', 'commit-msg', 'post-commit']) write(join(hooks, name), `#!/bin/sh\necho ${name} >> "${ran}"\n`);
  for (const name of ['pre-commit', 'prepare-commit-msg', 'commit-msg', 'post-commit']) chmodSync(join(hooks, name), 0o755);
  write(join(root, 'src/a.txt'), 'x\n');
  assert.equal(commitJob(root, 'arama', 'Arama'), 'committed');
  assert.equal(git(root, 'log', '-1', '--format=%s'), 'feat: Arama');
  assert.equal(git(root, 'status', '--porcelain'), '');
  assert.ok(!existsSync(ran), existsSync(ran) ? readFileSync(ran, 'utf8') : '');
});

test('a commit that fails for another reason leaves the job uncommitted for saveWip', () => {
  const root = repo();
  // Signing with a program that always fails: the commit itself fails, no hook involved.
  git(root, 'config', 'commit.gpgsign', 'true');
  git(root, 'config', 'gpg.program', 'false');
  write(join(root, 'src/a.txt'), 'x\n');
  const before = git(root, 'rev-parse', 'HEAD');
  assert.equal(commitJob(root, 'arama', 'Arama'), 'failed');
  assert.equal(git(root, 'rev-parse', 'HEAD'), before);
  assert.equal(git(root, 'diff', '--cached', '--name-only'), '');
  git(root, 'config', 'commit.gpgsign', 'false');
  assert.equal(saveWip(root, 'arama'), true);
  assert.equal(git(root, 'log', '-1', '--format=%s'), 'wip: autopilot arama');
});
