import { slugPattern } from './state.mjs';

// One Discover run per file. Runs are journaled in ideas.jsonl, never in metrics.jsonl.
export const ideasRunFormat = new RegExp(`^ideas/(${slugPattern})\\.json$`);

const groups = ['temel', 'fark', 'segment'];
const statuses = ['picked', 'rejected', 'listed'];
const score = n => Number.isInteger(n) && n >= 1 && n <= 3;

export function validateRun(run, slug) {
  if (!run || typeof run !== 'object' || run.run !== slug) throw new Error('Run name must match its file.');
  if (typeof run.market_refreshed !== 'boolean') throw new Error('market_refreshed must be true or false.');
  if (!Number.isSafeInteger(run.agent_attempts) || run.agent_attempts < 0) {
    throw new Error('Expected a nonnegative agent_attempts count.');
  }
  if (!Array.isArray(run.ideas) || run.ideas.length > 8) throw new Error('A run lists at most 8 ideas.');
  for (const idea of run.ideas) {
    if (typeof idea?.title !== 'string' || !idea.title.trim() || !groups.includes(idea.group) ||
      !score(idea.impact) || !score(idea.effort) || !statuses.includes(idea.status)) {
      throw new Error(`Invalid idea: ${JSON.stringify(idea)}`);
    }
  }
}
