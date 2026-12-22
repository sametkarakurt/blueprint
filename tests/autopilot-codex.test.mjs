import { test, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..');
const pluginRoot = join(repoRoot, 'plugins/blueprint');
const runner = join(pluginRoot, 'scripts/autopilot.mjs');
const fake = join(repoRoot, 'tests/fixtures/fake-codex-exec.mjs');
const GOALS = [['sifre-sifirlama', 'Şifre sıfırlama'], ['favoriler', 'Favori tarifler']];

const made = [];
after(() => { for (const dir of made) rmSync(dir, { recursive: true, force: true }); });

let parent, root, userState, marker;

const git = (dir, ...args) => {
  const r = spawnSync('git', ['-C', dir, ...args], { encoding: 'utf8' });
  assert.equal(r.status, 0, `git ${args.join(' ')}: ${r.stderr}`);
  return r.stdout.trim();
};
const write = (path, text) => { mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, text); };
const goalList = () => JSON.stringify({
  source: 'kod', doc: null, updated: '2026-12-22', file_hashes: {},
  goals: GOALS.map(([id, title]) => ({ id, title, source: 'kod', evidence: `src/${id}.tsx:1`, priority: 2, status: 'yok', flows: [], skipped: [] })),
}, null, 2);

function setup() {
  parent = realpathSync(mkdtempSync(join(tmpdir(), 'bp-apx-')));
  made.push(parent);
  root = join(parent, 'app');
  mkdirSync(root);
  // An empty hooks folder: the machine's global core.hooksPath must never run in tests.
  mkdirSync(join(parent, 'no-hooks'));
  spawnSync('git', ['init', '-q', '-b', 'main', root]);
  git(root, 'config', 'user.name', 'Test');
  git(root, 'config', 'user.email', 'test@example.com');
  git(root, 'config', 'commit.gpgsign', 'false');
  git(root, 'config', 'core.hooksPath', join(parent, 'no-hooks'));
  write(join(root, '.gitignore'), '.codex/\n');
  write(join(root, 'README.md'), 'app\n');
  git(root, 'add', '.');
  git(root, 'commit', '-q', '-m', 'first');
  userState = join(root, '.codex', 'blueprint');
  write(join(userState, 'profile.md'), '# Profil\n');
  write(join(userState, 'design-notes.md'), '# Notlar\n');
  write(join(userState, 'goals', 'list.json'), goalList());
  marker = join(parent, 'calls.txt');
}
beforeEach(() => setup());

const run = mode => {
  const env = {
    ...process.env, BLUEPRINT_CODEX_BIN: fake, BLUEPRINT_AUTOPILOT_NO_SLEEP: '1', BLUEPRINT_AUTOPILOT_NO_CAFFEINATE: '1',
    FAKE_MODE: mode, FAKE_MARKER: marker,
  };
  delete env.BLUEPRINT_AUTOPILOT_CAFFEINATED;
  return spawnSync(process.execPath, [runner, '--root', root, '--host', 'codex'], { encoding: 'utf8', env, timeout: 60000 });
};

const state = () => JSON.parse(readFileSync(join(userState, 'autopilot', 'state.json'), 'utf8'));
const jobs = () => state().jobs;
const calls = () => (existsSync(marker) ? readFileSync(marker, 'utf8').split('\n').filter(Boolean) : []);
const report = () => readFileSync(join(userState, 'autopilot', 'report.md'), 'utf8');
const mergesOnNight = () => Number(git(root, 'rev-list', '--merges', '--count', state().night_branch));
const files = branch => git(root, 'ls-tree', '-r', '--name-only', branch).split('\n');
const subjects = branch => git(root, 'log', '--format=%s', `main..${branch}`).split('\n').filter(Boolean);

test('two codex jobs are committed by the runner and merged', () => {
  const r = run('ok,ok,goals');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.deepEqual(jobs().map(j => j.status), ['done', 'done']);
  assert.equal(state().host, 'codex');
  assert.equal(mergesOnNight(), 2);
  for (const [id, title] of GOALS) {
    assert.equal(git(root, 'log', '-1', '--format=%s', `blueprint/${id}`), `feat: ${title}`);
    assert.match(git(root, 'log', '-1', '--format=%b', `blueprint/${id}`), new RegExp(`^Blueprint Autopilot \\(Codex\\) · ${id}$`, 'm'));
  }
  const night = files(state().night_branch);
  assert.ok(night.includes('src/sifre-sifirlama.txt'));
  assert.ok(!night.some(f => f.startsWith('.codex/')));
  assert.equal(git(root, 'branch', '--show-current'), 'main');
  assert.equal(git(root, 'status', '--porcelain'), '');
  assert.match(report(), /Çalıştıran: Codex/);
  assert.match(report(), /token: 1500/);
  assert.deepEqual(jobs()[0].usage, { input_tokens: 1000, output_tokens: 500 });
  assert.equal(jobs()[0].model, 'gpt-6.2-sol');
  const [measured] = readFileSync(join(userState, 'autopilot.jsonl'), 'utf8').trim().split('\n').map(l => JSON.parse(l));
  assert.equal(measured.runtime, 'codex');
  assert.equal(measured.jobs_total, 2);
  assert.equal(measured.tokens, 3000);
  assert.ok(existsSync(join(userState, 'features', 'sifre-sifirlama', 'result.json')));
  // Fresh calls carry the $blueprint:feature request and the skill line; Goals runs in automatic mode.
  const skill = `Önce ${pluginRoot}/skills/feature/SKILL.md dosyasını oku ve ona göre çalış.`;
  assert.ok(calls()[0].startsWith('exec --json '), calls()[0]);
  assert.ok(calls()[0].endsWith(
    ` $blueprint:feature Şifre sıfırlama — kanıt: src/sifre-sifirlama.tsx:1 slug=sifre-sifirlama mod=otomatik\\n\\n${skill}`), calls()[0]);
  assert.match(calls()[0], /-m gpt-6\.2-sol -c model_reasoning_effort=medium/);
  assert.match(calls().at(-1), /-m gpt-6-luna -c model_reasoning_effort=low .* \$blueprint:goals mod=otomatik\\n\\nÖnce \S+\/skills\/goals\/SKILL\.md/);
});

test('a codex limit waits and resumes the same thread', () => {
  const r = run('limit,ok,ok,goals');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.doesNotMatch(calls()[0], /^exec resume /);
  // The fake's thread map: the first thread is the one the limited call started.
  const [thread] = Object.keys(JSON.parse(readFileSync(`${marker}.sessions`, 'utf8')));
  assert.ok(calls()[1].startsWith(`exec resume ${thread} --json `), calls()[1]);
  assert.match(calls()[1], /Limit yenilendi\./);
  assert.equal(state().limit_waits.length, 1);
  // "Try again in 2 hours" plus the usual two-minute margin.
  assert.equal(state().limit_waits[0].minutes, 122);
  assert.equal(jobs()[0].status, 'done');
  assert.equal(jobs()[0].attempts, 0);
  assert.equal(jobs()[0].session_id, thread);
});

test('a rejected codex model falls back to the account default once', () => {
  const r = run('model-rejected,ok,ok,goals');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(calls().length, 4);
  assert.match(calls()[0], / -m gpt-6\.2-sol /);
  for (const c of calls().slice(1, 3)) assert.doesNotMatch(c, / -m /);
  // Only the rejected model is dropped; Goals still asks for its own.
  assert.match(calls()[3], / -m gpt-6-luna /);
  assert.equal(jobs()[0].status, 'done');
  assert.equal(jobs()[0].attempts, 0);
  assert.deepEqual(jobs().map(j => j.model), ['Codex varsayılanı', 'Codex varsayılanı']);
  assert.equal(jobs()[0].model_reason, 'Feature işi: uygulama ve test, orta kapsam');
  assert.match(readFileSync(join(userState, 'autopilot', 'runner.log'), 'utf8'), /model reddedildi, Codex varsayılanı kullanılıyor/);
});

test('a thread whose model was rejected is never resumed', () => {
  const r = run('model-rejected,crash,ok,ok,goals');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(calls().length, 5);
  assert.ok(calls()[2].startsWith('exec --json '), calls()[2]);
  assert.match(calls()[2], /slug=sifre-sifirlama/);
  assert.deepEqual(jobs().map(j => j.status), ['done', 'done']);
});

test('no project hook runs during a codex run, so a failing hook does not block the job', () => {
  const hooks = join(parent, 'project-hooks');
  const ran = join(parent, 'hook-ran.txt');
  write(join(hooks, 'pre-commit'), '#!/bin/sh\nexit 1\n');
  const others = ['prepare-commit-msg', 'commit-msg', 'post-commit', 'post-checkout', 'pre-merge-commit', 'post-merge'];
  for (const name of others) write(join(hooks, name), `#!/bin/sh\necho ${name} >> "${ran}"\n`);
  for (const name of ['pre-commit', ...others]) spawnSync('chmod', ['+x', join(hooks, name)]);
  git(root, 'config', 'core.hooksPath', hooks);
  const r = run('ok,ok,goals');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.deepEqual(jobs().map(j => j.status), ['done', 'done']);
  assert.equal(mergesOnNight(), 2);
  assert.deepEqual(subjects('blueprint/sifre-sifirlama'), ['feat: Şifre sıfırlama']);
  assert.ok(!existsSync(ran), existsSync(ran) ? readFileSync(ran, 'utf8') : '');
});

test('a done codex job with unverified criteria is not committed as feat', () => {
  const r = run('unverified,ok,goals');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.deepEqual(jobs().map(j => j.status), ['needs_review', 'done']);
  assert.equal(jobs()[0].reason, 'doğrulanmayan kriterler: silme onayı ekranı');
  assert.deepEqual(subjects('blueprint/sifre-sifirlama'), ['wip: autopilot sifre-sifirlama']);
  assert.equal(mergesOnNight(), 1);
});

test('the codex host leaves .claude/blueprint untouched', () => {
  const claudeState = join(root, '.claude', 'blueprint');
  write(join(claudeState, 'profile.md'), '# Claude profili\n');
  write(join(claudeState, 'goals', 'list.json'), goalList());
  const before = [readFileSync(join(claudeState, 'profile.md')), readFileSync(join(claudeState, 'goals', 'list.json'))];
  const r = run('ok,ok,goals');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.ok(!existsSync(join(claudeState, 'autopilot')));
  assert.ok(!existsSync(join(claudeState, 'features')));
  assert.ok(readFileSync(join(claudeState, 'profile.md')).equals(before[0]));
  assert.ok(readFileSync(join(claudeState, 'goals', 'list.json')).equals(before[1]));
  assert.ok(existsSync(join(userState, 'autopilot', 'state.json')));
  assert.ok(!files(state().night_branch).some(f => f.startsWith('.claude/')));
});

const worktreeOf = () => join(parent, 'app-autopilot');

test('a live claude runner on the same project stops the codex runner before git', () => {
  write(join(root, '.claude', 'blueprint', 'autopilot', 'runner.lock'), JSON.stringify({ pid: process.pid, started_at: '2026-12-22T22:00:00Z' }));
  const r = run('ok,ok,goals');
  assert.equal(r.status, 2, r.stdout + r.stderr);
  assert.match(r.stderr, new RegExp(`^Claude Code Autopilot bu projede zaten çalışıyor \\(pid ${process.pid}\\); ikisi aynı anda çalışamaz\\.$`, 'm'));
  assert.ok(!existsSync(marker));
  assert.ok(!existsSync(worktreeOf()));
  assert.equal(git(root, 'branch', '--list', 'blueprint/*'), '');
  assert.ok(!existsSync(join(userState, 'autopilot', 'runner.lock')));
});

test("a dead claude runner's lock does not block the codex runner", () => {
  write(join(root, '.claude', 'blueprint', 'autopilot', 'runner.lock'), JSON.stringify({ pid: 2 ** 22 + 12345, started_at: '2026-12-21T22:00:00Z' }));
  const r = run('ok,ok,goals');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.deepEqual(jobs().map(j => j.status), ['done', 'done']);
  assert.ok(existsSync(worktreeOf()));
});

test('a tracked .codex/blueprint stops the codex host', () => {
  git(root, 'add', '-f', '.codex/blueprint/profile.md');
  git(root, 'commit', '-q', '-m', 'track state');
  const r = run('ok,ok,goals');
  assert.equal(r.status, 4, r.stdout + r.stderr);
  assert.match(r.stderr, /\.codex\/blueprint/);
  assert.ok(!existsSync(marker));
  assert.ok(!existsSync(join(userState, 'autopilot', 'state.json')));
});

test('every codex call keeps the sandbox', () => {
  const r = run('limit,ok,ok,goals');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(calls().length, 4);
  assert.ok(calls().some(c => c.startsWith('exec resume ')));
  for (const c of calls()) {
    assert.ok(c.includes(`-c sandbox_mode="workspace-write"`), c);
    assert.ok(c.includes('-c sandbox_workspace_write.network_access=false'), c);
    assert.ok(c.includes('-c mcp_servers={} -c approval_policy="never"'), c);
    assert.match(c, /-c sandbox_workspace_write\.writable_roots=\["[^"]+\/\.codex\/blueprint"\]/);
    for (const banned of ['dangerously', 'approve-for-me', 'danger-full-access', '--cloud', '--remote', '--worktree', ' -s ', ' -C ']) {
      assert.ok(!c.includes(banned), `${banned} in ${c}`);
    }
  }
});
