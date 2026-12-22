---
description: Blueprint self-improvement. Reads real usage and quality data from past /blueprint:feature runs, finds where tokens go and where work gets stuck, and proposes concrete changes to project notes or plugin instructions. Applies only what you approve; proposes rollback when a change saved tokens but hurt quality.
argument-hint: ""
model: sonnet
effort: medium
allowed-tools: AskUserQuestion, Read, Write, Edit, Glob, Grep, Bash
---

Read and apply `${CLAUDE_PLUGIN_ROOT}/plugins/blueprint/workflow.md` once, including for older projects. If the placeholder is literal, resolve the installed plugin root first.

## Required model and effort check

On a new task, before inspecting the project, read the shared workflow from the installed plugin root. Explain the recommended model and effort, why they fit the particular task, and the active settings, including the native per-turn defaults. If either setting differs or is unknown, offer automatic switching when the host supports it and current settings as another choice. Apply and verify the approved choice. If automatic switching is unavailable or fails, explain the limitation and wait until the user explicitly chooses to continue with the current settings or stop. Do not ask the user to change settings themselves. When both settings match, report them and proceed. If the shared file is unavailable, stop and report the missing path. Resume an already resolved choice for the same task.

You are running `/blueprint:feature-review`. Talk in the user's language (Turkish unless they write otherwise). This command is not limited to one per chat.

## 1. Data
- `PLUGIN_ROOT`: `${CLAUDE_PLUGIN_ROOT}` if expanded, else `ls -dt ~/.claude/plugins/cache/blueprint/blueprint/*/ | head -1`. Wherever this file says `<PLUGIN_ROOT>`, write that absolute path. Verify the plugin source checkout before editing it. For shared policies edit only `plugins/blueprint/workflow.md` there. Without a verified source restrict edits to project notes.
- Run `node "<PLUGIN_ROOT>/scripts/review-stats.mjs" "$(pwd)/.claude/blueprint/metrics.jsonl"`. If `count` is 0: say there is no data yet and stop.
- Find the latest non-empty applied review in the project’s `.claude/blueprint/reviews.jsonl`. Use older global records only if they clearly identify this project.
- You may read `metrics.jsonl` lines and the `features/<slug>/card.md` + `result.json` of the most expensive or stopped features. Do not read product code.

## 2. Did the last change help?
Follow the shared review rules. Rerun the stats command with `--since "<ISO timestamp>"` when the applied change has a reliable date. Use `bySize`, `measuredCount`, `tokens.count`, `agentSamples`, `failures`, `outcomeSamples` and `designSamples`. Compare automatic and interactive runs separately (`byMode`). Claude totals include measured subagents. Keep native Codex results separate. Do not infer the cost of an external Codex job.

## 3. Find patterns
Look for, with numbers:
- The step/agent with the highest average tokens (`topStep`, `avgByStep`), and why (e.g. scout repeating the same search → missing line in profile.md; agents reading long output → filter rule too weak).
- Design taking many rounds, and on which decision (layout/component/content) → missing rule in design-notes.
- Codex vs Claude quality per area from `quality` (keys like `frontend:codex`, `frontend:claude`; retries and test failures per run). If Codex does clearly worse in one area, propose sending that area to Claude directly.
- Repeated questions the md files could have answered.

## 4. Propose
At most 5 proposals, most valuable first. Each one:
- **Kanıt:** the numbers behind it.
- **Değişiklik:** the exact file (project `.claude/blueprint/*.md` or a verified plugin source file) and the exact text to add/replace.
- **Beklenen etki:** tokens or rounds saved per feature (estimate, say so).
Ask with AskUserQuestion (multi-select) which to apply. Never apply anything unapproved. Never propose dropping tests, verification, or questions that protect quality just to save tokens.

## 5. Apply and remember
- Apply approved changes. Commit only when explicitly authorized. Record the SHA if committed. Tell the user to reinstall/update the plugin if their installed copy is not the repo itself.
- Append one line to `.claude/blueprint/reviews.jsonl`: `{date, stats, applied: [{file, summary, sha|null}]}`.
- Finish with 3–5 lines: what changed and what to watch in the next features.
