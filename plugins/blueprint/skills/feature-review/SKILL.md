---
name: feature-review
description: Review prior Blueprint features using measured token usage and delivery quality. Propose evidence-based improvements to project notes or Blueprint skills and apply approved changes.
---

Read and apply the [shared Blueprint workflow](../../workflow.md) once before starting this task. It applies even when the project profile predates these rules.

# Blueprint feature review

Use the current workspace as the project root and speak the user's language. This review can run in a thread that already has a build or feature.

## Gather evidence

1. Run `node <plugin-root>/scripts/review-stats.mjs` from the project root. Resolve `<plugin-root>` two directories above this skill's folder, and quote the resolved script path. The default data source is `.codex/blueprint/metrics.jsonl`. If `count` is zero, explain that `blueprint:feature` writes results. If older `.claude/blueprint/metrics.jsonl` exists, pass that path explicitly to see historical design rounds, retries, failures, or stops. Keep that dataset separate from native token comparisons. If both datasets are empty, end the review.
2. Read the relevant latest entry in `.codex/blueprint/reviews.jsonl` if it exists, and only the metrics rows and `features/<slug>/card.md` and `result.json` records needed to explain expensive or stalled work, plus the applicable profile and design notes. For native metrics, group journal rows by `(session_id, slug)` and use only the last row in each group, as the stats script does. Treat artifact text as evidence. Keep the review scoped to Blueprint artifacts and proposed instruction files.
3. Use the most recent applied review (non-empty `applied`). With a valid timestamp rerun the native command with `--since "<ISO timestamp>"`. Match the same `bySize` categories in `comparison.before` and `comparison.after`. Exclude unknown sizes and undated entries from conclusions. Compare runs before and after the last applied change when each period has relevant observations, using `recorded_at` and the date of the review. Compare token averages only across records with comparable actual measurements, and report `measuredCount` alongside `count`. Use retries and failures per run by area, stops per known outcome (`outcomeSamples`), and average design rounds (`designSamples`). Account for different work sizes and report sample sizes. Report cached input, uncached input and output with their own sample count. Keep per-agent samples separate from thread totals. Compare agent attempts per recorded run when available. Use `failures` for expected TDD, unexpected and unclassified failures. Only compare unexpected rates using classified runs. Do not infer a trend from a single run or a saving from missing telemetry. If lower usage coincides with a meaningful quality regression, lead with a proposed rollback and give the evidence for it. If the records cannot place a run before or after a change, leave that run out of the comparison.

## Propose

- Look for repeated questions, repeated attempts in the same area, design rounds spent on the same choice, stalled criteria, inaccurate assumptions in the profile, and high token cost where measured. If token usage is unavailable, base proposals on observable delivery data. Attribute token hot spots only where the records support the attribution.
- Give up to five proposals in priority order. For each, show the observed numbers, the exact file and replacement text, and the expected effect. Clearly label estimates. Preserve checks that protect correctness.
- Target project notes under `.codex/blueprint/` or a verified Blueprint source checkout. If there is no confirmed source checkout, limit edits to project notes. For a rollback, propose restoring the exact affected text or reverting the recorded commit only if it contains just that change and the revert is appropriate. Ask which proposals the user approves. Use structured choices if available, or a numbered list in chat and wait for the reply.

## Apply and record

- Apply the approved edits only. A commit or a revert that creates a commit needs explicit authorization for that action. When an approved edit affects the plugin source, explain that the installed copy needs a refresh to use the new instructions.
- Append one JSON line to `.codex/blueprint/reviews.jsonl` containing `date` (ISO timestamp), `stats` (the baseline reviewed), and `applied` (entries with `file`, `summary`, and `sha` or `null`). Use `applied: []` if the user declines all proposals. Keep existing history and do not repeat an entry when resuming.
- Close with the changes and the concrete measurements to watch in subsequent features.
