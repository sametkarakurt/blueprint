import { test, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import {
  existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, unlinkSync, utimesSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..');
const runner = join(repoRoot, 'plugins/blueprint/scripts/autopilot.mjs');
const fake = join(repoRoot, 'tests/fixtures/fake-claude.mjs');
const GOALS = [['sifre-sifirlama', 'Şifre sıfırlama'], ['favoriler', 'Favori tarifler'], ['arama', 'Arama']];

const made = [];
after(() => { for (const dir of made) rmSync(dir, { recursive: true, force: true }); });

let root, userState, marker;

const git = (dir, ...args) => {
  const r = spawnSync('git', ['-C', dir, ...args], { encoding: 'utf8' });
  assert.equal(r.status, 0, `git ${args.join(' ')}: ${r.stderr}`);
  return r.stdout.trim();
};
const write = (path, text) => { mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, text); };

function setup(goalCount = 2) {
  const parent = realpathSync(mkdtempSync(join(tmpdir(), 'bp-ap-')));
  made.push(parent);
  root = join(parent, 'app');
  mkdirSync(root);
  spawnSync('git', ['init', '-q', '-b', 'main', root]);
  git(root, 'config', 'user.name', 'Test');
  git(root, 'config', 'user.email', 'test@example.com');
  git(root, 'config', 'commit.gpgsign', 'false');
  // An empty hooks folder: the machine's global core.hooksPath must never run in tests.
  mkdirSync(join(parent, 'no-hooks'));
  git(root, 'config', 'core.hooksPath', join(parent, 'no-hooks'));
  write(join(root, '.gitignore'), '.claude/\n');
  write(join(root, 'README.md'), 'app\n');
  git(root, 'add', '.');
  git(root, 'commit', '-q', '-m', 'first');
  userState = join(root, '.claude', 'blueprint');
  write(join(userState, 'profile.md'), '# Profil\n');
  write(join(userState, 'design-notes.md'), '# Notlar\n');
  const goals = GOALS.slice(0, goalCount).map(([id, title]) => ({
    id, title, source: 'kod', evidence: `src/${id}.tsx:1`, priority: 2, status: 'yok', flows: [], skipped: [],
  }));
  write(join(userState, 'goals', 'list.json'),
    JSON.stringify({ source: 'kod', doc: null, updated: '2026-12-22', file_hashes: {}, goals }, null, 2));
  marker = join(parent, 'calls.txt');
}
beforeEach(() => setup());

const env = (mode, extra = {}) => {
  const e = {
    ...process.env, BLUEPRINT_CLAUDE_BIN: fake, BLUEPRINT_AUTOPILOT_NO_SLEEP: '1', BLUEPRINT_AUTOPILOT_NO_CAFFEINATE: '1',
    FAKE_MODE: mode, FAKE_MARKER: marker, ...extra,
  };
  delete e.BLUEPRINT_AUTOPILOT_CAFFEINATED;
  return e;
};
const run = (mode, args = [], extra = {}) =>
  spawnSync(process.execPath, [runner, '--root', root, ...args], { encoding: 'utf8', env: env(mode, extra), timeout: 60000 });
function start(mode, extra = {}) {
  const child = spawn(process.execPath, [runner, '--root', root], { env: env(mode, extra), stdio: ['ignore', 'pipe', 'pipe'] });
  let out = '';
  child.stdout.on('data', d => { out += d; });
  child.stderr.on('data', d => { out += d; });
  const done = new Promise(resolve => child.on('close', (code, signal) => resolve({ code, signal, out })));
  return { child, done };
}
async function until(check, ms = 10000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    try { if (check()) return; } catch { /* not there yet */ }
    await new Promise(r => setTimeout(r, 50));
  }
  throw new Error('timed out waiting');
}

const statePath = () => join(userState, 'autopilot', 'state.json');
const state = () => JSON.parse(readFileSync(statePath(), 'utf8'));
const jobs = () => state().jobs;
const calls = () => (existsSync(marker) ? readFileSync(marker, 'utf8').split('\n').filter(Boolean) : []);
const resetCalls = () => { for (const f of [marker, `${marker}.n`]) if (existsSync(f)) unlinkSync(f); };
const report = () => readFileSync(join(userState, 'autopilot', 'report.md'), 'utf8');
const mergesOnNight = () => Number(git(root, 'rev-list', '--merges', '--count', state().night_branch));
const lastCommitOn = branch => git(root, 'log', '-1', '--format=%s', branch);
const worktreeOf = () => join(dirname(root), `${basename(root)}-autopilot`);
const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

test('two finished jobs are merged into the night branch and reported', () => {
  const r = run('ok,ok,goals');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.deepEqual(jobs().map(j => j.status), ['done', 'done']);
  assert.equal(mergesOnNight(), 2);
  assert.match(report(), /^Biten 2 /m);
  assert.ok(existsSync(join(userState, 'features', 'sifre-sifirlama', 'result.json')));
  assert.equal(jobs()[0].assumptions, 2);
  assert.equal(jobs()[0].model_reason, 'Feature işi: tek uygulama, orta kapsam');
  // The user's checkout stays on main and untouched.
  assert.equal(git(root, 'branch', '--show-current'), 'main');
  assert.equal(git(root, 'status', '--porcelain'), '');
  assert.ok(!existsSync(join(root, 'src')));
  // Goals refresh was synced back: the first goal is now var.
  const list = JSON.parse(readFileSync(join(userState, 'goals', 'list.json'), 'utf8'));
  assert.equal(list.goals[0].status, 'var');
  assert.match(readFileSync(join(userState, 'autopilot', 'runner.log'), 'utf8'), /^\d{4}-\d{2}-\d{2}T\S+ sifre-sifirlama \S/m);
});

test('a limit waits and resumes the same session', () => {
  const r = run('limit,ok,ok,goals');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const first = calls()[0].match(/--resume (\S+)/);
  assert.equal(first, null);
  assert.match(calls()[1], /--resume sess-/);
  assert.match(calls()[1], /Limit yenilendi\. Aynı Blueprint işine kaldığın yerden, otomatik modda devam et\./);
  assert.equal(state().limit_waits.length, 1);
  assert.equal(jobs()[0].status, 'done');
  assert.equal(jobs()[0].attempts, 0);
});

test('a crash is retried once in the same session, then marked failed', () => {
  const r = run('crash,crash,ok,goals');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(calls().length, 4);
  assert.equal(jobs()[0].status, 'failed');
  assert.ok(jobs()[0].reason);
  assert.equal(jobs()[1].status, 'done');
  assert.match(report(), /## Sana kaldı\n- Şifre sıfırlama — /);
});

test('a stale result.json does not count as done', () => {
  const night = `blueprint/autopilot-${today()}`;
  git(root, 'worktree', 'add', '-q', '-b', night, worktreeOf(), 'main');
  const stale = join(worktreeOf(), '.claude', 'blueprint', 'features', 'sifre-sifirlama', 'result.json');
  write(stale, JSON.stringify({ slug: 'sifre-sifirlama', outcome: 'done', mode: 'otomatik', assumptions: 0 }));
  const old = new Date('2020-01-01T00:00:00Z');
  utimesSync(stale, old, old);
  const r = run('crash,crash,ok,goals');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(jobs()[0].status, 'failed');
  assert.equal(jobs()[1].status, 'done');
  assert.equal(mergesOnNight(), 1);
});

test('a risky diff is kept off the night branch as needs_review', () => {
  const r = run('risky,ok,goals');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(jobs()[0].status, 'needs_review');
  assert.match(jobs()[0].reason, /db\/migrations\/sifre-sifirlama\.sql/);
  assert.equal(mergesOnNight(), 1);
});

test('a stopped job keeps its stop reason and is not merged', () => {
  const r = run('stopped,ok,goals');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(jobs()[0].status, 'stopped');
  assert.equal(jobs()[0].reason, 'onay gerekiyor: ödeme');
  assert.equal(mergesOnNight(), 1);
  assert.equal(state().consecutive_failures, 0);
});

test('leftover changes from a failed job become a wip commit and the run goes on', () => {
  const r = run('dirty,dirty,ok,goals');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(lastCommitOn('blueprint/sifre-sifirlama'), /^wip: autopilot sifre-sifirlama/);
  assert.equal(jobs()[0].status, 'failed');
  assert.equal(jobs()[1].status, 'done');
  // The one retry resumes the same session with the continue prompt.
  assert.doesNotMatch(calls()[0], /--resume/);
  assert.match(calls()[1], /^-p Önceki deneme yarıda kaldı\. Aynı Blueprint işine kaldığın yerden, otomatik modda devam et\. --resume sess-/);
});

test('a failed --resume falls back to one fresh session with the same request', () => {
  const r = run('limit,crash,ok,ok,goals');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(calls()[1], /--resume sess-/);
  assert.doesNotMatch(calls()[2], /--resume/);
  assert.match(calls()[2], /^-p \/blueprint:feature Şifre sıfırlama .*slug=sifre-sifirlama mod=otomatik /);
  assert.equal(jobs()[0].status, 'done');
  assert.equal(jobs()[0].attempts, 1);
});

test('the fresh fallback uses up the retry budget', () => {
  const r = run('limit,crash,crash,ok,goals');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(calls().length, 5);
  assert.doesNotMatch(calls()[2], /--resume/);
  assert.equal(jobs()[0].status, 'failed');
  assert.equal(jobs()[0].attempts, 1);
  assert.equal(jobs()[1].status, 'done');
});

test('a reset time already in the past backs off instead of spinning', () => {
  const r = run('limit-past,ok,ok,goals');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(state().limit_waits.length, 1);
  assert.equal(state().limit_waits[0].minutes, 30);
  assert.equal(jobs()[0].status, 'done');
  assert.equal(calls().length, 4);
});

test('leftovers of a Goals refresh go to a side branch, not the night branch', () => {
  const r = run('ok,ok,goals-dirty,ok,goals');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.deepEqual(jobs().map(j => [j.id, j.status]), [['sifre-sifirlama', 'done'], ['favoriler', 'done'], ['yeni-is', 'done']]);
  const night = state().night_branch;
  const side = night.replace('blueprint/autopilot-', 'blueprint/autopilot-goals-');
  const files = branch => git(root, 'ls-tree', '-r', '--name-only', branch).split('\n');
  assert.ok(!files(night).includes('src/goals-artigi.txt'));
  assert.ok(files(side).includes('src/goals-artigi.txt'));
  assert.ok(!files('blueprint/yeni-is').includes('src/goals-artigi.txt'));
  assert.ok(files(night).includes('src/yeni-is.txt'));
  assert.match(lastCommitOn(side), /^wip: autopilot goals/);
  assert.match(readFileSync(join(userState, 'autopilot', 'runner.log'), 'utf8'), new RegExp(`goals: kalan değişiklikler ${side} dalına kaydedildi`));
});

test('three failures in a row stop the runner', () => {
  setup(3);
  const r = run('stopped,stopped,stopped');
  assert.equal(r.status, 3, r.stdout + r.stderr);
  assert.deepEqual(jobs().map(j => j.status), ['stopped', 'stopped', 'stopped']);
  assert.equal(state().consecutive_failures, 3);
  assert.equal(calls().length, 3);
  const rows = readFileSync(join(userState, 'autopilot.jsonl'), 'utf8').trim().split('\n');
  assert.equal(rows.length, 1);
  assert.deepEqual(JSON.parse(rows[0]).counts, { stopped: 3 });
});

test('limit waits do not count as failures', () => {
  const r = run('limit,limit,limit,ok,ok,goals');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(state().consecutive_failures, 0);
  assert.equal(state().limit_waits.length, 3);
  assert.deepEqual(jobs().map(j => j.status), ['done', 'done']);
});

test('a restart resumes the running job with its session id', async () => {
  const first = start('hang', { FAKE_HANG_MS: '20000' });
  await until(() => jobs()[0].session_id);
  const id = jobs()[0].session_id;
  first.child.kill('SIGINT');
  const r1 = await first.done;
  assert.equal(r1.code, 130, r1.out);
  assert.equal(jobs()[0].status, 'running');
  assert.equal(jobs()[0].session_id, id);
  assert.ok(!existsSync(join(userState, 'autopilot', 'runner.lock')));
  resetCalls();
  const r2 = run('ok,ok,goals');
  assert.equal(r2.status, 0, r2.stdout + r2.stderr);
  assert.match(calls()[0], new RegExp(`--resume ${id}`));
  assert.equal(calls().length, 3);
  assert.deepEqual(jobs().map(j => j.status), ['done', 'done']);
});

test('a second runner exits while the first is alive', async () => {
  const first = start('hang', { FAKE_HANG_MS: '20000' });
  try {
    await until(() => jobs()[0].session_id);
    const second = run('ok', [], { FAKE_MARKER: `${marker}-second` });
    assert.equal(second.status, 2, second.stdout + second.stderr);
    assert.match(second.stdout + second.stderr, new RegExp(`zaten çalışıyor \\(pid ${first.child.pid}\\)`));
    assert.ok(!existsSync(`${marker}-second`));
  } finally {
    first.child.kill('SIGINT');
    await first.done;
  }
});

test('a live codex runner on the same project stops the claude runner before git', () => {
  write(join(root, '.codex', 'blueprint', 'autopilot', 'runner.lock'), JSON.stringify({ pid: process.pid, started_at: '2026-12-22T22:00:00Z' }));
  const r = run('ok,ok,goals');
  assert.equal(r.status, 2, r.stdout + r.stderr);
  assert.match(r.stderr, new RegExp(`^Codex Autopilot bu projede zaten çalışıyor \\(pid ${process.pid}\\); ikisi aynı anda çalışamaz\\.$`, 'm'));
  assert.ok(!existsSync(marker));
  assert.ok(!existsSync(worktreeOf()));
  assert.equal(git(root, 'branch', '--list', 'blueprint/*'), '');
  assert.ok(!existsSync(join(userState, 'autopilot', 'runner.lock')));
});

test("a dead codex runner's lock does not block the claude runner", () => {
  write(join(root, '.codex', 'blueprint', 'autopilot', 'runner.lock'), JSON.stringify({ pid: 2 ** 22 + 12345, started_at: '2026-12-21T22:00:00Z' }));
  const r = run('ok,ok,goals');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.deepEqual(jobs().map(j => j.status), ['done', 'done']);
});

test("a dead runner's lock is taken over", () => {
  write(join(userState, 'autopilot', 'runner.lock'), JSON.stringify({ pid: 2 ** 22 + 12345, started_at: '2026-12-21T22:00:00Z' }));
  const r = run('ok,ok,goals');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.deepEqual(jobs().map(j => j.status), ['done', 'done']);
  assert.ok(!existsSync(join(userState, 'autopilot', 'runner.lock')));
});

test('every claude call is in auto mode and cannot ask or push', () => {
  write(join(userState, 'autopilot', 'config.json'), JSON.stringify({ allowedTools: ['Bash(make test:*)'] }));
  const r = run('ok,ok,goals');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(calls().length, 3);
  for (const c of calls()) {
    assert.match(c, /--permission-mode auto/);
    assert.match(c, /--output-format stream-json --verbose/);
    assert.match(c, /--allowedTools Read Edit Write Glob Grep Agent .*Bash\(make test:\*\)/);
    assert.match(c, /--disallowedTools.*AskUserQuestion.*Bash\(git push:\*\)/);
    assert.match(c, /--permission-prompts none/);
    const denied = c.slice(c.indexOf('--disallowedTools'));
    for (const tool of ['npm publish', 'pnpm publish', 'yarn publish', 'npm login', 'curl', 'wget', 'ssh', 'scp', 'rsync',
      'git -C * push', 'git -C * merge', 'git -C * rebase', 'git -C * checkout', 'git -C * switch']) {
      assert.ok(denied.includes(`Bash(${tool}:*)`), tool);
    }
    assert.doesNotMatch(c, /dangerously/);
  }
  assert.match(calls()[0], /--model sonnet --effort medium/);
  assert.match(calls()[0], /^-p \/blueprint:feature Şifre sıfırlama — kanıt: src\/sifre-sifirlama\.tsx:1 slug=sifre-sifirlama mod=otomatik /);
  assert.match(calls().at(-1), /^-p \/blueprint:goals mod=otomatik .*--model sonnet --effort low/);
  assert.match(calls().at(-1), /--disallowedTools.*Bash\(git commit:\*\)/);
  assert.doesNotMatch(calls()[0], /--disallowedTools.*Bash\(git commit:\*\)/);
});

test('a tracked blueprint state stops before anything runs', () => {
  git(root, 'add', '-f', '.claude/blueprint/profile.md');
  git(root, 'commit', '-q', '-m', 'track state');
  const r = run('ok,ok,goals');
  assert.equal(r.status, 4, r.stdout + r.stderr);
  assert.ok(!existsSync(marker));
  assert.ok(!existsSync(statePath()));
  assert.ok(!existsSync(worktreeOf()));
});

test('a missing goal list stops before anything runs', () => {
  rmSync(join(userState, 'goals'), { recursive: true });
  const r = run('ok');
  assert.equal(r.status, 4, r.stdout + r.stderr);
  assert.ok(!existsSync(marker));
});

test('--dry-run prints the queue and writes nothing', () => {
  const r = run('ok,ok,goals', ['--dry-run']);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.ok(!existsSync(statePath()));
  assert.ok(!existsSync(join(userState, 'autopilot')));
  assert.ok(!existsSync(marker));
  assert.ok(!existsSync(worktreeOf()));
  assert.match(r.stdout, /sifre-sifirlama/);
  assert.match(r.stdout, /favoriler/);
});

test('an existing user branch for a new job is held and left untouched', () => {
  git(root, 'switch', '-q', '-c', 'blueprint/sifre-sifirlama');
  write(join(root, 'src', 'kendi.txt'), 'benim\n');
  git(root, 'add', '.');
  git(root, 'commit', '-q', '-m', 'kendi işim');
  git(root, 'switch', '-q', 'main');
  const tip = git(root, 'rev-parse', 'blueprint/sifre-sifirlama');
  const r = run('ok,goals');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.deepEqual(jobs().map(j => [j.status, j.reason ?? null]),
    [['held', 'dal/kayıt zaten var: blueprint/sifre-sifirlama'], ['done', null]]);
  assert.equal(jobs()[0].branch, undefined);
  assert.equal(git(root, 'rev-parse', 'blueprint/sifre-sifirlama'), tip);
  const night = state().night_branch;
  assert.ok(!git(root, 'ls-tree', '-r', '--name-only', night).split('\n').includes('src/kendi.txt'));
  assert.equal(state().consecutive_failures, 0);
  assert.match(report(), /## Sana kaldı\n- Şifre sıfırlama — dal\/kayıt zaten var: blueprint\/sifre-sifirlama/);
});

test('a job branch checked out in the user checkout is held and the run goes on', () => {
  git(root, 'switch', '-q', '-c', 'blueprint/sifre-sifirlama');
  const r = run('ok,goals', ['--base', 'main']);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.deepEqual(jobs().map(j => j.status), ['held', 'done']);
  assert.equal(git(root, 'branch', '--show-current'), 'blueprint/sifre-sifirlama');
  assert.equal(calls().length, 2);
});

test("an existing user feature record is held and its result.json stays byte-identical", () => {
  const path = join(userState, 'features', 'sifre-sifirlama', 'result.json');
  write(path, '{"slug":"sifre-sifirlama","outcome":"done","mode":"etkileşimli"}');
  const before = readFileSync(path);
  const r = run('ok,goals');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(jobs()[0].status, 'held');
  assert.equal(jobs()[0].reason, 'dal/kayıt zaten var: blueprint/sifre-sifirlama');
  assert.ok(readFileSync(path).equals(before));
  assert.equal(calls().length, 2);
});

test('a done job with unverified or failed criteria needs review and is not merged', () => {
  const r = run('unverified,failing,goals');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.deepEqual(jobs().map(j => [j.status, j.reason]), [
    ['needs_review', 'doğrulanmayan kriterler: silme onayı ekranı'],
    ['needs_review', 'başarısız kriterler: boş liste mesajı'],
  ]);
  assert.deepEqual(jobs()[1].failed, ['boş liste mesajı']);
  assert.equal(mergesOnNight(), 0);
  assert.equal(state().consecutive_failures, 0);
});

test('a silent claude call is killed by the watchdog and counts as a crash', () => {
  const r = run('hang,hang,ok,goals', [], { BLUEPRINT_AUTOPILOT_IDLE_MS: '300', FAKE_HANG_MS: '20000' });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(calls().length, 4);
  assert.match(calls()[1], /--resume sess-/);
  assert.equal(jobs()[0].status, 'failed');
  assert.equal(jobs()[0].attempts, 1);
  assert.match(jobs()[0].reason, /sessiz kaldı/);
  assert.equal(jobs()[1].status, 'done');
});

test('three fast failures without a result are treated as a probable limit once', () => {
  setup(3);
  const r = run('crash,crash,crash,crash,crash,crash,ok,ok,ok,goals');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(state().limit_waits.length, 1);
  assert.equal(state().limit_waits[0].minutes, 30);
  assert.deepEqual(jobs().map(j => [j.status, j.attempts, j.limit_requeued]), [
    ['done', 0, true], ['done', 0, true], ['done', 0, true],
  ]);
  assert.equal(mergesOnNight(), 3);
  assert.match(readFileSync(join(userState, 'autopilot', 'runner.log'), 'utf8'), /olası limit: 30 dk bekleniyor/);
});

test('a second round of fast failures stops the runner', () => {
  setup(3);
  const r = run(Array(12).fill('crash').join(','));
  assert.equal(r.status, 3, r.stdout + r.stderr);
  assert.equal(calls().length, 12);
  assert.equal(state().limit_waits.length, 1);
  assert.deepEqual(jobs().map(j => j.status), ['failed', 'failed', 'failed']);
});

test('leftovers in the worktree before a new job stop the runner', () => {
  const night = `blueprint/autopilot-${today()}`;
  git(root, 'worktree', 'add', '-q', '-b', night, worktreeOf(), 'main');
  write(join(worktreeOf(), 'src', 'artik.txt'), 'artık\n');
  const r = run('ok,ok,goals');
  assert.equal(r.status, 4, r.stdout + r.stderr);
  assert.match(r.stderr, /Çalışma kopyası temiz değil/);
  assert.match(r.stderr, /src\//);
  assert.equal(calls().length, 0);
  assert.equal(git(root, 'rev-parse', night), git(root, 'rev-parse', 'main'));
  assert.ok(existsSync(join(worktreeOf(), 'src', 'artik.txt')));
  assert.ok(!jobs().some(j => j.branch));
});

test('Ctrl-C reaching the claude child first does not use up the retry', async () => {
  const first = start('hang', { FAKE_HANG_MS: '20000' });
  await until(() => jobs()[0].session_id && existsSync(`${marker}.pid`));
  const id = jobs()[0].session_id;
  process.kill(Number(readFileSync(`${marker}.pid`, 'utf8')), 'SIGINT');
  await new Promise(r => setTimeout(r, 300));
  first.child.kill('SIGINT');
  const r = await first.done;
  assert.equal(r.code, 130, r.out);
  assert.equal(calls().length, 1);
  assert.deepEqual([jobs()[0].status, jobs()[0].attempts, jobs()[0].session_id], ['running', 0, id]);
  assert.ok(existsSync(join(userState, 'autopilot.jsonl')));
});
