# Blueprint Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the `blueprint` Claude Code plugin: `/blueprint:build` (project profile + design notes), `/blueprint:feature` (orchestrator that clarifies, designs with HTML mocks, plans backend, dispatches Codex-first coding agents, verifies, reports), `/blueprint:feature-review` (metrics-driven improvement proposals), a one-feature-per-session lock and real token measurement.

**Architecture:** Mostly prompt files (commands + agents + templates) plus four dependency-free Node scripts for the parts that must be deterministic: session lock hook, Codex runner with limit fallback state, usage measurement from transcripts. Scripts are unit-tested with `node --test`; prompt files are guarded by a structure test and proven by acceptance runs. Measurement: the lock hook records the transcript path, and `measure.mjs` sums real usage from it (the spec's "hook or equivalent").

**Tech Stack:** Claude Code plugin format (`.claude-plugin/plugin.json`, `commands/`, `agents/`, `hooks/hooks.json`), Node ≥ 18 ESM (`.mjs`, built-ins only), `node:test`, Codex CLI (`codex exec`).

**Spec:** `docs/superpowers/specs/2026-12-19-blueprint-design.md`

## Global Constraints

- Plugin repo: `~/blueprint`; plugin name `blueprint`; commands `/blueprint:build`, `/blueprint:feature`, `/blueprint:feature-review`.
- Agents and models: `scout` = haiku, `ui-designer` = sonnet, `backend-dev` = sonnet, `frontend-dev` = sonnet; orchestrator commands pinned to sonnet (if frontmatter `model` is unsupported, the command tells the user to switch to Sonnet).
- Project state dir: `<cwd>/.claude/blueprint/` with `profile.md` (≤ ~150 lines), `design-notes.md` (≤ ~200 lines), `references/<slug>/`, `features/<slug>/{card.md,mock.html,result.json}`, `metrics.jsonl`, `current-session.json`.
- User state dir: `~/.claude/blueprint/` (overridable by env `BLUEPRINT_HOME`, used by tests) with `sessions/<session_id>.json` and `codex-status.json`.
- Agents never see chat history; they receive only the card, profile, design notes, mock (frontend) as listed in spec §5.
- Agent reports: ≤ 20 lines, fixed format, no code, no diffs.
- Two-attempt rule: the same failure not fixed in two attempts → stop and report.
- Card gate: `AÇIK SORU: 0` required before dispatch.
- Codex first for code writing via `codex exec`; Claude fallback on limit / missing Codex; verification always by Claude.
- User-facing text in the user's language (Turkish now). Prompt files themselves are written in English (*plan decision*).
- No deploy, no merge; commit/PR only after explicit user approval.
- Scripts: no npm dependencies; never crash on missing/corrupt state files (treat as empty).

## Review Focus

1. **Project root is not a git repo but contains several repos (Kochivo).** Branch creation and dirty-tree checks must run per repo listed in `profile.md`, never `git` at the non-git root. → covered by feature.md rules (Task 9) and acceptance run (Task 11).
2. **Prompt variations:** leading spaces, `/feature` vs `/blueprint:feature`, `/blueprint:feature-review` (must NOT be locked), plain text mentioning "/feature" mid-sentence (must not lock). → tests in Task 2.
3. **Codex missing or not logged in.** Must fall back to Claude once, without looping or marking a time-based limit. → tests in Task 3.
4. **Corrupt or missing state files** (`codex-status.json`, session markers, `current-session.json`, a bad line in `metrics.jsonl`). Scripts must treat them as empty and continue. → tests in Tasks 2, 3, 4.
5. **Transcript without subagent files / unknown layout.** Measurement must return main-session totals and mark agents as unavailable, not fail. → tests in Task 4.

---

### Task 1: Plugin scaffold, local marketplace, structure test

**Files:**
- Create: `.claude-plugin/plugin.json`, `.claude-plugin/marketplace.json`, `package.json`, `.gitignore`, `hooks/hooks.json` (empty `hooks: {}` for now)
- Test: `tests/structure.test.mjs`

**Interfaces:**
- Produces: `npm test` → `node --test tests/`; structure test that every later task extends by adding files.

- [ ] **Step 1: Write the failing structure test** `tests/structure.test.mjs`:
  - `plugin.json` parses; `name === "blueprint"`; has `version`, `description`.
  - `marketplace.json` parses; `name === "blueprint"`; `plugins[0].name === "blueprint"`, `plugins[0].source === "./"`.
  - `hooks/hooks.json` parses and has an object `hooks`.
  - For every `commands/*.md` and `agents/*.md`: starts with `---` frontmatter containing `description:`; agents also contain `name:` equal to the file name and `model:` in `{haiku, sonnet}`.
  - Every `${CLAUDE_PLUGIN_ROOT}/<path>` mentioned in any `.md` or `hooks.json` exists in the repo.
- [ ] **Step 2:** Run `node --test tests/` → FAIL (files missing).
- [ ] **Step 3:** Create the scaffold files. `package.json`: `{"name":"blueprint","private":true,"type":"module","scripts":{"test":"node --test tests/"}}`. `.gitignore`: `node_modules/`, `.DS_Store`.
- [ ] **Step 4:** Run `npm test` → PASS.
- [ ] **Step 5:** Install locally and confirm it loads: user runs `/plugin marketplace add ~/blueprint` and `/plugin install blueprint@blueprint` (installing is the user's action in their Claude settings; ask them). Expected: plugin listed as enabled.
- [ ] **Step 6:** Commit `chore: scaffold blueprint plugin`.

### Task 2: Session lock hook (spec §9)

**Files:**
- Create: `scripts/lib/state.mjs`, `scripts/session-lock.mjs`
- Modify: `hooks/hooks.json`
- Test: `tests/session-lock.test.mjs`

**Interfaces:**
- Produces (`scripts/lib/state.mjs`):
  - `blueprintHome(): string` — `process.env.BLUEPRINT_HOME ?? ~/.claude/blueprint`
  - `readJson(path: string, fallback: any): any` — missing or corrupt → `fallback`
  - `writeJson(path: string, value: any): void` — creates parent dirs
- Produces (`scripts/session-lock.mjs`):
  - `parseCommand(prompt: string): {command: "feature"|"build", args: string} | null` — matches `^\s*/(blueprint:)?(feature|build)(\s|$)`; `feature-review` → `null`.
  - `handlePrompt(input: {session_id, prompt, cwd, transcript_path}, now: Date): {block: boolean, reason?: string}`
  - CLI: reads hook JSON from stdin; on block prints `{"decision":"block","reason":<reason>}` to stdout, exit 0; otherwise prints nothing, exit 0.
  - Side effects on first allowed command: writes `<home>/sessions/<session_id>.json` = `{command, title, at}` (title = first 60 chars of args, or `"build"`) and `<cwd>/.claude/blueprint/current-session.json` = `{session_id, transcript_path, command, title, at}`; deletes session markers older than 30 days.

- [ ] **Step 1: Write failing tests** (each uses a temp `BLUEPRINT_HOME` and temp cwd):
  - `parseCommand("/blueprint:feature haftalık özet")` → `{command:"feature", args:"haftalık özet"}`
  - `parseCommand("  /feature x")` → feature; `parseCommand("/build")` → build
  - `parseCommand("/blueprint:feature-review")` → `null`; `parseCommand("bunu /feature ile yap")` → `null`
  - first `/feature a` in session S → `{block:false}`, marker and `current-session.json` written
  - second `/feature b` in S → `{block:true}` and `reason` contains `"a"` and `"/clear"`
  - `/build` then `/feature x` in S → second blocked
  - same prompt in a new session S2 → not blocked
  - corrupt marker file for S (invalid JSON) → treated as absent → not blocked, marker rewritten
  - marker 31 days old for another session → deleted after a call
- [ ] **Step 2:** `node --test tests/session-lock.test.mjs` → FAIL.
- [ ] **Step 3:** Implement. Block reason text (Turkish, exact): `Bu sohbette zaten bir feature çalıştı: "<title>". Yeni iş için /clear yaz ya da yeni sohbet aç.`
- [ ] **Step 4:** Tests → PASS.
- [ ] **Step 5:** Register in `hooks/hooks.json`: `UserPromptSubmit` → `node "${CLAUDE_PLUGIN_ROOT}/scripts/session-lock.mjs"`, timeout 5. `npm test` → PASS.
- [ ] **Step 6: Verify spec risks 1 and 4 in the real app** (desktop Code tab, plugin reinstalled): run `/blueprint:feature deneme` twice in one session (command file may be a placeholder that just says "ok"). Expected: second is blocked with the reason and no model reply. Then `/clear` and run again → allowed. Record results in `docs/verification.md` (risk, result, date). If blocking does not work for slash commands: add the fallback — first step of `feature.md`/`build.md` runs `node ${CLAUDE_PLUGIN_ROOT}/scripts/session-lock.mjs --check` (prints `BLOCKED: <reason>` and the command stops) — and note it.
- [ ] **Step 7:** Commit `feat: one feature per session lock`.

### Task 3: Codex runner with limit fallback (spec §5 "Kod yazıcı")

**Files:**
- Create: `scripts/lib/codex-status.mjs`, `scripts/run-codex.mjs`
- Test: `tests/codex-status.test.mjs`, `tests/run-codex.test.mjs`, fixture fake CLI `tests/fixtures/fake-codex.mjs`

**Interfaces:**
- Produces (`scripts/lib/codex-status.mjs`):
  - `DEFAULT_BACKOFF_MINUTES = 60` (*plan decision*; spec leaves the wait to the builder)
  - `readStatus(): {limitedUntil: string|null}` (from `<home>/codex-status.json`, corrupt → `{limitedUntil:null}`)
  - `isAvailable(now: Date): boolean`
  - `markLimited(now: Date, resetAt: Date|null): void` — stores `resetAt ?? now + 60 min`
  - `detectLimit(output: string, now: Date): {limited: boolean, resetAt: Date|null}` — limited when output matches `/usage limit|rate limit|quota|too many requests|\b429\b/i`; parses `try again in <N> (hours?|minutes?)` and `try again at <time>` when present (patterns refined in Step 6).
- Produces (`scripts/run-codex.mjs`) CLI:
  - `node run-codex.mjs --cd <dir> --prompt-file <file> --out <file>`
  - Exit codes: `0` done (last message in `--out`), `3` limited (prints `LIMITED until <iso>`), `4` codex unavailable (not installed / not logged in; prints `UNAVAILABLE: <why>`; does **not** call `markLimited`), `1` other failure (prints last 40 lines of output).
  - Before running: if `!isAvailable(now)` → exit 3 without calling Codex.
  - Runs `codex exec -C <dir> -s workspace-write --skip-git-repo-check -o <out> -` with the prompt on stdin. Binary path from env `BLUEPRINT_CODEX_BIN` (tests) else `codex`.
  - `--check` flag: prints `available` or `limited until <iso>` / `unavailable`, exit 0.

- [ ] **Step 1: Write failing tests** with temp `BLUEPRINT_HOME` and `BLUEPRINT_CODEX_BIN=tests/fixtures/fake-codex.mjs` (fake reads env `FAKE_MODE` = `ok|limit|limit-in-2h|notfound|crash`):
  - `detectLimit("You've hit your usage limit. Try again in 2 hours.", now).resetAt` = now + 2h
  - `detectLimit("ERROR: 429 Too Many Requests", now)` → limited, `resetAt` null
  - `detectLimit("compile error", now)` → not limited
  - `markLimited(now, null)` then `isAvailable(now + 59m)` false, `isAvailable(now + 61m)` true
  - corrupt `codex-status.json` → `isAvailable` true
  - runner `ok` → exit 0, `--out` file contains fake last message
  - runner `limit-in-2h` → exit 3, status stored with +2h; a second run → exit 3 **without** invoking fake (fake writes a marker file when invoked; assert absent)
  - runner `notfound` (bin path missing) → exit 4, status file unchanged
  - runner `crash` → exit 1
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement both files.
- [ ] **Step 4:** Run → PASS.
- [ ] **Step 5: Verify spec risk 6 (parallel):** in two temp git repos run two `run-codex.mjs` processes at once with a trivial prompt ("create hello.txt containing hi"). Expected: both exit 0 and both files exist. Record in `docs/verification.md`; if they conflict, record "sequential" (feature.md, Task 9, reads this).
- [ ] **Step 6: Verify spec risk 5 (limit text):** search the installed CLI for its limit message (`strings "$(readlink -f "$(which codex)")"` or its package files, grep `-i "usage limit\|try again"`). Add any found phrasing as a test case and adjust `detectLimit`. Record in `docs/verification.md`.
- [ ] **Step 7:** Commit `feat: codex runner with limit fallback`.

### Task 4: Usage measurement (spec §10 Ölçüm)

**Files:**
- Create: `scripts/measure.mjs`
- Test: `tests/measure.test.mjs`, fixtures `tests/fixtures/transcript/main.jsonl`, `tests/fixtures/transcript/main/subagents/*.jsonl`

**Interfaces:**
- Consumes: `<cwd>/.claude/blueprint/current-session.json` (Task 2).
- Produces:
  - `sumUsage(jsonlPath: string): {input:number, cacheWrite:number, cacheRead:number, output:number, total:number, byModel: Record<string, number>}` — sums `message.usage.{input_tokens, cache_creation_input_tokens, cache_read_input_tokens, output_tokens}` over lines with `type === "assistant"`; `total` = sum of the four; skips unparsable lines.
  - `sessionUsage(transcriptPath: string): {main, agents: Record<string, usage> | null}` — agents from `<transcriptPath without .jsonl>/subagents/*.jsonl` keyed by agent type when identifiable (else file name); dir missing → `agents: null`.
  - CLI `node measure.mjs summarize` (cwd = project) → prints JSON `{main, agents, total}` using `current-session.json`.
  - CLI `node measure.mjs record --result <features/<slug>/result.json>` → appends one line to `<cwd>/.claude/blueprint/metrics.jsonl`: result.json fields + `usage` + `session_id` + `plugin_sha` (`git -C ${pluginRoot} rev-parse --short HEAD`, or `null`).
  - `result.json` schema (written by the orchestrator, Task 9): `{slug, title, size:"small"|"medium"|"large", design_rounds:number, questions:number, retries:number, test_failures:number, card_rejected:boolean, outcome:"done"|"stopped", writers:{backend:"codex"|"claude"|"codex→claude"|null, frontend:same}, models:string[], date}`.

- [ ] **Step 1: Write failing tests:**
  - `sumUsage(main.jsonl)` equals hand-computed totals of the fixture (fixture: 3 assistant lines with known usage, 1 user line, 1 corrupt line)
  - `sessionUsage` with subagent fixtures → `agents` has two keys with their sums
  - `sessionUsage` when subagents dir missing → `agents === null`, `main` correct
  - `record` with a bad existing line in `metrics.jsonl` → appends new line, keeps file, exit 0
  - `summarize` with missing `current-session.json` → prints `{"error":"no-session"}`, exit 0
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run → PASS.
- [ ] **Step 5: Verify spec risk 2** on this machine: run `summarize` against a real session that used a subagent (`~/.claude/projects/<project>/<id>.jsonl` and its `<id>/subagents/`). Check how agent type is identifiable in those files; adjust keying; record in `docs/verification.md`. If subagent usage is not available, keep `agents: null` (spec fallback: total only).
- [ ] **Step 6:** Commit `feat: real token usage measurement`.

### Task 5: Templates

**Files:**
- Create: `templates/profile.md`, `templates/design-notes.md`, `templates/card.md`, `templates/codex-prompt.md`, `templates/agent-report.md`, `templates/result.example.json`
- Modify: `tests/structure.test.mjs` (templates exist; `result.example.json` matches Task 4 schema keys)

**Interfaces:**
- Produces section headings later prompts rely on:
  - `profile.md`: `## Repolar` (path, role, stack, git yes/no per repo), `## Ön yüz`, `## Arka yüz`, `## Ortak`, `## Komutlar` (lint, typecheck, test, single test, build, run app/see screen), `## Kurallar ve kapalı alanlar`, `## Bitti tanımı`. Every checklist item of spec §6 appears as a line `- <madde>: <değer> (kaynak: <dosya>)`.
  - `design-notes.md`: `## Görsel temel`, `## Bileşenler`, `## Ekran düzeni`, `## Davranış ve içerik`, `## Genel referanslar`, `## Öğrenilen kararlar` (dated one-liners).
  - `card.md`: `# <başlık>`, `## Tasarım` (önce/sonra, bileşenler, durumlar, metinler, mock yolu), `## Arka yüz` (veri ihtiyacı, karar+gerekçe, kontrat, DB, yetki, uyum, performans, testler, `⚠ Riskli maddeler`), `## Bitti kriterleri` (checkbox list), `## Repolar ve branch'ler`, last line `AÇIK SORU: <n>`.
  - `codex-prompt.md`: placeholders `{{ROLE}}` (backend|frontend), `{{CARD}}`, `{{PROFILE_RULES}}`, `{{MOCK_DESCRIPTION}}`, `{{REPO_DIR}}`; instructs Codex to implement only the card, follow the contract exactly, write the listed tests, run them, not touch files outside its role, and end with a ≤ 20 line summary.
  - `agent-report.md`: fixed format — `DURUM: bitti|takıldı`, `YAZAN: codex|claude|codex→claude`, `DOSYALAR:`, `TESTLER: <komut> → geçti|kaldı|çalıştırılmadı`, `KONTRAT: uyumlu|uyumsuz (<neden>)`, `SORUNLAR:`; ≤ 20 lines.
- [ ] **Step 1:** Extend structure test (template files exist; `card.md` ends with `AÇIK SORU:`; `result.example.json` has exactly the Task 4 keys). Run → FAIL.
- [ ] **Step 2:** Write templates. Run `npm test` → PASS.
- [ ] **Step 3:** Commit `feat: blueprint templates`.

### Task 6: `scout` agent and `/blueprint:build` (spec §6)

**Files:**
- Create: `agents/scout.md`, `commands/build.md`
- Test: `tests/structure.test.mjs` (already covers frontmatter)

**Interfaces:**
- Consumes: `templates/profile.md`, `templates/design-notes.md`, Task 2 lock.
- Produces: `.claude/blueprint/profile.md` and `design-notes.md` in the user's project.

- [ ] **Step 1: `agents/scout.md`** — frontmatter `name: scout`, `model: haiku`, `tools: Read, Grep, Glob, Bash`. Rules: answer only the question asked; return `dosya:satır` list + ≤ 5 sentences; read files by line range, never whole large files; never edit; for "inventory" requests return each checklist item as `bulundu|tutarsız|yok` with source and, for `tutarsız`, every variant with usage count.
- [ ] **Step 2: `commands/build.md`** — frontmatter `description`, `model: sonnet`, `allowed-tools` incl. `Agent, AskUserQuestion, Read, Write, Edit, Glob, Grep, Bash`. Flow exactly as spec §6:
  1. If `.claude/blueprint/profile.md` exists → update mode (only changed/open items).
  2. Dispatch `scout` (one call per area: ön yüz, arka yüz, ortak; parallel) with the full §6 checklist; also summarize `AGENTS.md`/`CLAUDE.md` if present. Detect multi-repo roots (sub-folders with `.git`).
  3. Ask only `tutarsız`/`yok` items, ≤ 4 questions per `AskUserQuestion` round, options from real variants (with counts) or a proposed default marked "(Önerilen)".
  4. No design system at all → dispatch `ui-designer` (Task 7) for 2–3 style directions in one HTML preview; user picks.
  5. Write both files from templates within line limits; finish only when open items = 0 and say so: `Açık madde: 0`.
- [ ] **Step 3:** `npm test` → PASS.
- [ ] **Step 4: Manual check** on a small sample project (`~/blueprint/tests/sample-app`, create a tiny React + Express app with two inconsistent button styles and no palette file): run `/blueprint:build`; expected: asks about button style (shows both variants with counts) and palette (offers default), writes both files, ends with `Açık madde: 0`. Note result in `docs/verification.md`.
- [ ] **Step 5:** Commit `feat: scout agent and build command`.

### Task 7: `ui-designer` agent (spec §8)

**Files:**
- Create: `agents/ui-designer.md`

**Interfaces:**
- Consumes: behavior summary, `design-notes.md`, optional reference images + "what you liked" answer, `profile.md` target screen size.
- Produces: `.claude/blueprint/features/<slug>/mock.html` (single file, no external deps, options side by side in device frames, each labelled A/B/C, recommended one marked ★ with one-line reason) and a text description per option; for build-mode: style directions page.

- [ ] **Step 1:** Write the agent: `model: sonnet`, `tools: Read, Write, Glob, Grep`. Rules: only colors/components from `design-notes.md` (except style-direction mode); 2–3 options, 1–2 when a reference exists; one decision at a time when told (layout → component → content); apply "liked" aspect of reference only, no foreign branding unless "birebir"; revise by editing the existing file; return ≤ 15 lines: options, recommendation, mock path, and a ≤ 10 line text description of the chosen/locked design for the card.
- [ ] **Step 2:** `npm test` → PASS.
- [ ] **Step 3:** Commit `feat: ui-designer agent`.

### Task 8: `backend-dev` and `frontend-dev` agents (spec §5, §11)

**Files:**
- Create: `agents/backend-dev.md`, `agents/frontend-dev.md`

**Interfaces:**
- Consumes: `card.md`, `profile.md`, (frontend) `design-notes.md` + mock description; `scripts/run-codex.mjs` (Task 3); `templates/codex-prompt.md`, `templates/agent-report.md`.
- Produces: code changes in the assigned repo(s), report in `agent-report.md` format.

- [ ] **Step 1:** Write both agents (`model: sonnet`, `tools: Read, Edit, Write, Bash, Grep, Glob`). Shared procedure:
  1. Fill `codex-prompt.md` → write to a temp file; run `node ${CLAUDE_PLUGIN_ROOT}/scripts/run-codex.mjs --cd <repo> --prompt-file <tmp> --out <tmp-out>`.
  2. Exit 0 → `YAZAN: codex`. Exit 3/4 → implement yourself; if `git diff` in the repo is non-empty, continue from it (`YAZAN: codex→claude`), else `YAZAN: claude`. Exit 1 → treat as one failed attempt, retry once via Codex, then yourself.
  3. Verify yourself: targeted tests first, full suite once, only the audit/lint scripts relevant to the touched area, output filtered (`| tail -40` or grep failures); typecheck against the contract; quick look at risky files only (auth, migration, personal data). Fix failing tests by asking Codex again (if available) else yourself. Two-attempt rule.
  4. Never change the contract; if it cannot be implemented → stop with `DURUM: takıldı` and the reason.
  - Role boundaries: backend-dev never edits front-end files; frontend-dev owns API client and types on the front end and uses contract-shaped mock data until told the backend is ready.
  - frontend-dev additionally: implement the locked mock exactly; no alternative designs; screen check at most once (accessibility/text tree preferred, else one screenshot).
- [ ] **Step 2:** `npm test` → PASS.
- [ ] **Step 3:** Commit `feat: backend-dev and frontend-dev agents`.

### Task 9: `/blueprint:feature` orchestrator (spec §7, §8, §11)

**Files:**
- Create: `commands/feature.md`

**Interfaces:**
- Consumes: everything above; `docs/verification.md` decisions (parallel vs sequential Codex, lock fallback, model pinning).
- Produces: `features/<slug>/card.md`, `mock.html`, `result.json`; metrics line via `measure.mjs record`; final report.

- [ ] **Step 1:** Write `commands/feature.md` (`model: sonnet`, `argument-hint: <istek>`, `allowed-tools: Agent, AskUserQuestion, Read, Write, Edit, Glob, Grep, Bash`). It must encode, in order:
  1. Prerequisite: `profile.md` + `design-notes.md` exist, else tell the user to run `/blueprint:build` and stop.
  2. Classify type and size; small-job rule (single component / few lines, no contract change, no new design decision) → do directly via the relevant dev agent, then report.
  3. `scout` for current state; show "bugün durum / dokunacağı yerler" summary.
  4. Behavior questions only where md files have no answer.
  5. Design step (UI changes): reference question (`[Görsel ekleyeceğim] [Projede benzer ekran: …] [Yok, seçenek sun]`, skipped if provided in the request), "Neyini beğendin?" (`[Yerleşim] [Görsel stil] [İçerik] [Birebir]`), save references to `references/<slug>/`; `ui-designer` options; open `mock.html` in the app's preview; decisions piecewise; unlimited mock revisions; "sen seç" applies recommendation; on approval lock mock; append new decisions to `design-notes.md → Öğrenilen kararlar`.
  6. Backend plan derived from the locked design (data per element; existing endpoint → add field → new endpoint; behavior-only questions; risky items flagged, separate approval).
  7. Write `card.md`; ask approval (whole or per section); refuse to dispatch while `AÇIK SORU` ≠ 0.
  8. Per repo in `profile.md`: if dirty → ask; create branch `blueprint/<slug>`; never run git at a non-git root.
  9. Dispatch `backend-dev` and `frontend-dev` (parallel or sequential per `docs/verification.md`); handle `takıldı` (ask the user only if behavior changes).
  10. Integration: connect real endpoint, targeted + one full test run, contract typecheck, one screen check; mark each Bitti kriteri `geçti|kaldı|çalıştırılmadı`.
  11. Write `result.json`; run `measure.mjs record`; report: değişenler, dosyalar, testler, açık kalanlar, yeni kararlar, token (from `measure.mjs summarize`: total, per agent, top step), kodu kim yazdı.
  12. Ask approval for commit/PR; same-feature fixes allowed in this session; unrelated new work → tell the user to open a new session.
  13. After every 5th line in `metrics.jsonl`, suggest `/blueprint:feature-review`.
- [ ] **Step 2:** `npm test` → PASS.
- [ ] **Step 3:** Commit `feat: feature orchestrator`.

### Task 10: `/blueprint:feature-review` (spec §10)

**Files:**
- Create: `commands/feature-review.md`, `scripts/review-stats.mjs`
- Test: `tests/review-stats.test.mjs`

**Interfaces:**
- Produces: `reviewStats(lines: object[]): {count, avgTotal, avgByStep: Record<string,number>, topStep, avgDesignRounds, retriesByWriter: {codex:number, claude:number}, testFailuresByWriter, stoppedCount}`; CLI `node review-stats.mjs <metrics.jsonl>` prints JSON (bad lines skipped).

- [ ] **Step 1: Failing tests:** fixture of 4 metrics lines → exact expected averages; `topStep` is the step with highest average; lines without `agents` usage still counted in totals; empty file → `{count:0}`.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement. **Step 4:** Run → PASS.
- [ ] **Step 5:** Write `commands/feature-review.md` (`model: sonnet`): run `review-stats.mjs`; compare to the previous review stored in `~/.claude/blueprint/reviews.jsonl` (if any) — if tokens fell but quality (retries, test failures, stopped) worsened, propose rollback of the last applied change (plugin git SHA); produce ≤ 5 concrete proposals, each: target file (project md or plugin file), exact change, expected saving, evidence; apply only approved ones; plugin changes committed in `~/blueprint`; append this review's stats to `reviews.jsonl`. Not subject to the session lock.
- [ ] **Step 6:** `npm test` → PASS. Commit `feat: feature-review`.

### Task 11: README and acceptance runs (spec §14)

**Files:**
- Create: `README.md` (Turkish: what it is, install commands, the three commands, where files go, Codex requirement, limits)
- Modify: `docs/verification.md`

- [ ] **Step 1:** Write README.
- [ ] **Step 2: Acceptance — single repo:** in `tests/sample-app`, `/blueprint:build` → `Açık madde: 0`; new session, `/blueprint:feature` for a small UI+API change → completes with ≤ 3 approvals, tests pass, report shows tokens and writer.
- [ ] **Step 3: Acceptance — Kochivo (multi-repo, non-git root):** `/blueprint:build` from `~/kochivo` → open items 0, `profile.md` lists the repos; new session, one feature touching API + mobile → branches created per repo, tests pass, report correct. Do **not** commit to Kochivo repos without the user's approval.
- [ ] **Step 4: Acceptance — lock:** second `/blueprint:feature` in the same session is blocked.
- [ ] **Step 5: Acceptance — fallback:** set `codex-status.json` `limitedUntil` to +1h; run a small feature → completes with `YAZAN: claude`; remove the file.
- [ ] **Step 6: Acceptance — review:** after ≥ 1 metrics line, `/blueprint:feature-review` produces at least one data-backed proposal.
- [ ] **Step 7:** Record all results in `docs/verification.md`; commit `docs: readme and acceptance results`.
