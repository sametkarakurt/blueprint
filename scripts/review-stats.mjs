#!/usr/bin/env node
import { isMain, runCli } from '../plugins/blueprint/scripts/lib/state.mjs';
import { reviewCli } from '../plugins/blueprint/scripts/review-stats.mjs';

export { reviewStats, readMetrics } from '../plugins/blueprint/scripts/review-stats.mjs';

if (isMain(import.meta.url)) await runCli(() => reviewCli('.claude/blueprint/metrics.jsonl'));
