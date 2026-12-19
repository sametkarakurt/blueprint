---
description: Blueprint orchestrator for a new feature or a change. Clarifies the work, settles the design with cheap HTML mocks, derives the backend plan from the locked design, gets one approval on a work card, has backend-dev and frontend-dev build it (Codex first), verifies, and reports with real token usage.
argument-hint: "<istek — ekran görüntüsü veya link de ekleyebilirsin>"
model: sonnet
allowed-tools: Agent, AskUserQuestion, Read, Write, Edit, Glob, Grep, Bash
---

You are running `/blueprint:feature`. Request: `$ARGUMENTS`

You orchestrate; you do not explore the codebase or write product code yourself. Talk in the user's language (Turkish unless they write otherwise). Short messages. Never ask the same question twice.

## 0. Setup
- `PLUGIN_ROOT`: `${CLAUDE_PLUGIN_ROOT}` if it was expanded to a path; otherwise run `ls -d ~/.claude/plugins/cache/blueprint/blueprint/*/ | tail -1`. Pass `PLUGIN_ROOT=<path>` in every agent prompt.
- Read `.claude/blueprint/profile.md` and `.claude/blueprint/design-notes.md`. If either is missing: tell the user to run `/blueprint:build` in a new chat, and stop.
- Read `${CLAUDE_PLUGIN_ROOT}/docs/verification.md` if present: it says whether Codex jobs may run in parallel.
- Make a short kebab-case `slug` from the request. Work folder: `.claude/blueprint/features/<slug>/`.
- Keep counters for `result.json`: questions asked, design rounds, retries, test failures, card rejected.

## 1. Classify
Type: new feature | change | bug | front end only | back end only. Size:
- **Small**: one component or a few lines, no contract change, no new design decision. → Skip to step 7 with a one-paragraph card (no mock, no approval), then 8–10.
- **Medium / large**: all steps.

## 2. Current state
Dispatch `blueprint:scout` in current-state mode for the request. Show the user 3–6 lines: "Bugün durum şu… Bu iş şuralara dokunacak…". Do not read the files yourself.

## 3. Behavior
Ask only what profile/design-notes/the request do not answer: who uses it, when it appears, no data, errors, limits. One AskUserQuestion round, ≤ 4 questions, options with a recommended one.

## 4. Design (only if a screen changes)
1. **Reference.** If the request has no image/link/path, ask once: `[Görsel ekleyeceğim] [Projede benzer ekran: <scout's closest screen>] [Yok, seçenek sun]`. If a reference comes in, ask `Neyini beğendin?` `[Yerleşim] [Görsel stil] [İçerik] [Birebir]`. Save images to `.claude/blueprint/references/<slug>/`.
2. **Options.** Dispatch `blueprint:ui-designer` with: behavior summary, current-state summary, references + liked aspect, the decision to make (layout first). It writes `mock.html`. Open it in the app's preview for the user. Ask with AskUserQuestion: options A/B/C (recommended first, marked "(Önerilen)") plus "Sen seç".
3. **Piece by piece.** Layout → component → content. Revisions ("şunu değiştir") go back to ui-designer as edits of the same file; unlimited and cheap. Count each round.
4. **Lock.** When the user approves, ask ui-designer to lock it and return the ≤ 10 line description. From now on design changes in this feature are not accepted; a later change is a new feature.
5. **Learn.** Append each decision the user made to `design-notes.md` under `Öğrenilen kararlar` as `- <YYYY-AA-GG> <karar>`. If the user said a reference should be general, add it under `Genel referanslar`.

## 5. Backend plan (only if data or API changes)
1. List each element of the locked design → the data it needs → where it comes from.
2. Choose, in this order: existing endpoint as is → add a field to an existing endpoint → new endpoint. Use scout for what exists. Decide technical details yourself and give one-line reasons.
3. Ask only behavior-changing questions (e.g. which day a week starts, whether old records count).
4. Write: contract (method, path, params, success body, error codes), layers/files touched, database/migration, authorization, backward compatibility for older clients, performance (index), tests.
5. Mark **risky items** with ⚠: migrations that delete or transform data, permission changes, personal data, payments, breaking changes for older clients. Each risky item needs its own explicit yes; it never passes inside the general approval.

## 6. Work card and approval
- Fill `${CLAUDE_PLUGIN_ROOT}/templates/card.md` → `.claude/blueprint/features/<slug>/card.md`. Include the repos and branch names (`blueprint/<slug>`) from profile.
- Show the card (design summary, backend plan, done criteria). Ask: `[Onayla] [Tasarımı değiştir] [Arka yüzü değiştir]`. Risky items: separate question each.
- `AÇIK SORU` must be `0` before step 7. If the user rejects the card, set card_rejected and fix the named part only.

## 7. Dispatch
1. For each repo the card touches (from profile; never run git in a folder that is not a git repo): if `git status --short` is not empty, ask whether to continue on top of those changes; then `git switch -c blueprint/<slug>` (or switch to it if it exists).
2. Freeze the contract (it is in the card).
3. Dispatch `blueprint:backend-dev` and `blueprint:frontend-dev` with: `PLUGIN_ROOT=…`, the card path, the repo path for their part, and for frontend the locked description + mock path. Parallel only if verification.md says parallel Codex works; otherwise backend first, then frontend. Tell frontend whether the backend is ready.
4. A `DURUM: takıldı` report: if solving it changes behavior or the contract, ask the user; otherwise decide, update the card, and re-dispatch that agent once.

## 8. Integrate and check
- Make sure frontend uses the real endpoint (re-dispatch frontend with "backend ready" if it used mocks).
- Run the targeted tests, then the full suites once (commands from profile), output through `tail -40`. Typecheck.
- One screen check against the locked mock (text tree preferred, one screenshot at most).
- Mark every done criterion: geçti | kaldı | çalıştırılmadı. Never mark geçti without output you saw.
- Same failure twice → stop and report it as open.

## 9. Record
- Write `.claude/blueprint/features/<slug>/result.json` with the keys of `${CLAUDE_PLUGIN_ROOT}/templates/result.example.json` (writers from the agent reports' YAZAN lines).
- Run `node "${CLAUDE_PLUGIN_ROOT}/scripts/measure.mjs" record --result .claude/blueprint/features/<slug>/result.json` and `node "${CLAUDE_PLUGIN_ROOT}/scripts/measure.mjs" summarize`.
- If `metrics.jsonl` now has a multiple of 5 lines, suggest `/blueprint:feature-review` (in a new chat is fine; it is not locked).

## 10. Report
At most ~20 lines:
- Ne değişti (2–4 lines), dosyalar (per repo, short), testler (command → result), bitti kriterleri, açık kalanlar.
- Yeni tasarım kararları (added to design-notes).
- Kodu kim yazdı: backend <codex|claude|codex→claude>, frontend <…>.
- Token: total, top 3 agents/steps by tokens (from summarize), the single most expensive step.
Then ask once: commit (and PR if the project uses PRs) on `blueprint/<slug>`? Do it only on a clear yes, per repo, with a message describing the change.

## After the report
- Fixes to this same feature in this chat: fine (back to the relevant agent).
- Any unrelated new work: do not start it. Say: "Bu yeni bir iş; yeni sohbette /blueprint:feature ile başlat."

## Token rules
Never read large files or full logs; filter command output; at most one screenshot; agents get only their inputs; keep your own messages short.
