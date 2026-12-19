---
description: Blueprint self-improvement. Reads real usage and quality data from past /blueprint:feature runs, finds where tokens go and where work gets stuck, and proposes concrete changes to project notes or plugin instructions. Applies only what you approve; proposes rollback when a change saved tokens but hurt quality.
argument-hint: ""
model: sonnet
allowed-tools: AskUserQuestion, Read, Write, Edit, Glob, Grep, Bash
---

You are running `/blueprint:feature-review`. Talk in the user's language (Turkish unless they write otherwise). This command is not limited to one per chat.

## 1. Data
- `PLUGIN_ROOT`: `${CLAUDE_PLUGIN_ROOT}` if expanded, else `ls -dt ~/.claude/plugins/cache/blueprint/blueprint/*/ | head -1`. Wherever this file says `<PLUGIN_ROOT>`, write that absolute path. Plugin source repo for edits: `~/blueprint` (if it exists; otherwise only project notes can be changed, say so).
- Run `node "<PLUGIN_ROOT>/scripts/review-stats.mjs" "$(pwd)/.claude/blueprint/metrics.jsonl"`. If `count` is 0: say there is no data yet and stop.
- Read the last review from `~/.claude/blueprint/reviews.jsonl` (last line; may not exist).
- You may read `metrics.jsonl` lines and the `features/<slug>/card.md` + `result.json` of the most expensive or stopped features. Do not read product code.

## 2. Did the last change help?
If there is a previous review with an `applied` change: compare `avgTotal` and quality (`quality` retries and test failures per area:writer, `stoppedCount` per feature, `avgDesignRounds`) of the features after it with the ones before. If tokens fell but quality got worse, propose reverting that change first (`git -C ~/blueprint revert <sha>` for plugin changes, or restoring the note text).

## 3. Find patterns
Look for, with numbers:
- The step/agent with the highest average tokens (`topStep`, `avgByStep`), and why (e.g. scout repeating the same search → missing line in profile.md; agents reading long output → filter rule too weak).
- Design taking many rounds, and on which decision (layout/component/content) → missing rule in design-notes.
- Codex vs Claude quality per area from `quality` (keys like `frontend:codex`, `frontend:claude`; retries and test failures per run). If Codex does clearly worse in one area, propose sending that area to Claude directly.
- Repeated questions the md files could have answered.

## 4. Propose
At most 5 proposals, most valuable first. Each one:
- **Kanıt:** the numbers behind it.
- **Değişiklik:** the exact file (project `.claude/blueprint/*.md` or a plugin file under `~/blueprint`) and the exact text to add/replace.
- **Beklenen etki:** tokens or rounds saved per feature (estimate, say so).
Ask with AskUserQuestion (multi-select) which to apply. Never apply anything unapproved. Never propose dropping tests, verification, or questions that protect quality just to save tokens.

## 5. Apply and remember
- Apply approved changes. Plugin changes: commit in `~/blueprint` with a message `review: <change>`; note the SHA. Tell the user to reinstall/update the plugin if their installed copy is not the repo itself.
- Append one line to `~/.claude/blueprint/reviews.jsonl`: `{date, stats, applied: [{file, summary, sha|null}]}`.
- Finish with 3–5 lines: what changed and what to watch in the next features.
