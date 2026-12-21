import { slugPattern } from './state.mjs';

// Worst first; the goal list is sorted in this order too.
export const statuses = ['hatalı', 'yarım', 'yok', 'var', 'geçti'];
// Runs are date-hex named, so goals/list.json is never taken for a run.
export const goalsRunFormat = /^goals\/(\d{4}-\d{2}-\d{2}-[0-9a-f]{8})\.json$/;

const idFormat = new RegExp(`^${slugPattern}$`);
const hashFormat = /^[0-9a-f]{40}(?:[0-9a-f]{24})?$/;
const sources = ['doküman', 'kod', 'kullanıcı'];
const modes = ['ilk', 'güncelleme', 'yenile'];
const text = s => typeof s === 'string' && s.trim() !== '';
const score = n => Number.isInteger(n) && n >= 1 && n <= 3;
const count = n => Number.isSafeInteger(n) && n >= 0;
const isObject = o => o && typeof o === 'object' && !Array.isArray(o);

export function validateGoalList(list) {
  if (!isObject(list) || !['kod', 'doküman'].includes(list.source)) throw new Error('A goal list comes from kod or doküman.');
  if (list.source === 'doküman' ? !(isObject(list.doc) && text(list.doc.path) && hashFormat.test(list.doc.hash ?? '')) : list.doc !== null) {
    throw new Error('A document list names its document and hash; a code list has doc: null.');
  }
  if (!text(list.updated)) throw new Error('Expected an updated date.');
  if (!isObject(list.file_hashes) || !Object.values(list.file_hashes).every(h => typeof h === 'string' && hashFormat.test(h))) {
    throw new Error('Expected file_hashes.');
  }
  if (!Array.isArray(list.goals) || list.goals.length > 40) throw new Error('A goal list has at most 40 goals.');
  const ids = new Set();
  for (const g of list.goals) {
    if (!g || !idFormat.test(g.id ?? '') || ids.has(g.id) || !text(g.title) || !sources.includes(g.source) || !text(g.evidence) ||
      !score(g.priority) || !statuses.includes(g.status) || !Array.isArray(g.flows) || !g.flows.every(f => idFormat.test(f)) ||
      !Array.isArray(g.skipped) || !g.skipped.every(text) || (g.note !== undefined && typeof g.note !== 'string')) {
      throw new Error(`Invalid goal: ${JSON.stringify(g)}`);
    }
    ids.add(g.id);
  }
}

export function validateGoalsRun(run, slug) {
  if (!isObject(run) || run.run !== slug) throw new Error('Run name must match its file.');
  if (!text(run.date) || !modes.includes(run.mode) || !['kod', 'doküman'].includes(run.source)) {
    throw new Error('Expected date, mode and source.');
  }
  if (!count(run.goals_total) || run.goals_total > 40 || !isObject(run.counts) ||
    Object.keys(run.counts).sort().join() !== [...statuses].sort().join() || !Object.values(run.counts).every(count) ||
    Object.values(run.counts).reduce((a, b) => a + b, 0) !== run.goals_total) {
    throw new Error('Status counts must add up to goals_total.');
  }
  if (!Array.isArray(run.picked) || run.picked.length > run.goals_total ||
    !run.picked.every(p => idFormat.test(p?.id ?? '') && /^[/$]blueprint:/.test(p.request ?? ''))) {
    throw new Error('Each pick names a goal and a ready Blueprint request.');
  }
  if (!count(run.agent_attempts)) throw new Error('Expected a nonnegative agent_attempts count.');
}

// The newest test walk; a plain review after it neither passes nor fails the flow.
export function lastTestedRun(runs) {
  return runs.findLast(run => run.tested) ?? null;
}

// Status of one flow from its Flow Review runs (date order); null leaves the stored status in place.
// Open findings come from the newest run; pass, fail and staleness from the newest test walk.
export function flowStatus(runs, currentHashes) {
  const none = { status: null, skipped: [], stale: false };
  const latest = runs.at(-1);
  if (!latest) return none;
  const open = latest.findings.filter(f => f.status === 'listed' || f.status === 'picked');
  const test = lastTestedRun(runs);
  const results = test ? test.scenario_results : [];
  if (results.some(r => r.result === 'kaldı') || open.some(f => f.type === 'hata')) return { ...none, status: 'hatalı' };
  if (open.some(f => f.type === 'eksik')) return { ...none, status: 'yarım' };
  if (!test) return none;
  if (Object.entries(test.file_hashes).some(([path, hash]) => currentHashes[path] !== hash)) {
    return { status: 'var', skipped: [], stale: true };
  }
  return { status: 'geçti', skipped: results.filter(r => r.result === 'atlandı').map(r => r.step), stale: false };
}

// The worst sub-flow decides the goal.
export function goalStatus(goal, flowResults) {
  const stored = { status: goal.status, skipped: goal.status === 'geçti' ? goal.skipped : [], stale: false };
  const found = flowResults.map(r => (r?.status ? r : stored));
  if (!found.length) return { ...stored };
  const status = statuses[Math.min(...found.map(r => statuses.indexOf(r.status)))];
  return { status, skipped: [...new Set(found.flatMap(r => r.skipped))], stale: found.some(r => r.stale) };
}
