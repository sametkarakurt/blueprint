# Blueprint Discover Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add `/blueprint:discover` (Claude) and `$blueprint:discover` (Codex): a low-token, read-only idea finder that ranks features which would differentiate the product or move it up a segment.

**Architecture:** Instruction files (command, skill, Haiku web agent) plus a small measurement extension: the session lock recognises `discover`, and `measure.mjs record-ideas` appends a validated run with usage to `ideas.jsonl`, separate from `metrics.jsonl`.

**Tech Stack:** Node.js 22 ESM, `node:test`.

**Spec:** `docs/superpowers/specs/2026-12-20-blueprint-discover-design.md`

## Global Constraints
- Never writes product code; state only under `.claude/blueprint/` or `.codex/blueprint/`.
- ≤ ~10 reads, ≤ 3 web searches, market cache 90 days, short list of 8, detail for 1–2 picks.
- Groups `temel` | `fark` | `segment`; impact/effort integers 1–3; status `picked` | `rejected` | `listed`.
- Discover rows never go into `metrics.jsonl`.

## Review Focus
- A run file whose `run` differs from its file name → rejected (test in Task 1).
- Recording a discover run in a session that ran a feature → usage null, not borrowed (Task 2/3).
- Invalid group/impact/status values → exit 1, nothing appended (Task 1).
- `/blueprint:discover` after a feature in the same Claude chat → blocked like other commands (Task 2).
- Recording the same run twice → two rows; readers use the last row per run (documented in the skill).

---

### Task 1: Shared run validation
**Files:** Create `plugins/blueprint/scripts/lib/ideas.mjs`; Test `tests/ideas.test.mjs`
**Produces:** `ideasRunFormat: RegExp` (matches `ideas/<slug>.json`, capture 1 = slug), `validateRun(run, slug): void` (throws).
- [ ] Failing tests: valid run passes; mismatched `run`, bad group, impact 4, bad status, non-boolean `market_refreshed`, >8 ideas each throw.
- [ ] Implement; run `node --test tests/ideas.test.mjs` → PASS.

### Task 2: Claude lock + `record-ideas`
**Files:** Modify `scripts/session-lock.mjs`, `scripts/measure.mjs`; Test `tests/claude-session-lock.test.mjs`, `tests/claude-measure.test.mjs`
**Consumes:** Task 1.
- [ ] Failing tests: `parseCommand('/blueprint:discover ödeme')` → `{command:'discover', args:'ödeme'}`; discover after feature blocked; `summarize --session X` works for a discover marker; `record-ideas --run ideas/r1.json` appends to `ideas.jsonl` with `usage.total` and not to `metrics.jsonl`; invalid run → status 1.
- [ ] Implement; `npm test` → PASS.

### Task 3: Codex lock + `record-ideas`
**Files:** Modify `plugins/blueprint/scripts/session-lock.mjs`, `plugins/blueprint/scripts/measure.mjs`; Test `tests/session-lock.test.mjs`, `tests/measure.test.mjs`
**Consumes:** Task 1.
- [ ] Failing tests: `claim discover <slug>` claimed with baseline; `record-ideas --run ideas/<slug>.json` returns thread delta and appends to `ideas.jsonl`; mismatched claim → usage null.
- [ ] Implement; `npm test` → PASS.

### Task 4: Instructions, agent, template, docs
**Files:** Create `commands/discover.md`, `agents/market-scout.md`, `plugins/blueprint/skills/discover/SKILL.md`, `plugins/blueprint/skills/discover/agents/openai.yaml`, `plugins/blueprint/templates/ideas-run.example.json`, `templates/ideas-run.example.json`; Modify `plugins/blueprint/workflow.md`, tests `structure.test.mjs` + `claude-structure.test.mjs`, `README.md`, both `plugin.json` (0.3.0).
- [ ] Update structure tests to expect the `discover` skill and template; run → FAIL.
- [ ] Write files; `npm test` → PASS.
