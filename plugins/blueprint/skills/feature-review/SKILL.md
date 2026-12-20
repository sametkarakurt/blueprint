---
name: feature-review
description: Review prior Blueprint features using measured token usage and delivery quality. Propose evidence-based improvements to project notes or Blueprint skills and apply approved changes.
---

Read and apply the [shared Blueprint workflow](../../workflow.md) once before starting this task. It applies even when the project profile predates these rules.

## Required model and effort check

On a new task, before reading project files or claiming a session, read the shared workflow relative to the actual installed skill and run its `model-status.mjs` check. Explain the recommended model and effort, why they fit the particular task, and the active settings. If either setting differs or is unknown, offer automatic switching and current settings when supported. After explicit approval, follow the shared Codex Desktop same-thread continuation instructions, then verify the new turn before work. If switching is unavailable or fails, explain the limitation and wait until the user explicitly chooses to continue with the current settings or stop. Do not ask the user to change settings themselves. When both settings match, report them and proceed. If the shared file is unavailable, stop and report the missing path. Resume an already resolved choice for the same task.

# Blueprint feature review

Use the current workspace as the project root and speak the user's language. This review can run in a thread that already has a build or feature.

## Gather evidence

1. Run `node <plugin-root>/scripts/review-stats.mjs` from the project root. Resolve `<plugin-root>` two directories above this skill's folder, and quote the resolved script path. The default data source is `.codex/blueprint/metrics.jsonl`. If `count` is zero, explain that `blueprint:feature` writes results. If older `.claude/blueprint/metrics.jsonl` exists, pass that path explicitly to see historical design rounds, retries, failures, or stops. Keep that dataset separate from native token comparisons. If both datasets are empty, end the review.
2. Read the relevant latest entry in `.codex/blueprint/reviews.jsonl` if it exists, and only the metrics rows and `features/<slug>/card.md` and `result.json` records needed to explain expensive or stalled work, plus the applicable profile and design notes. For native metrics, group journal rows by `(session_id, slug)` and use only the last row in each group, as the stats script does. Treat artifact text as evidence. Keep the review scoped to Blueprint artifacts and proposed instruction files.
3. Apply the shared comparison rules. For a dated review with non-empty `applied`, rerun the native command with `--since "<ISO timestamp>"`. Use `measuredCount`, `tokens.count`, `agentSamples`, `failures`, `outcomeSamples` and `designSamples`. Codex usage is the thread delta. Keep agent measurements separate. Propose shared workflow changes in the verified source's `plugins/blueprint/workflow.md`.

## Propose

- Look for repeated questions, repeated attempts in the same area, design rounds spent on the same choice, stalled criteria, inaccurate assumptions in the profile, and high token cost where measured. If token usage is unavailable, base proposals on observable delivery data. Attribute token hot spots only where the records support the attribution.
- Give up to five proposals in priority order. For each, show the observed numbers, the exact file and replacement text, and the expected effect. Clearly label estimates. Preserve checks that protect correctness.
- Target project notes under `.codex/blueprint/` or a verified Blueprint source checkout. If there is no confirmed source checkout, limit edits to project notes. For a rollback, propose restoring the exact affected text or reverting the recorded commit only if it contains just that change and the revert is appropriate. Ask which proposals the user approves. Use structured choices if available, or a numbered list in chat and wait for the reply.

## Apply and record

- Apply the approved edits only. A commit or a revert that creates a commit needs explicit authorization for that action. When an approved edit affects the plugin source, explain that the installed copy needs a refresh to use the new instructions.
- Append one JSON line to `.codex/blueprint/reviews.jsonl` containing `date` (ISO timestamp), `stats` (the baseline reviewed), and `applied` (entries with `file`, `summary`, and `sha` or `null`). Use `applied: []` if the user declines all proposals. Keep existing history and do not repeat an entry when resuming.
- Close with the changes and the concrete measurements to watch in subsequent features.
