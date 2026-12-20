# Blueprint Flow Review Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add `/blueprint:flow-review` (Claude) and `$blueprint:flow-review` (Codex): a read-only, low-token reviewer that maps one multi-screen user flow, finds bugs, gaps and improvements with evidence, and hands the picked ones to Blueprint Feature.

**Architecture:** Same pattern as Discover. Instruction files (Claude command, Codex skill, a Sonnet walker agent) plus a small code layer: shared run validation (`lib/flows.mjs`), a deterministic zero-token scanner (`flow-scan.mjs`), session locks that recognise `flow-review`, and `measure.mjs record-flow` writing to `flows.jsonl` in both hosts.

**Tech Stack:** Node.js 22 ESM, `node:test`, no dependencies.

**Spec:** `docs/superpowers/specs/2026-12-20-blueprint-flow-review-design.md`

## Global Constraints
- Never edits product code; writes only under `.claude/blueprint/flows/` + `flows.jsonl` (Claude) or `.codex/blueprint/flows/` + `flows.jsonl` (Codex).
- One run = one flow, ≤ 8 screens; short list ≤ 12 findings (entries with status `fixed` do not count toward 12); ≤ 1 screenshot per step.
- Live walk is **off by default**; only on `gez` or when the user asks for it for `ekranda doğrulanmadı` findings. Never presses the final irreversible action (kaydet/gönder/öde/sil) without explicit permission; local dev and seed/fixture data only.
- Finding fields: `level` `akış`|`ekran`; `type` `hata`|`eksik`|`iyileştirme`; `severity`/`effort` integers 1–3; `on_screen` `doğrulandı`|`doğrulanmadı`|`gerekmez`; `status` `listed`|`picked`|`rejected`|`fixed`.
- Flow rows never go into `metrics.jsonl` or `ideas.jsonl`.
- At most 2 agents including main (scope "medium"); the one helper slot is reserved for the walker. Walker: Claude `blueprint:flow-walker` Sonnet, Codex Terra/low.
- Ordering of the short list: `hata` first, then severity desc, then effort asc.

## Review Focus
- Design notes in free text with no `ad = değer` tokens → colour/spacing rules skipped with a note, never a flood of false positives (test in Task 2).
- Token `#ffffff` vs code `#FFF` (case and short form) → same colour, no finding (Task 2).
- A flow containing `.swift`/`.dart`/`.vue` files → listed as skipped, scanner still exits 0 (Task 2).
- `record-flow` called from a chat whose lock is a feature/discover or another flow run → usage null, nothing borrowed (Tasks 3 and 4).
- `flows/<flow>/map.json` or `flows/../x.json` passed as `--run` → rejected, nothing appended; `/blueprint:feature-review` must not parse as `flow-review` (Tasks 1 and 4).

---

### Task 1: Shared flow-run validation

**Files:**
- Create: `plugins/blueprint/scripts/lib/flows.mjs`
- Test: `tests/flows.test.mjs`

**Interfaces:**
- Consumes: `slugPattern` from `plugins/blueprint/scripts/lib/state.mjs`.
- Produces:
  - `flowRunFormat: RegExp` — matches `flows/<flow>/<run>.json`; capture 1 = flow slug, capture 2 = run slug.
  - `validateFlowRun(run: object, flow: string, slug: string): void` — throws `Error` on any violation.

- [ ] **Step 1: Write failing tests** in `tests/flows.test.mjs` (mirror `tests/ideas.test.mjs`):
  - `flowRunFormat.exec('flows/beslenme/2026-12-20-a1b2.json')` → `[_, 'beslenme', '2026-12-20-a1b2']`; `flows/beslenme/x`, `flows/../x.json`, `flows/x.json`, `ideas/r1.json` → `null`.
  - A valid run passes: `{ run:'r1', date:'2026-12-20T10:00:00Z', flow:'beslenme', input:'beslenme programı oluşturma', incremental:false, walked:false, screens:5, agent_attempts:0, findings:[{ id:'alerjiler-geri-veri-kaybi', level:'akış', type:'hata', step:'Alerjiler → geri → Öğün tercihleri', title:'Seçimler sıfırlanıyor', evidence:'MealPrefs.tsx:41', severity:3, effort:1, on_screen:'gerekmez', status:'picked' }] }` with `validateFlowRun(run, 'beslenme', 'r1')`.
  - Each throws: `run` ≠ slug; `flow` ≠ flow arg; `screens` 0 or 9; `incremental`/`walked` not boolean; `agent_attempts` −1; finding with `level:'sayfa'`, `type:'öneri'`, `severity:4`, `effort:0`, `on_screen:'belki'`, `status:'done'`, empty `title`/`step`/`evidence`, `id` not matching `slugPattern` (e.g. `'Büyük Harf'`); 13 findings with status `listed`; `findings` not an array.
  - 12 `listed` + 3 `fixed` findings → passes.
- [ ] **Step 2: Run** `node --test tests/flows.test.mjs` → FAIL (module not found).
- [ ] **Step 3: Implement** `flowRunFormat` and `validateFlowRun` in `plugins/blueprint/scripts/lib/flows.mjs`, same style as `lib/ideas.mjs`. `date`, `input` are not validated beyond being present strings.
- [ ] **Step 4: Run** `node --test tests/flows.test.mjs` → PASS.
- [ ] **Step 5: Commit** `feat: validate Blueprint flow-review runs`.

### Task 2: Deterministic scanner `flow-scan.mjs`

**Files:**
- Create: `plugins/blueprint/scripts/flow-scan.mjs`
- Test: `tests/flow-scan.test.mjs`, fixtures under `tests/fixtures/flow-scan/`

**Interfaces:**
- Produces:
  - `parseTokens(notes: string): { colors: Set<string>, sizes: Set<number> }` — collects every `<name> = <value>` occurrence (several per line allowed). Colours normalised to lowercase 6/8-digit hex (`#FFF` → `#ffffff`); `rgb()/rgba()/hsl()/hsla()` kept as lowercased whitespace-free strings. Sizes: plain numbers or `Npx` → `N`.
  - `scanFiles(root: string, files: string[], notes: string): { findings: {rule: string, file: string, line: number, value: string}[], skipped: string[], notes: string[] }`
  - CLI: `node flow-scan.mjs --root <dir> --notes <design-notes.md> <file>...` → prints one line per finding `kural · dosya:satır · değer`, then `atlandı: <file>` lines, then the notes; caps findings at 60 lines and prints `+N daha`. Exit 0 on success, 1 on bad arguments or unreadable notes. Reads only the given files; never writes or uses the network.

Rules (rule ids are the Turkish names below):
- `renk`: hex/rgb/hsl literal not in `colors`. Skipped with note `token bulunamadı, renk kontrolü atlandı` when `colors` is empty.
- `boşluk`: `margin|padding|gap|border-radius|borderRadius` (incl. suffixed forms like `paddingTop`, `margin-left`) with a numeric value not in `sizes`. Skipped with note `token bulunamadı, boşluk kontrolü atlandı` when `sizes` is empty. `0` is always allowed.
- `boş-catch`: `catch` block with an empty body (`catch {}` / `catch (e) {}`, whitespace only).
- `console`: `console.log(`.
- `todo`: `TODO` or `FIXME`.
- `etiket`: opening tag of `button|Pressable|TouchableOpacity|IconButton` without `aria-label`, `accessibilityLabel` or `title`, whose first child element is `svg` or a component name ending in `Icon`.
- Supported extensions: `.js .jsx .ts .tsx .mjs .cjs .css .scss`; anything else goes to `skipped`.

- [ ] **Step 1: Write fixtures**: `notes-tokens.md` (`- ana = #2E7D32, yüzey = #FFF`, `- boşluk = 4 / 8 / 16` written as `s1 = 4, s2 = 8, s3 = 16`), `notes-free.md` (prose, no `=`), `Screen.tsx` with one of each rule hit plus `color: '#ffffff'` and `padding: 8` (must not hit), `Screen.swift`.
- [ ] **Step 2: Write failing tests** in `tests/flow-scan.test.mjs`:
  - `parseTokens` of `notes-tokens.md` → colours contain `#2e7d32` and `#ffffff`, sizes `{4, 8, 16}`.
  - `scanFiles` on `Screen.tsx` with token notes → exactly one finding per rule id `renk, boşluk, boş-catch, console, todo, etiket`, each with the fixture's line number; no finding for `#ffffff` or `padding: 8`.
  - With `notes-free.md` → no `renk`/`boşluk` findings, both skip notes present.
  - `Screen.swift` → in `skipped`, no throw.
  - CLI with 70 synthetic `console.log` lines → 60 finding lines + `+10 daha`, exit 0; missing `--notes` → exit 1.
- [ ] **Step 3: Run** `node --test tests/flow-scan.test.mjs` → FAIL.
- [ ] **Step 4: Implement** in `plugins/blueprint/scripts/flow-scan.mjs` (line-based regexes; `isMain`/`runCli` style from `lib/state.mjs` is optional — plain stdout lines, not JSON).
- [ ] **Step 5: Run** `node --test tests/flow-scan.test.mjs` → PASS.
- [ ] **Step 6: Commit** `feat: add zero-token flow scanner`.

### Task 3: Codex lock and `record-flow`

**Files:**
- Modify: `plugins/blueprint/scripts/session-lock.mjs`, `plugins/blueprint/scripts/measure.mjs`
- Test: `tests/session-lock.test.mjs`, `tests/measure.test.mjs`

**Interfaces:**
- Consumes: `flowRunFormat`, `validateFlowRun` (Task 1).
- Produces: `session-lock.mjs claim flow-review <run>`; `measure.mjs record-flow --run flows/<flow>/<run>.json` → body `{ recorded, usage, tokenBreakdown, agentUsage }`, row appended to `<state>/flows.jsonl` with `runtime: 'codex'`.

- [ ] **Step 1: Write failing tests**, modelled on the existing discover tests:
  - `claim flow-review 2026-12-20-a1b2` → `{ status:'claimed', command:'flow-review', slug:'2026-12-20-a1b2' }`; repeated → `resumed`; `claim flow-review` without run → exit 1; then `claim feature x` in the same thread → `blocked`.
  - `record-flow` after `claim flow-review r1` with a valid run at `flows/beslenme/r1.json` → `usage.total` equals the thread delta; row in `flows.jsonl`; `metrics.jsonl` and `ideas.jsonl` absent.
  - `record-flow` with a `claim discover r1` or `claim flow-review r2` → `usage` null; run file whose `flow` ≠ directory → exit 1; `--run flows/beslenme/map.json` → exit 1; `--run ../x.json` → exit 1.
- [ ] **Step 2: Run** `npm test` → the new tests FAIL.
- [ ] **Step 3: Implement**: add `'flow-review'` to the command list and usage text in `session-lock.mjs`; add `recordFlow(target, root)` beside `recordIdeas` in `measure.mjs` (claim must be `command === 'flow-review' && slug === run`; run file read from `stateDirectory(root, ['flows', flow])`), dispatched on `record-flow --run`; extend the usage error text.
- [ ] **Step 4: Run** `npm test` → PASS.
- [ ] **Step 5: Commit** `feat: lock and measure Codex flow reviews`.

### Task 4: Claude lock and `record-flow`

**Files:**
- Modify: `scripts/session-lock.mjs`, `scripts/measure.mjs`
- Test: `tests/claude-session-lock.test.mjs`, `tests/claude-measure.test.mjs`

**Interfaces:**
- Consumes: Task 1.
- Produces: hook accepts `/blueprint:flow-review` and `/flow-review` (marker `command: 'flow-review'`, `title: 'flow-review'`); `scripts/measure.mjs record-flow --run flows/<flow>/<run>.json [--session S | --unmeasured]` → stdout `{ recorded, tokenBreakdown, agentUsage, main }`, row in `.claude/blueprint/flows.jsonl` with `runtime: 'claude'`.

- [ ] **Step 1: Write failing tests**:
  - `parseCommand('/blueprint:flow-review beslenme programı')` → `{ command:'flow-review', args:'beslenme programı' }`; `parseCommand('/flow-review')` → `{ command:'flow-review', args:'' }`; `parseCommand('/blueprint:feature-review')` → `null` (unchanged behaviour).
  - `handlePrompt` for flow-review writes `current-session.json` with `command:'flow-review'`; a second Blueprint command in that chat is blocked exactly like discover.
  - `record-flow` with a flow-review session over the fixture transcript → `tokenBreakdown.total` non-null and `agentUsage` includes subagent samples; row only in `flows.jsonl`.
  - With a `feature` or `discover` session → `tokenBreakdown` null; invalid run → exit 1; `--run features/x/result.json` → exit 1.
- [ ] **Step 2: Run** `npm test` → new tests FAIL.
- [ ] **Step 3: Implement**: regex alternative `flow-review` in `parseCommand` and the header comment; `'flow-review'` in `currentSession`'s accepted commands; `recordFlow(cwd, target, session, measured)` beside `recordIdeas` (own window only when `session?.command === 'flow-review'`); dispatch `record-flow` with `--run` and update the usage string.
- [ ] **Step 4: Run** `npm test` → PASS.
- [ ] **Step 5: Commit** `feat: lock and measure Claude flow reviews`.

### Task 5: Codex skill and run template

**Files:**
- Create: `plugins/blueprint/skills/flow-review/SKILL.md`, `plugins/blueprint/skills/flow-review/agents/openai.yaml`, `plugins/blueprint/templates/flow-run.example.json`
- Modify: `tests/structure.test.mjs`

**Interfaces:**
- Consumes: Tasks 1–3 (script names and arguments exactly as produced there).

- [ ] **Step 1: Update `tests/structure.test.mjs`**: `skillNames` gains `'flow-review'` (sorted); template list gains `flow-run.example.json`; new test "flow review stays read-only, mapped first and measured apart" asserting the skill contains `claim flow-review`, `record-flow`, `flow-scan.mjs`, `map.json`, `flows.jsonl`, `gez`, `tam`, `ekranda doğrulanmadı`, `Terra`, `blueprint:feature`, `8`, `12`, and does not match `/metrics\.jsonl|ideas\.jsonl/`; template keys sorted equal `['agent_attempts','date','findings','flow','incremental','input','run','screens','walked']`, and `validateFlowRun(example, example.flow, example.run)` does not throw.
- [ ] **Step 2: Run** `node --test tests/structure.test.mjs` → FAIL.
- [ ] **Step 3: Write the template** (the valid run from Task 1 plus one `listed` `iyileştirme` and one `rejected` `eksik` finding) and `openai.yaml` (`display_name: "Blueprint Flow Review"`, Turkish short description, `allow_implicit_invocation: false`).
- [ ] **Step 4: Write `SKILL.md`** following the spec's sections 1–7 and the incremental and walk sections, in the voice and length of `skills/discover/SKILL.md` (≈ 45 lines). It must state: link to `../../workflow.md`; state paths under `.codex/blueprint/flows/`; map from routing greps and file names only, shown in the spec's map format and confirmed before any deep read, `map.json` with `git hash-object` per file; run `flow-scan.mjs` with the map's files and `design-notes.md`; targeted line-range reads per checklist item (copy the spec's flow-level and screen-level checklists verbatim); short-list line format verbatim from the spec; detail only for picks; one combined `$blueprint:feature` request; incremental rules from "İnceleme sonrası netleşenler"; walk only on `gez`/request, delegated to Terra low with `fork_turns="none"`, text tree first, ≤ 1 screenshot per step, ≤ 10-line text summary back, stop before irreversible actions, local dev + seed data, never real passwords; record with `record-flow`; three-line close.
- [ ] **Step 5: Run** `npm test` → PASS.
- [ ] **Step 6: Commit** `feat: add Codex Blueprint Flow Review skill`.

### Task 6: Claude command and walker agent

**Files:**
- Create: `commands/flow-review.md`, `agents/flow-walker.md`
- Modify: `tests/claude-structure.test.mjs`

**Interfaces:**
- Consumes: Tasks 2 and 4 (`${CLAUDE_PLUGIN_ROOT}/plugins/blueprint/scripts/flow-scan.mjs`, `scripts/measure.mjs record-flow`).

- [ ] **Step 1: Verify** in the Claude Code docs (code.claude.com, sub-agents and plugins reference) that plugin agents honour `disallowedTools` in frontmatter. Record the answer in the commit message. If not honoured, the walker gets no file and the command says the main agent walks itself (text tree first); adjust Step 2 accordingly.
- [ ] **Step 2: Update `tests/claude-structure.test.mjs`**: the "both hosts share one policy" loop includes `'flow-review'`; assert `commands/flow-review.md` matches `/record-flow/`, `/flow-scan\.mjs/`, `/blueprint:flow-walker/`, `/gez/`; assert `agents/flow-walker.md` has `model: sonnet`, no `tools:` line, and a `disallowedTools:` line containing `Bash`, `Edit`, `Write`, `NotebookEdit`.
- [ ] **Step 3: Run** `node --test tests/claude-structure.test.mjs` → FAIL.
- [ ] **Step 4: Write `commands/flow-review.md`**: frontmatter like `commands/discover.md` (`argument-hint: "<akış adı | başlangıç ekranı | URL | ekran görüntüsü> [gez] [tam]"`, `allowed-tools: Agent, AskUserQuestion, Read, Write, Glob, Grep, Bash`); same content as the Codex skill with Claude paths (`.claude/blueprint/`), `${CLAUDE_SESSION_ID}`/`--unmeasured` handling copied from discover, walker = `blueprint:flow-walker`. The main agent starts the app with the profile's run command before delegating and passes only URL/device, flow steps and test data source.
- [ ] **Step 5: Write `agents/flow-walker.md`**: `name: flow-walker`, `model: sonnet`, `disallowedTools: Bash, Edit, Write, NotebookEdit`; body: walk the given steps in the already running app, accessibility/text tree first, ≤ 1 screenshot per step only for layout, never press the final irreversible action, never type real passwords, reply ≤ 10 lines `Adım: uyumlu | farklı: …` plus console errors, never return images; if no browser/simulator tool is available reply `gezinti yapılamadı: <neden>`.
- [ ] **Step 6: Run** `npm test` → PASS.
- [ ] **Step 7: Commit** `feat: add Claude Blueprint Flow Review command and walker`.

### Task 7: Shared docs and release

**Files:**
- Modify: `plugins/blueprint/workflow.md`, `README.md`, `.claude-plugin/plugin.json`, `plugins/blueprint/.codex-plugin/plugin.json`

- [ ] **Step 1**: `workflow.md` first sentence lists "Build, Discover, Flow Review, Feature and Feature Review".
- [ ] **Step 2**: README — add `/blueprint:flow-review` to the Claude command sentence, a `$blueprint:flow-review [gez] [tam]` row to the Codex table, and one paragraph (≤ 6 sentences) on token rules: map before reading, zero-token scanner, targeted reads, walk off by default and screenshots kept out of the main chat, incremental re-run, separate `flows.jsonl`.
- [ ] **Step 3**: Both `plugin.json` → `"version": "0.4.0"`; Claude description mentions low-cost flow review (`/blueprint:flow-review`); Codex description adds "review user flows".
- [ ] **Step 4: Run** `npm test` → PASS (all files).
- [ ] **Step 5: Commit** `feat: release Blueprint Flow Review (0.4.0)`.
