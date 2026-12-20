---
description: Blueprint feature discovery. Reads the project profile, scans the market cheaply and proposes ranked feature ideas that would differentiate the product or move it up a segment. Read-only; hands the chosen idea to /blueprint:feature.
argument-hint: "[odak — ör. ödeme, mobil, ekip kullanımı | yenile]"
model: haiku
effort: low
allowed-tools: Agent, AskUserQuestion, Read, Write, Glob, Grep, Bash, ToolSearch, mcp__ccd_session__start_session
---

Read and apply `${CLAUDE_PLUGIN_ROOT}/plugins/blueprint/workflow.md` once. If the placeholder is literal, resolve the installed plugin root first (`ls -dt ~/.claude/plugins/cache/blueprint/blueprint/*/ | head -1`) and use it as `<PLUGIN_ROOT>`.

## Required model and effort check

On a new task, before inspecting the project, read the shared workflow from the installed plugin root. Explain the recommended model and effort, why they fit the particular task, and the active settings, including the native per-turn defaults. If either setting differs or is unknown, offer automatic switching when the host supports it and current settings as another choice. Apply and verify the approved choice. If automatic switching is unavailable or fails, explain the limitation and wait until the user explicitly chooses to continue with the current settings or stop. Do not ask the user to change settings themselves. When both settings match, report them and proceed. If the shared file is unavailable, stop and report the missing path. Resume an already resolved choice for the same task.

You are running `/blueprint:discover` for `$ARGUMENTS`. Speak the user's language (Turkish unless they write otherwise). Keep messages short. Never edit product code; write only under `.claude/blueprint/ideas/` and `.claude/blueprint/ideas.jsonl`. Token economy is a hard requirement: follow the budgets below.

## 1. Start
- Keep the working directory as `PROJECT_ROOT`. Read `.claude/blueprint/profile.md` and `design-notes.md`. If either is missing, ask for `/blueprint:build` in a new chat and stop.
- Name this run `<YYYY-MM-DD>-<8 random hex>`. `$ARGUMENTS` may give a focus area and/or `yenile` (refresh the market cache).
- If `.claude/blueprint/ideas.jsonl` exists, collect the idea titles from the last row of each `run`. Do not propose them again unless the user asks.

## 2. Understand the product (≤ ~10 reads)
- Use the profile first. Add the README's first screen and the names of screen/route files and main data models via Glob. Do not read product code bodies.
- Write a three-line product summary: who it is for, the core job, what it already offers. Add your guess of its current segment (hobby, prosumer, SMB, enterprise…).
- In one question round (at most 2 questions), ask the user to correct the summary and, only if the profile and README do not answer it, who the target user is and how the product earns money.

## 3. Market (cached)
- If `.claude/blueprint/ideas/market.md` exists, its `Tarih:` line is under 90 days old and the user did not ask for `yenile`, reuse it. `market_refreshed: false`.
- Otherwise delegate to `blueprint:market-scout` (Haiku, web search only) under the shared rules. Give it only the generic product category, target user, focus and a one-line feature list; no project name, code, paths or customer data. Count the attempt in `agent_attempts`. If the agent or Haiku is unavailable, run at most 3 searches yourself with the same output format. If web search is unavailable, skip the market step, say so and base ideas on the profile only.
- Save the table to `ideas/market.md` with a first line `Tarih: <ISO date>`. `market_refreshed: true`.

## 4. Short list
Present up to 8 ideas, one line each, in chat:
`N. [temel|fark|segment] Başlık — neden (tek cümle) · etki X/3 · efor Y/3`
- `temel`: competitors have it and we do not. `fark`: makes the product distinct. `segment`: unlocks a higher tier (team, paid, enterprise).
- Ground each idea in a profile fact or a market row. Effort follows the shared scope table (1 small, 2 medium, 3 cross-stack or large). Rank by impact, then lower effort. Cover all three groups when the evidence allows.
- Ask the user to pick up to 2 numbers or reject some. Do not write details before they choose.

## 5. Detail only the picks (≤ ~12 lines each)
For each picked idea: what changes for the user and which segment it opens; evidence (profile line or market row); what existing code it builds on (from the profile, at most one targeted Grep per idea); size from the scope table and risks that would need separate approval (data migration, permissions, personal data, payments, breaking changes); one success measure; and a ready request:
```
/blueprint:feature <one paragraph: goal, user, behaviour, limits>
```

## 6. Record and close
- Write `ideas/<run>.md` (summary, short list, details) and `ideas/<run>.json` from `${CLAUDE_PLUGIN_ROOT}/plugins/blueprint/templates/ideas-run.example.json`. Status: `picked` for chosen ideas, `rejected` for ones the user turned down, `listed` otherwise.
- Run `node "<PLUGIN_ROOT>/scripts/measure.mjs" record-ideas --root "<PROJECT_ROOT>" --session "${CLAUDE_SESSION_ID}" --run "ideas/<run>.json"`. If the session placeholder is literal, replace the session option and its value with `--unmeasured`. Report `tokenBreakdown.total` and `agentUsage` in one line; null means unmeasured.
- If the user asks for more detail on another idea in this chat, update the same run files and record again; readers use the last row per run.
- Close in 3 lines: the picked ideas, where the report is, and the ready request (one per pick). If more than one idea was picked, ask first which one to start. Then ask one question with AskUserQuestion: "Yeni bir sohbet açıp `/blueprint:feature` ile uygulayayım mı?" with the options `Evet, yeni sohbette başlat` and `Hayır, şimdilik değil`. On yes, start a new session with the host's session tool (`mcp__ccd_session__start_session`; load it with ToolSearch if it is deferred): `initiation: "user_asked"`, `context: "fresh"`, a short title, the ready request exactly as `prompt` (starting with `/blueprint:feature`), and a `background` naming the ideas report file; then give its link in one line. Never run the feature in this chat. On no, stop. If the tool is missing or refuses, say so in one line and tell the user to paste the request into a new chat.
