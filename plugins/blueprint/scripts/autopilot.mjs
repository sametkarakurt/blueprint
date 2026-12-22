#!/usr/bin/env node
// Blueprint Autopilot runner: takes Goals' missing work one job at a time, runs each as a headless
// agent session (`claude -p "/blueprint:feature … mod=otomatik"` or `codex exec --json "$blueprint:feature …"`) in its
// own worktree, waits out usage limits and resumes the same session, merges finished jobs into one night branch
// (committing a Codex job itself, since Codex gets no commit permission) and writes a report.
//   node plugins/blueprint/scripts/autopilot.mjs --root <project> [--host claude|codex] [--base <branch>] [--dry-run]
// Exit: 0 queue finished; 2 already running; 3 three failures in a row; 4 cannot start; 130 Ctrl-C.
// Never touches the user's checkout or base branch; never pushes, rebases or opens PRs.
import { existsSync, lstatSync, realpathSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { isMain, readState } from './lib/state.mjs';
import { riskyPaths } from './lib/autopilot.mjs';
import { backoffMinutes } from './lib/claude-limit.mjs';
import { hostFor } from './lib/autopilot-host.mjs';
import {
  changedPaths, commitJob, dirtyPaths, disableHooks, ensureWorktree, isDirty, jobTaken, mergeJob, saveWip, startJob, syncIn, syncOut, uncommitted,
} from './lib/autopilot-workspace.mjs';
import {
  Exit, lastLine, freshQueue, git, iso, localDate, openStore, otherRunner, parseArgs, pause, preflight, say, switchTo, takeLock,
} from './lib/autopilot-runner.mjs';

const SCRIPT = fileURLToPath(import.meta.url);
const PLUGIN_ROOT = join(dirname(SCRIPT), '..');
const MAX_FAILURES = 3;
// Failures this quick with no result.json look like a limit message the detector could not read.
const FAST_MS = 5 * 60000;
const LIMIT_MARGIN_MS = 2 * 60000;
const ACTIVE = ['running', 'waiting_limit'];
const OPEN = ['queued', ...ACTIVE];
const LABELS = { done: 'bitti', needs_review: 'inceleme gerekiyor', stopped: 'durdu', failed: 'hata' };
// An agent call that prints nothing for this long is waiting on something nobody will answer.
const IDLE_MS = Number(process.env.BLUEPRINT_AUTOPILOT_IDLE_MS) > 0 ? Number(process.env.BLUEPRINT_AUTOPILOT_IDLE_MS) : 90 * 60000;
// Recorded as a job's model once the account rejected the host's model and calls run without one.
const DEFAULT_MODEL = 'Codex varsayılanı';
const addUsage = (a, b) => (a || b ? {
  input_tokens: (a?.input_tokens ?? 0) + (b?.input_tokens ?? 0), output_tokens: (a?.output_tokens ?? 0) + (b?.output_tokens ?? 0),
} : null);

// ---- agent ----

let current = null;
// Set by the Ctrl-C handler. An agent child that dies with the same signal is not a crash.
let stopping = false;
const STOP_GRACE_MS = 2000;

// Streams stdout line by line so the session id is saved as soon as it appears.
// The host decides which events are kept: tool output never decides a limit.
function runAgent(ctx, args, onSession) {
  return new Promise(resolve => {
    const child = spawn(ctx.host.bin(), args, { cwd: ctx.worktree, env: ctx.agentEnv, stdio: ['ignore', 'pipe', 'pipe'] });
    current = child;
    const events = [];
    let buffer = '';
    let stderr = '';
    let session = null;
    let usage = null;
    let failure = null;
    let idle = false;
    let settled = false;
    let watchdog = null;
    const quiet = () => {
      clearTimeout(watchdog);
      watchdog = setTimeout(() => {
        idle = true;
        child.kill('SIGTERM');
        setTimeout(() => { if (!settled) child.kill('SIGKILL'); }, 5000).unref();
      }, IDLE_MS);
    };
    quiet();
    const take = line => {
      const seen = ctx.host.take(line);
      if (!session && seen.session) {
        session = seen.session;
        onSession(session);
      }
      if (seen.keep) events.push(seen.keep);
      if (seen.usage) usage = addUsage(usage, seen.usage);
    };
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', chunk => {
      quiet();
      buffer += chunk;
      for (let i = buffer.indexOf('\n'); i >= 0; i = buffer.indexOf('\n')) {
        take(buffer.slice(0, i));
        buffer = buffer.slice(i + 1);
      }
    });
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', chunk => { stderr = (stderr + chunk).slice(-4000); });
    const done = code => {
      if (settled) return;
      settled = true;
      clearTimeout(watchdog);
      current = null;
      if (buffer) take(buffer);
      resolve({ code, events, stderr, failure, session, usage, idle });
    };
    child.on('error', error => { failure = error; done(null); });
    child.on('close', (code, signal) => {
      if (stopping) return;
      // Ctrl-C reaches the whole process group; give the runner's own handler time to arrive first.
      if (!idle && (signal || code > 128)) setTimeout(() => { if (!stopping) done(code); }, STOP_GRACE_MS);
      else done(code);
    });
  });
}

// ---- the loop ----

// A rejected model is retried once in the same call without one; the rest of the run then uses the account default
// wherever that model was meant. onSession(null): the thread a fresh call just opened belongs to the rejected model; forget it.
async function agent(ctx, slug, prompt, settings, resume, onSession = () => {}) {
  const { host } = ctx;
  const call = async () => {
    host.prepare(ctx.worktree);
    const args = host.args({ prompt, settings, resume, worktree: ctx.worktree, extraAllowed: ctx.extraAllowed, defaultModel: ctx.rejectedModels.has(settings.model) });
    const res = await runAgent(ctx, args, onSession);
    if (res.failure?.code === 'ENOENT') throw new Exit(4, `${host.bin()} komutu bulunamadı. ${host.label} kurulu ve PATH'te olmalı.`);
    if (res.failure) throw res.failure;
    return res;
  };
  let res = await call();
  if (!ctx.rejectedModels.has(settings.model) && host.modelRejected(res.events, res.stderr, res)) {
    ctx.rejectedModels.add(settings.model);
    ctx.store.log(slug, 'model reddedildi, Codex varsayılanı kullanılıyor');
    if (!resume) onSession(null);
    const first = res;
    res = await call();
    res.usage = addUsage(first.usage, res.usage);
  }
  const limit = host.limit(res.events, res.stderr, new Date(), res);
  if (!limit.limited) ctx.unreadWaits = 0;
  return { ...res, limit };
}

async function waitLimit(ctx, slug, resetAt) {
  const now = Date.now();
  // A reset time already past (stale epoch, clock skew) counts as unreadable: back off instead of spinning.
  const read = resetAt ? resetAt.getTime() + LIMIT_MARGIN_MS - now : 0;
  const ms = read > 0 ? read : backoffMinutes(ctx.unreadWaits++) * 60000;
  const until = iso(now + ms);
  ctx.state.limit_waits.push({ at: iso(now), until, minutes: Math.round(ms / 60000) });
  ctx.save();
  ctx.store.log(slug, `limit bekleniyor ${until}`);
  say(`Kullanım limiti doldu; ${new Date(until).toLocaleString('tr-TR')} saatine kadar bekleniyor.`);
  await pause(ms);
}

function readResult(ctx, job) {
  const path = join(ctx.worktree, ctx.host.stateDir, 'features', job.id, 'result.json');
  try {
    const info = lstatSync(path);
    if (!info.isFile() || info.mtimeMs < Date.parse(job.started_at)) return null;
    const result = JSON.parse(readState(path));
    return result && typeof result === 'object' && typeof result.outcome === 'string' ? result : null;
  } catch { return null; }
}

function finish(ctx, job, result, why, fast = false) {
  const { root, worktree, night, state, store } = ctx;
  let status = 'failed';
  let reason = why;
  if (result) {
    const n = Array.isArray(result.assumptions) ? result.assumptions.length : result.assumptions;
    if (Number.isSafeInteger(n) && n >= 0) job.assumptions = n;
    const strings = v => Array.isArray(v) && v.every(u => typeof u === 'string') ? v : null;
    if (strings(result.unverified)) job.unverified = result.unverified;
    if (strings(result.failed)) job.failed = result.failed;
    if (result.outcome === 'done') status = 'done';
    else if (result.outcome === 'stopped') {
      status = 'stopped';
      reason = typeof result.stop_reason === 'string' && result.stop_reason.trim() ? result.stop_reason : 'durdu (neden yazılmadı)';
    } else reason = `sonuç: ${String(result.outcome).slice(0, 80)}`;
  }
  // A host whose agent cannot commit gets its verified work committed here, without project hooks.
  let commitFailed = false;
  if (status === 'done' && !job.failed?.length && !job.unverified?.length && !ctx.host.commitsItself) {
    commitFailed = commitJob(worktree, job.id, job.title.replace(/\s+/g, ' ').trim()) === 'failed';
  }
  const leftovers = saveWip(worktree, job.id);
  if (status === 'done') {
    const risky = riskyPaths(changedPaths(worktree, night, job.branch));
    // Only verified work reaches the night branch: a failed or unverifiable criterion needs a person.
    if (job.failed?.length) [status, reason] = ['needs_review', `başarısız kriterler: ${job.failed.join(', ')}`];
    else if (job.unverified?.length) [status, reason] = ['needs_review', `doğrulanmayan kriterler: ${job.unverified.join(', ')}`];
    else if (commitFailed) [status, reason] = ['needs_review', 'commit atılamadı'];
    else if (leftovers) [status, reason] = ['needs_review', 'commit\'lenmemiş değişiklik kaldı (wip commit\'i)'];
    else if (risky.length) [status, reason] = ['needs_review', `riskli dosyalar: ${risky.join(', ')}`];
    else if (mergeJob(worktree, night, job.branch) === 'conflict') [status, reason] = ['needs_review', 'çakışma: gece dalına birleştirilemedi'];
  }
  switchTo(worktree, night);
  syncOut(root, worktree, { slug: job.id, stateHost: ctx.host.stateHost });
  job.status = status;
  if (reason) job.reason = reason;
  else delete job.reason;
  job.finished_at = iso();
  state.consecutive_failures = status === 'stopped' || status === 'failed' ? state.consecutive_failures + 1 : 0;
  ctx.fastFails = !result && status === 'failed' && fast ? [...ctx.fastFails, job] : [];
  ctx.save();
  store.log(job.id, reason ? `${status} ${reason}` : status);
  say(`${job.title}: ${LABELS[status]}${reason ? ` — ${reason}` : ''}`);
}

function hold(ctx, job, reason) {
  Object.assign(job, { status: 'held', reason });
  ctx.save();
  ctx.store.log(job.id, `held ${reason}`);
  say(`${job.title}: tutuldu — ${reason}`);
}

// Returns { limit } when the job must wait for the usage limit; otherwise the job is finished.
async function runJob(ctx, job) {
  const { root, worktree, night, store, host } = ctx;
  if (!job.branch) {
    // A new job starts from a clean night branch; it must not carry anything left in the worktree.
    if (ctx.afterGoals && isDirty(worktree)) keepGoalsLeftovers(ctx);
    const dirty = dirtyPaths(worktree);
    if (dirty.length) {
      throw new Exit(4, `Çalışma kopyası temiz değil (${worktree}): ${dirty.slice(0, 5).join('; ')}. ` +
        'Bu değişiklikleri commit\'le ya da sil, sonra aynı komutu yeniden çalıştır.');
    }
  }
  ctx.afterGoals = false;
  // Only a branch this run recorded may be reused; anything else of the same name is the user's.
  if (!job.branch && jobTaken(root, job.id, host.stateHost)) return hold(ctx, job, `dal/kayıt zaten var: blueprint/${job.id}`);
  syncIn(root, worktree, host.stateHost);
  job.branch = startJob(worktree, night, job.id, { reuse: Boolean(job.branch) });
  Object.assign(job, {
    model: ctx.rejectedModels.has(host.feature.model) ? DEFAULT_MODEL : host.feature.model, effort: host.feature.effort, model_reason: host.feature.reason,
  });
  job.started_at ??= iso();
  job.usage ??= null;
  let how = job.session_id ? (job.status === 'waiting_limit' ? 'limit' : 'continue') : 'fresh';
  let fast = true;
  for (;;) {
    const resume = how === 'fresh' ? null : job.session_id;
    const prompt = how === 'fresh' ? host.featurePrompt(job.request) : how === 'limit' ? host.limitPrompt : host.continuePrompt;
    ctx.save();
    store.log(job.id, resume ? `sürdürülüyor ${resume}` : 'başladı');
    say(`${job.title}: ${resume ? 'sürdürülüyor' : 'başladı'} (${job.branch})`);
    const began = Date.now();
    const res = await agent(ctx, job.id, prompt, host.feature, resume, id => {
      if (id) Object.assign(job, { session_id: id, status: 'running' });
      else {
        delete job.session_id;
        job.status = 'queued';
      }
      ctx.save();
      if (!id) return;
      store.log(job.id, `oturum ${id}`);
    });
    if (ctx.rejectedModels.has(host.feature.model)) job.model = DEFAULT_MODEL;
    if (res.usage) job.usage = addUsage(job.usage, res.usage);
    if (res.limit.limited) {
      job.status = job.session_id ? 'waiting_limit' : 'queued';
      ctx.save();
      return { limit: res.limit };
    }
    if (Date.now() - began >= FAST_MS) fast = false;
    const result = readResult(ctx, job);
    if (result) return finish(ctx, job, result);
    const why = res.idle ? `${Math.round(IDLE_MS / 60000)} dk sessiz kaldı, durduruldu` : res.code === 0 ? 'sonuç yok' : `çöktü (çıkış ${res.code})${lastLine(res.stderr) ? `: ${lastLine(res.stderr).slice(0, 160)}` : ''}`;
    if (job.attempts >= 1) return finish(ctx, job, null, why, fast);
    job.attempts += 1;
    // A failed --resume (e.g. session not found) is retried once in a fresh session with the same request.
    if (resume) {
      delete job.session_id;
      job.status = 'queued';
      how = 'fresh';
    } else how = job.session_id ? 'continue' : 'fresh';
    store.log(job.id, `yeniden deneniyor (${why})`);
  }
}

// Runs Goals in update mode and appends goals that are new to this run. True when there is new work.
async function refreshGoals(ctx) {
  const { root, worktree, night, state, store, host } = ctx;
  switchTo(worktree, night);
  syncIn(root, worktree, host.stateHost);
  store.log('-', 'goals güncelleniyor');
  say('Kuyruk bitti; Goals güncelleniyor.');
  for (;;) {
    const res = await agent(ctx, '-', host.goalsPrompt(), host.goals, null);
    if (res.limit.limited) { await waitLimit(ctx, '-', res.limit.resetAt); continue; }
    if (res.code !== 0) store.log('-', `goals güncellemesi başarısız (çıkış ${res.code})`);
    break;
  }
  keepGoalsLeftovers(ctx);
  ctx.afterGoals = true;
  syncOut(root, worktree, { goals: true, stateHost: host.stateHost });
  let built;
  try { built = freshQueue(worktree, store.log, host); }
  catch (error) { store.log('-', `kuyruk kurulamadı: ${error.message}`); return false; }
  const known = new Set(state.jobs.map(j => j.id));
  const fresh = [...built.queue, ...built.held].filter(j => !known.has(j.id));
  state.jobs.push(...fresh);
  ctx.save();
  store.log('-', `yeni iş ${fresh.filter(j => j.status === 'queued').length}`);
  return fresh.some(j => j.status === 'queued');
}

// Goals should only touch Blueprint state. Anything else it leaves goes to a side branch that is never
// merged, so the next job branch (and through it the night branch) does not carry it.
function keepGoalsLeftovers(ctx) {
  const { worktree, night, store } = ctx;
  if (!isDirty(worktree)) return;
  const base = night.replace(/^blueprint\/autopilot-/, 'blueprint/autopilot-goals-');
  let side = base;
  for (let n = 2; git(worktree, ['rev-parse', '--verify', '--quiet', `refs/heads/${side}`]).ok; n++) side = `${base}-${n}`;
  const made = git(worktree, ['switch', '-c', side]);
  if (!made.ok) throw new Error(`git switch -c ${side}: ${lastLine(made.err)}`);
  saveWip(worktree, 'goals');
  switchTo(worktree, night);
  store.log('-', `goals: kalan değişiklikler ${side} dalına kaydedildi`);
}

// Three quick failures in a row with no result: wait as for an unread limit and requeue them, once per job.
async function probableLimit(ctx) {
  const last = ctx.fastFails.slice(-MAX_FAILURES);
  if (last.length < MAX_FAILURES || last.some(j => j.limit_requeued)) return false;
  ctx.store.log('-', `olası limit: ${backoffMinutes(ctx.unreadWaits)} dk bekleniyor`);
  for (const j of last) {
    Object.assign(j, { status: 'queued', attempts: 0, limit_requeued: true });
    for (const k of ['session_id', 'reason', 'started_at', 'finished_at']) delete j[k];
  }
  ctx.state.consecutive_failures = 0;
  ctx.fastFails = [];
  await waitLimit(ctx, '-', null);
  return true;
}

async function loop(ctx) {
  for (;;) {
    const { state } = ctx;
    const job = state.jobs.find(j => ACTIVE.includes(j.status)) ?? state.jobs.find(j => j.status === 'queued');
    if (!job) {
      if (await refreshGoals(ctx)) continue;
      return;
    }
    const outcome = await runJob(ctx, job);
    if (outcome?.limit) {
      await waitLimit(ctx, job.id, outcome.limit.resetAt);
      continue;
    }
    if (state.consecutive_failures >= MAX_FAILURES) {
      if (await probableLimit(ctx)) continue;
      ctx.store.log('-', 'üst üste 3 hata; durdu');
      throw new Exit(3, `Üst üste ${MAX_FAILURES} iş durdu ya da hata verdi; Autopilot durdu. Rapor: ${join(ctx.store.dir, 'report.md')}`);
    }
  }
}

// Leftover edits of a job interrupted by Ctrl-C would block switching branches: keep them as a wip commit.
function salvage(state, root, store) {
  const job = state.jobs.find(j => OPEN.includes(j.status) && j.started_at);
  const wt = state.worktree;
  if (!job || !existsSync(wt)) return;
  const listed = git(root, ['worktree', 'list', '--porcelain']).out.split('\n')
    .filter(l => l.startsWith('worktree ')).map(l => l.slice(9));
  const real = realpathSync(wt);
  const top = git(wt, ['rev-parse', '--show-toplevel']).out;
  if (!listed.some(p => p === wt || p === real) || !top || realpathSync(top) !== real) return;
  if (git(wt, ['branch', '--show-current']).out === `blueprint/${job.id}` && saveWip(wt, job.id)) {
    store.log(job.id, 'yarıda kalan değişiklikler wip commit\'i olarak saklandı');
  }
}

function measure(root, store, host) {
  const r = spawnSync(process.execPath,
    [host.measureScript, 'record-autopilot', '--root', root, '--run', 'autopilot/state.json', '--unmeasured'], { encoding: 'utf8' });
  store.log('-', r.status === 0 ? 'ölçüm kaydedildi' : 'ölçüm kaydedilemedi');
}

function caffeinated(argv) {
  return new Promise(resolve => {
    const child = spawn('caffeinate', ['-i', process.execPath, SCRIPT, ...argv], {
      stdio: 'inherit', env: { ...process.env, BLUEPRINT_AUTOPILOT_CAFFEINATED: '1' },
    });
    const forward = signal => () => child.kill(signal);
    // caffeinate passes signals on to the inner runner, whose handler runs once even if Ctrl-C arrives twice.
    const handlers = [['SIGINT', forward('SIGINT')], ['SIGTERM', forward('SIGTERM')], ['SIGHUP', forward('SIGHUP')]];
    for (const [s, h] of handlers) process.on(s, h);
    child.on('error', () => {
      for (const [s, h] of handlers) process.off(s, h);
      resolve(null);
    });
    child.on('close', (code, signal) => resolve(code ?? (signal === 'SIGINT' ? 130 : 1)));
  });
}

export async function main(argv) {
  const opts = parseArgs(argv);
  const host = hostFor(opts.host, { pluginRoot: PLUGIN_ROOT });
  const root = preflight(opts.root, host);
  const dirty = uncommitted(root);
  if (opts.dryRun) {
    const { queue, held } = freshQueue(root, (slug, event) => say(`Uyarı: ${event}`), host);
    if (dirty.length) say(`Uyarı: commit'lenmemiş ${dirty.length} değişiklik var; gece dalı son commit'ten açılır, bunlar işlere geçmez.`);
    say(`Kuyruk (${queue.length}):`);
    for (const j of queue) say(`- ${j.id} · ${j.title}`);
    say(`Tutulan (${held.length}):`);
    for (const j of held) say(`- ${j.id} · ${j.title} — neden: ${j.reason}`);
    return 0;
  }
  const env = process.env;
  if (env.BLUEPRINT_AUTOPILOT_NO_CAFFEINATE !== '1' && env.BLUEPRINT_AUTOPILOT_CAFFEINATED !== '1') {
    if (process.platform === 'darwin') {
      const code = await caffeinated(argv);
      if (code !== null) return code;
      say('Uyarı: caffeinate başlatılamadı; bilgisayarın uykuya geçmediğinden emin ol.');
    } else say('Uyarı: bu sistemde uyku engellenmiyor; bilgisayarın uykuya geçmediğinden emin ol.');
  }
  const store = openStore(root, host);
  const release = takeLock(store);
  // rejectedModels is not saved: a restarted run tries the host's model once more.
  const ctx = {
    root, host, store, state: null, unreadWaits: 0, fastFails: [], afterGoals: false, rejectedModels: new Set(), extraAllowed: store.allowedTools(),
    agentEnv: { ...process.env },
  };
  // After agentEnv is copied: only the runner's own git loses the hooks, not the project's checks in the sandbox.
  if (!host.commitsItself) disableHooks();
  ctx.save = () => store.write(ctx.state);
  const stop = (signal, code) => () => {
    if (stopping) return;
    stopping = true;
    if (current) current.kill('SIGTERM');
    try {
      if (ctx.state) {
        ctx.save();
        measure(root, store, host);
      }
      store.log('-', `durduruldu (${signal})`);
    } catch { /* exit anyway */ }
    release();
    say('Autopilot durduruldu. Yeniden başlatınca kaldığı yerden sürer.');
    process.exit(code);
  };
  process.on('SIGINT', stop('SIGINT', 130));
  process.on('SIGTERM', stop('SIGTERM', 143));
  process.on('SIGHUP', stop('SIGHUP', 129));
  try {
    // Checked after taking our own lock, so two hosts starting at once cannot both miss each other.
    const other = hostFor(host.name === 'claude' ? 'codex' : 'claude', { pluginRoot: PLUGIN_ROOT });
    const pid = otherRunner(root, other.stateHost);
    if (pid) throw new Exit(2, `${other.label} Autopilot bu projede zaten çalışıyor (pid ${pid}); ikisi aynı anda çalışamaz.`);
    if (dirty.length) say(`Uyarı: commit'lenmemiş ${dirty.length} değişiklik var; onlara dokunulmaz, gece dalı son commit'ten açılır.`);
    let state = store.read();
    const resuming = Boolean(state?.jobs.some(j => OPEN.includes(j.status)));
    let base = opts.base;
    let date = localDate();
    if (resuming) {
      base = state.base;
      date = state.night_branch.replace(/^blueprint\/autopilot-/, '');
      salvage(state, root, store);
    } else if (!base) {
      base = git(root, ['branch', '--show-current']).out || git(root, ['rev-parse', 'HEAD']).out;
    }
    const { worktree, night } = ensureWorktree(root, base, date);
    Object.assign(ctx, { worktree, night });
    syncIn(root, worktree, host.stateHost);
    if (resuming) {
      state.consecutive_failures = 0;
      store.log('-', `sürdürülüyor ${state.run}`);
    } else {
      const { queue, held } = freshQueue(worktree, store.log, host);
      state = {
        run: `autopilot-${date}`, host: host.name, root, base, night_branch: night, worktree, started_at: iso(),
        consecutive_failures: 0, limit_waits: [], jobs: [...queue, ...held],
      };
      store.log('-', `başladı ${state.run} (${queue.length} iş, ${held.length} tutuldu)`);
    }
    ctx.state = state;
    ctx.save();
    say(`Autopilot: gece dalı ${night}, çalışma kopyası ${worktree}. Rapor: ${join(store.dir, 'report.md')}`);
    try { await loop(ctx); }
    catch (error) {
      if (error instanceof Exit && error.code === 3) measure(root, store, host);
      throw error;
    }
    measure(root, store, host);
    store.log('-', 'bitti');
    say(`Kuyruk bitti. Rapor: ${join(store.dir, 'report.md')}`);
    return 0;
  } finally {
    release();
  }
}

if (isMain(import.meta.url)) {
  main(process.argv.slice(2)).then(code => process.exit(code), error => {
    process.stderr.write(`${error.message}\n`);
    process.exit(error instanceof Exit ? error.code : 1);
  });
}
