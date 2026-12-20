import { slugPattern } from './state.mjs';

// One Flow Review run per file, kept beside its flow's map. Runs are journaled in flows.jsonl only.
export const flowRunFormat = new RegExp(`^flows/(${slugPattern})/(${slugPattern})\\.json$`);

const idFormat = new RegExp(`^${slugPattern}$`);
const levels = ['akış', 'ekran'];
const types = ['hata', 'eksik', 'iyileştirme'];
const onScreen = ['doğrulandı', 'doğrulanmadı', 'gerekmez'];
const statuses = ['listed', 'picked', 'rejected', 'fixed'];
const score = n => Number.isInteger(n) && n >= 1 && n <= 3;
const text = s => typeof s === 'string' && s.trim() !== '';

export function validateFlowRun(run, flow, slug) {
  if (!run || typeof run !== 'object' || run.run !== slug) throw new Error('Run name must match its file.');
  if (run.flow !== flow) throw new Error('Flow must match its folder.');
  if (typeof run.date !== 'string' || typeof run.input !== 'string') throw new Error('Expected date and input strings.');
  if (typeof run.incremental !== 'boolean' || typeof run.walked !== 'boolean') {
    throw new Error('incremental and walked must be true or false.');
  }
  if (!Number.isInteger(run.screens) || run.screens < 1 || run.screens > 8) throw new Error('A flow has 1 to 8 screens.');
  if (!Number.isSafeInteger(run.agent_attempts) || run.agent_attempts < 0) {
    throw new Error('Expected a nonnegative agent_attempts count.');
  }
  if (!Array.isArray(run.findings)) throw new Error('Expected a findings list.');
  const open = run.findings.filter(f => f?.status !== 'fixed' && f?.status !== 'rejected');
  if (open.length > 12) throw new Error('A run lists at most 12 open findings.');
  for (const f of run.findings) {
    if (!f || typeof f.id !== 'string' || !idFormat.test(f.id) || !levels.includes(f.level) || !types.includes(f.type) ||
      !text(f.step) || !text(f.title) || !text(f.evidence) || !score(f.severity) || !score(f.effort) ||
      !onScreen.includes(f.on_screen) || !statuses.includes(f.status)) {
      throw new Error(`Invalid finding: ${JSON.stringify(f)}`);
    }
  }
}
