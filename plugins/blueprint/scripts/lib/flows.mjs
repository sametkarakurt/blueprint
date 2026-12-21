import { slugPattern } from './state.mjs';

// One Flow Review run per file, kept beside its flow's map. Runs are journaled in flows.jsonl only.
export const flowRunFormat = new RegExp(`^flows/(${slugPattern})/(${slugPattern})\\.json$`);

// A run file inside a flow folder, apart from map.json and scenario.json.
export const flowRunFile = /^\d{4}-\d{2}-\d{2}-[0-9a-f]{8}\.json$/;
export const scenarioFormat = new RegExp(`^flows/(${slugPattern})/scenario\\.json$`);

const idFormat = new RegExp(`^${slugPattern}$`);
const hashFormat = /^[0-9a-f]{40}(?:[0-9a-f]{24})?$/;
const results = ['geçti', 'kaldı', 'atlandı'];
const kinds = ['normal', 'irreversible', 'never'];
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
  validateTest(run);
}

function validateTest(run) {
  if (run.parent_flow !== undefined && (typeof run.parent_flow !== 'string' || !idFormat.test(run.parent_flow))) {
    throw new Error('parent_flow must be a flow slug.');
  }
  if (run.tested === undefined || run.tested === false) return;
  if (run.tested !== true) throw new Error('tested must be true or false.');
  if (run.walked !== true) throw new Error('A tested run must be walked.');
  if (!Array.isArray(run.scenario_results) || !run.scenario_results.length) throw new Error('A tested run needs scenario_results.');
  for (const r of run.scenario_results) {
    if (!r || !text(r.step) || !results.includes(r.result) || typeof r.observed !== 'string' ||
      (r.result !== 'geçti' && !text(r.observed))) throw new Error(`Invalid scenario result: ${JSON.stringify(r)}`);
  }
  const hashes = run.file_hashes;
  if (!hashes || typeof hashes !== 'object' || Array.isArray(hashes) || !Object.keys(hashes).length ||
    !Object.values(hashes).every(h => typeof h === 'string' && hashFormat.test(h))) {
    throw new Error('A tested run needs file_hashes.');
  }
}

export function validateScenario(scenario, flow) {
  if (!scenario || typeof scenario !== 'object' || scenario.flow !== flow) throw new Error('Scenario flow must match its folder.');
  if (scenario.approved_at !== null && typeof scenario.approved_at !== 'string') throw new Error('approved_at must be a date or null.');
  if (!text(scenario.data_source)) throw new Error('A scenario names its test data source.');
  if (!Array.isArray(scenario.steps) || !scenario.steps.length || scenario.steps.length > 30) {
    throw new Error('A scenario has 1 to 30 steps.');
  }
  for (const s of scenario.steps) {
    if (!s || !text(s.step) || !text(s.action) || typeof s.input !== 'string' || !text(s.expected) ||
      !kinds.includes(s.kind) || typeof s.approved !== 'boolean') throw new Error(`Invalid scenario step: ${JSON.stringify(s)}`);
  }
}
