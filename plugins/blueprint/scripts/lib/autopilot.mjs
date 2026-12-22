import { slugPattern } from './state.mjs';
import { validateGoalList } from './goals.mjs';

export const jobStatuses = ['queued', 'running', 'waiting_limit', 'done', 'needs_review', 'stopped', 'failed', 'held'];

const idFormat = new RegExp(`^${slugPattern}$`);
const isObject = o => o && typeof o === 'object' && !Array.isArray(o);
const text = s => typeof s === 'string' && s.trim() !== '';

// Checked in this order; the first match names the hold reason.
// Keywords match at the start of a word only (prefixes allowed), so "controllers" and "author" do not hit.
const wordStart = alts => new RegExp(`(?<![\\p{L}\\p{N}])(?:${alts})`, 'iu');
const riskCategories = [
  ['ödeme', wordStart('[öo]deme|payment|checkout|stripe|iyzico|billing|fatura|abonelik|subscription')],
  ['migration', wordStart('migration|migrat|drop table|veri sil|delete data')],
  ['yetki', wordStart('yetki|izin|permission|rol(?:e|ler|ü|\\s|$)|admin|auth(?!ors?(?![\\p{L}\\p{N}]))')],
  ['kişisel veri', wordStart('kişisel veri|kvkk|gdpr|pii|tc kimlik')],
  ['kırıcı değişiklik', wordStart('breaking|kırıcı')],
  ['dış servis', wordStart('sms|e-posta gönder|send email|webhook')],
];
const riskPathPatterns = [/migrat/i, /(^|\/)(auth|permissions?|roles?|acl)[/.\-_]/i, /(pay|billing|stripe|checkout)/i, /(^|\/)\.env/];

export function riskReason(value) {
  const s = String(value ?? '');
  return riskCategories.find(([, re]) => re.test(s))?.[0] ?? null;
}

export function riskyPaths(paths) {
  return paths.filter(p => riskPathPatterns.some(re => re.test(p)));
}

// Missing and broken goals become Feature jobs in Goals order; risky ones are held.
export function buildQueue(list, openFindings = {}, command = '/blueprint:feature') {
  validateGoalList(list);
  const queue = [];
  const held = [];
  for (const g of list.goals) {
    if (g.status !== 'yok' && g.status !== 'yarım' && g.status !== 'hatalı') continue;
    const findings = g.status === 'yok' ? [] : openFindings[g.id] ?? [];
    const base = `${command} ${g.title} — kanıt: ${g.evidence}`;
    const request = `${base}${findings.length ? ` — açık bulgular: ${findings.join(', ')}` : ''} slug=${g.id} mod=otomatik`;
    const reason = riskReason(`${g.title} ${g.evidence} ${findings.join(' ')}`);
    const job = { id: g.id, title: g.title, request, status: reason ? 'held' : 'queued', attempts: 0 };
    if (reason) {
      job.reason = reason;
      held.push(job);
    } else {
      queue.push(job);
    }
  }
  return { queue, held };
}

export function validateAutopilotState(state) {
  if (!isObject(state) || !['run', 'root', 'base', 'night_branch', 'worktree', 'started_at'].every(k => text(state[k]))) {
    throw new Error('Autopilot state needs run, root, base, night_branch, worktree and started_at.');
  }
  if (!Number.isSafeInteger(state.consecutive_failures) || state.consecutive_failures < 0) {
    throw new Error('Expected a nonnegative consecutive_failures count.');
  }
  if (!Array.isArray(state.limit_waits) || !state.limit_waits.every(w => isObject(w) && text(w.at) && text(w.until) && Number.isFinite(w.minutes))) {
    throw new Error('Each limit wait has at, until and minutes.');
  }
  if (!Array.isArray(state.jobs)) throw new Error('Expected a jobs list.');
  const ids = new Set();
  for (const j of state.jobs) {
    if (!isObject(j) || !idFormat.test(j.id ?? '') || ids.has(j.id) || !text(j.title) || !text(j.request) ||
      !jobStatuses.includes(j.status) || !Number.isSafeInteger(j.attempts) || j.attempts < 0) {
      throw new Error(`Invalid job: ${JSON.stringify(j)}`);
    }
    if ((j.status === 'running' || j.status === 'waiting_limit') && !text(j.session_id)) {
      throw new Error(`Job ${j.id} is ${j.status} and needs a session_id.`);
    }
    if (j.status === 'held' && !text(j.reason)) throw new Error(`Held job ${j.id} needs a reason.`);
    const strings = ['model', 'effort', 'model_reason', 'branch', 'reason', 'started_at', 'finished_at'];
    if (strings.some(k => j[k] !== undefined && typeof j[k] !== 'string') ||
      (j.assumptions !== undefined && !(Number.isSafeInteger(j.assumptions) && j.assumptions >= 0)) ||
      (j.limit_requeued !== undefined && typeof j.limit_requeued !== 'boolean') ||
      ['unverified', 'failed'].some(k => j[k] !== undefined && !(Array.isArray(j[k]) && j[k].every(u => typeof u === 'string')))) {
      throw new Error(`Invalid optional fields on job ${j.id}.`);
    }
    const tokens = v => Number.isSafeInteger(v) && v >= 0;
    if (j.usage !== undefined && j.usage !== null && !(isObject(j.usage) && tokens(j.usage.input_tokens) && tokens(j.usage.output_tokens))) {
      throw new Error(`Invalid usage on job ${j.id}.`);
    }
    ids.add(j.id);
  }
  if (state.host !== undefined && !['claude', 'codex'].includes(state.host)) throw new Error('host is claude or codex.');
}

const labels = {
  queued: 'sırada', running: 'çalışıyor', waiting_limit: 'limit bekliyor', done: 'bitti',
  needs_review: 'inceleme', stopped: 'durdu', failed: 'hata', held: 'tutuldu',
};

// 310 minutes -> "5 sa 10 dk"; under an hour -> "30 dk".
const duration = minutes => {
  const m = Math.round(minutes);
  return m >= 60 ? `${Math.floor(m / 60)} sa ${m % 60} dk` : `${m} dk`;
};

export function renderReport(state) {
  const by = (...s) => state.jobs.filter(j => s.includes(j.status));
  const waited = state.limit_waits.reduce((sum, w) => sum + w.minutes, 0);
  const left = by('held', 'stopped', 'failed', 'needs_review');
  const lines = [
    `# Autopilot raporu — ${state.run}`,
    '',
    `Çalıştıran: ${state.host === 'codex' ? 'Codex' : 'Claude Code'}`,
    '',
    `Biten ${by('done').length} · İnceleme ${by('needs_review').length} · Duran ${by('stopped', 'failed').length} · ` +
      `Bekleyen ${by('queued', 'running', 'waiting_limit').length} · Sana kaldı ${left.length} · Limit beklemesi ${state.limit_waits.length} kez` +
      (state.limit_waits.length ? ` (toplam ${duration(waited)})` : ''),
    '',
    `Gece dalı: \`${state.night_branch}\` (temel: ${state.base})`,
    '',
    '## İşler',
    ...state.jobs.map(j => {
      const model = [j.model, j.effort].filter(Boolean).join('/');
      const parts = [j.branch ?? '—', model && j.model_reason ? `${model} (${j.model_reason})` : model].filter(Boolean);
      let line = `- [${labels[j.status]}] ${j.title} — ${parts.join(' · ')}`;
      if (state.host === 'codex') line += ` · token: ${j.usage ? j.usage.input_tokens + j.usage.output_tokens : 'ölçülmedi'}`;
      if (j.assumptions) line += ` · varsayım ${j.assumptions}`;
      if (j.unverified?.length) line += ` · doğrulanmayan: ${j.unverified.join(', ')}`;
      if (j.failed?.length) line += ` · başarısız: ${j.failed.join(', ')}`;
      return line;
    }),
    '',
    '## Sana kaldı',
    ...(left.length ? left.map(j => `- ${j.title} — ${j.reason ?? labels[j.status]}`) : ['- Yok.']),
    '',
  ];
  return lines.join('\n');
}
