// Helpers for the Blueprint Autopilot runner (plugins/blueprint/scripts/autopilot.mjs --host claude|codex):
// start checks, the Goals queue and runner files (state.json, report.md, runner.log, runner.lock).
// Everything specific to one agent CLI lives in autopilot-host.mjs and arrives here as `host`.
import {
  closeSync, constants, lstatSync, readdirSync, realpathSync, renameSync, unlinkSync, writeSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { openStateFile, readState, slugPattern, stateDirectory } from './state.mjs';
import { buildQueue, renderReport, validateAutopilotState } from './autopilot.mjs';
import { statuses } from './goals.mjs';
import { flowRunFile } from './flows.mjs';
import { stateTracked } from './autopilot-workspace.mjs';

const GOAL_STATUS = join(dirname(fileURLToPath(import.meta.url)), '..', 'goal-status.mjs');

export class Exit extends Error {
  constructor(code, message) { super(message); this.code = code; }
}

export const USAGE = 'Kullanım: autopilot.mjs --root <proje> [--host claude|codex] [--base <dal>] [--dry-run]';

export const iso = (ms = Date.now()) => new Date(ms).toISOString();
export const say = text => process.stdout.write(text + '\n');
export const lastLine = text => String(text ?? '').split('\n').map(l => l.trim()).filter(Boolean).at(-1) ?? '';
export const localDate = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export function git(dir, args) {
  const r = spawnSync('git', ['-C', dir, ...args], { encoding: 'utf8' });
  return { ok: !r.error && r.status === 0, out: (r.stdout ?? '').trim(), err: r.stderr ?? '' };
}

export function switchTo(worktree, branch) {
  if (git(worktree, ['branch', '--show-current']).out === branch) return;
  const r = git(worktree, ['switch', branch]);
  if (!r.ok) throw new Error(`git switch ${branch}: ${lastLine(r.err)}`);
}

export function parseArgs(argv) {
  const opts = { root: '.', host: 'claude', base: null, dryRun: false };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--dry-run') opts.dryRun = true;
    else if (['--root', '--host', '--base'].includes(argv[i]) && argv[i + 1]) opts[argv[i].slice(2)] = argv[++i];
    else throw new Exit(4, USAGE);
  }
  return opts;
}

export function isFile(path) {
  try { return lstatSync(path).isFile(); } catch { return false; }
}

export function preflight(rootArg, host) {
  if (process.platform === 'win32') throw new Exit(4, 'Autopilot Windows\'ta çalışmaz; macOS veya Linux gerekir.');
  let root;
  try { root = realpathSync(rootArg); } catch { throw new Exit(4, `Proje klasörü bulunamadı: ${rootArg}`); }
  if (!git(root, ['rev-parse', '--show-toplevel']).ok) throw new Exit(4, `Proje bir git deposu değil: ${root}`);
  if (stateTracked(root, host.stateHost)) {
    throw new Exit(4, `${host.stateDir} git'te izleniyor; Autopilot başlamaz. Klasörü .gitignore'a ekleyip izlemeden çıkar.`);
  }
  let dir;
  try { dir = stateDirectory(root, [], false, host.stateHost); } catch { dir = null; }
  if (!dir || !isFile(join(dir, 'profile.md'))) throw new Exit(4, `Proje profili yok; önce ${host.buildCommand} çalıştır.`);
  if (!isFile(join(dir, 'goals', 'list.json'))) throw new Exit(4, `Goals listesi yok; önce ${host.goalsCommand} çalıştır.`);
  return root;
}

// ---- queue ----

export function goalStatuses(dir, log, host) {
  const r = spawnSync(process.execPath, [GOAL_STATUS, '--root', dir, '--state', host.stateDir], { encoding: 'utf8' });
  if (r.error || r.status !== 0) {
    log('-', `goal-status başarısız, kayıtlı durumlar kullanılıyor: ${lastLine(r.stderr || r.error?.message)}`);
    return {};
  }
  const line = new RegExp(`^(${slugPattern}) · (${statuses.join('|')})(?:\\s|$)`, 'u');
  return Object.fromEntries(r.stdout.split('\n').map(l => l.match(line)).filter(Boolean).map(m => [m[1], m[2]]));
}

export function latestFlowRun(dir, flow, host) {
  try {
    return readdirSync(stateDirectory(dir, ['flows', flow], false, host.stateHost)).filter(n => flowRunFile.test(n)).sort().at(-1) ?? null;
  } catch { return null; }
}

export function freshQueue(dir, log, host) {
  const list = JSON.parse(readState(join(stateDirectory(dir, ['goals'], false, host.stateHost), 'list.json')));
  const found = goalStatuses(dir, log, host);
  const goals = (Array.isArray(list?.goals) ? list.goals : []).map(g => (found[g?.id] ? { ...g, status: found[g.id] } : g));
  const openFindings = {};
  for (const g of goals) {
    if (g.status !== 'yarım' && g.status !== 'hatalı') continue;
    const runs = (Array.isArray(g.flows) ? g.flows : []).map(f => [f, latestFlowRun(dir, f, host)])
      .filter(([, run]) => run).map(([f, run]) => `flows/${f}/${run}`);
    if (runs.length) openFindings[g.id] = runs;
  }
  return buildQueue({ ...list, goals }, openFindings, host.command);
}

// ---- runner files: state.json, report.md, runner.log, runner.lock ----

export function writeAtomic(path, text) {
  const tmp = `${path}.${process.pid}.tmp`;
  const file = openStateFile(tmp, constants.O_WRONLY | constants.O_CREAT | constants.O_TRUNC);
  try { writeSync(file, text); } finally { closeSync(file); }
  renameSync(tmp, path);
}

export function openStore(root, host) {
  const dir = stateDirectory(root, ['autopilot'], true, host.stateHost);
  return {
    dir,
    read() {
      let text;
      try { text = readState(join(dir, 'state.json')); }
      catch (error) { if (error.code === 'ENOENT') return null; throw error; }
      try {
        const state = JSON.parse(text);
        validateAutopilotState(state);
        return state;
      } catch (error) {
        throw new Exit(4, `autopilot/state.json okunamadı (${error.message}). Dosyayı düzelt ya da sil.`);
      }
    },
    write(state) {
      validateAutopilotState(state);
      writeAtomic(join(dir, 'state.json'), JSON.stringify(state, null, 2) + '\n');
      writeAtomic(join(dir, 'report.md'), renderReport(state));
    },
    log(slug, event) {
      const file = openStateFile(join(dir, 'runner.log'), constants.O_WRONLY | constants.O_APPEND | constants.O_CREAT);
      try { writeSync(file, `${iso()} ${slug} ${event.replace(/\s+/g, ' ')}\n`); } finally { closeSync(file); }
    },
    allowedTools() {
      try {
        const extra = JSON.parse(readState(join(dir, 'config.json'))).allowedTools ?? [];
        if (Array.isArray(extra) && extra.every(t => typeof t === 'string' && t.trim() && !t.startsWith('-'))) return extra;
        say('Uyarı: autopilot/config.json allowedTools bir metin listesi değil; yok sayıldı.');
      } catch (error) {
        if (error.code !== 'ENOENT') say(`Uyarı: autopilot/config.json okunamadı (${error.message}); yok sayıldı.`);
      }
      return [];
    },
  };
}

export function alive(pid) {
  try { process.kill(pid, 0); return true; } catch (error) { return error.code === 'EPERM'; }
}

const liveLock = held => Number.isSafeInteger(held?.pid) && held.pid > 0 && held.pid !== process.pid && alive(held.pid);

// Both hosts drive the same sibling worktree, so a runner of the other host on this project blocks this one.
// Read only: a missing state folder or lock means free.
export function otherRunner(root, stateHost) {
  let held;
  try { held = JSON.parse(readState(join(stateDirectory(root, ['autopilot'], false, stateHost), 'runner.lock'))); }
  catch { return null; }
  return liveLock(held) ? held.pid : null;
}

export function takeLock(store) {
  const path = join(store.dir, 'runner.lock');
  for (let i = 0; i < 2; i++) {
    try {
      const file = openStateFile(path, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL);
      try { writeSync(file, JSON.stringify({ pid: process.pid, started_at: iso() }) + '\n'); } finally { closeSync(file); }
      return () => {
        try { if (JSON.parse(readState(path)).pid === process.pid) unlinkSync(path); } catch { /* already gone */ }
      };
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
      let held = null;
      try { held = JSON.parse(readState(path)); } catch { /* unreadable lock counts as dead */ }
      if (liveLock(held)) throw new Exit(2, `Autopilot zaten çalışıyor (pid ${held.pid}).`);
      try { unlinkSync(path); } catch (e) { if (e.code !== 'ENOENT') throw e; }
      store.log('-', `ölü kilit devralındı (pid ${held?.pid ?? '?'})`);
    }
  }
  throw new Exit(2, 'Autopilot kilidi alınamadı; başka bir çalıştırıcı başlıyor olabilir.');
}

export function pause(ms) {
  if (process.env.BLUEPRINT_AUTOPILOT_NO_SLEEP === '1' || ms <= 0) return Promise.resolve();
  const until = Date.now() + ms;
  // Short ticks: after a machine sleep the target time is checked again, not the elapsed timer.
  return new Promise(resolve => {
    const tick = () => {
      const left = until - Date.now();
      if (left <= 0) resolve();
      else setTimeout(tick, Math.min(left, 60000));
    };
    tick();
  });
}
