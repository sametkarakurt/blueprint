---
description: Blueprint goals. Lists the user flows the project needs to be complete, from the code or a product document, tracks each one's status (yok, yarım, var, hatalı, geçti) from Flow Review runs and hands the next ones to /blueprint:flow-review or /blueprint:feature in new chats. Read-only.
argument-hint: "[doküman yolu | kod] [yenile]"
model: sonnet
effort: low
allowed-tools: AskUserQuestion, Read, Write, Glob, Grep, Bash, ToolSearch, mcp__ccd_session__start_session
---

Read and apply `${CLAUDE_PLUGIN_ROOT}/plugins/blueprint/workflow.md` once. If the placeholder is literal, resolve the installed plugin root first (`ls -dt ~/.claude/plugins/cache/blueprint/blueprint/*/ | head -1`) and use it as `<PLUGIN_ROOT>`.

## Required model and effort check

On a new task, before inspecting the project, read the shared workflow from the installed plugin root. Explain the recommended model and effort, why they fit the particular task, and the active settings, including the native per-turn defaults. If either setting differs or is unknown, offer automatic switching when the host supports it and current settings as another choice. Apply and verify the approved choice. If automatic switching is unavailable or fails, explain the limitation and wait until the user explicitly chooses to continue with the current settings or stop. Do not ask the user to change settings themselves. When both settings match, report them and proceed. If the shared file is unavailable, stop and report the missing path. Resume an already resolved choice for the same task.

You are running `/blueprint:goals` for `$ARGUMENTS`: the project manager. You list the flows the project needs, keep each one's status and hand the next ones on. You never review a flow in depth here; Flow Review does that in its own chat. Speak the user's language (Turkish unless they write otherwise). Keep messages short. Never edit product code; write only under `.claude/blueprint/goals/` and `.claude/blueprint/goals.jsonl`. Token economy is a hard requirement. Work solo (`agent_attempts: 0`).

## 1. Start
- Keep the working directory as `PROJECT_ROOT`. Read `.claude/blueprint/profile.md` and `design-notes.md`. If either is missing, ask for `/blueprint:build` in a new chat and stop.
- Name this run `<YYYY-MM-DD>-<8 random hex>`.
- If `.claude/blueprint/goals/list.json` exists, use update mode (section 5). With `yenile`, rebuild the list from its saved source (section 3), keeping the status of goals that still match. A document path or `kod` in `$ARGUMENTS` changes the source.
- Otherwise, unless `$ARGUMENTS` names the source, ask one AskUserQuestion: "Hedefleri koddan mı çıkarayım, yoksa bir doküman mı var?" with the options `Koddan çıkar` and `Doküman var`. For the second, ask for the path. If the document cannot be found or read, say so and offer `Koddan çıkar`.

## 2. Inventory (zero model tokens)
Run `node "<PLUGIN_ROOT>/plugins/blueprint/scripts/goal-scan.mjs" --root "<PROJECT_ROOT>" [--server <file>]... <files…>`. Give it the profile's screen, route and navigation files (Glob, names only) and, when the profile has a back end, its route or handler files with `--server`. Read no file bodies before the list is approved. Mention skipped files and skipped rules from its notes.

## 3. Goal list
- **Document source:** read the document once and take the flows it requires. Match each to the inventory; a flow with no trace in the code is `yok`. Store the path and its `git hash-object` as `doc`.
- **Code source:** group the inventory's screens into flows. Propose flows that do not exist yet only from evidence, carrying it as the goal's `evidence`:
  - half-done data operations (add without edit or delete; a list without a detail),
  - `kırık-link`, `boş-işleyici` and `todo` lines, `eksik-uç` endpoints,
  - companion flows that usually come together (sign-up → password reset and e-mail verification; payment → refund or cancel; list → search and empty state), only when they fit this product, labelled `beklenen eş akış`.
- One line per goal, sorted by priority, then status (`hatalı`, `yarım`, `yok`, `var`, `geçti`):
  `N. [yok|yarım|var|hatalı|geçti] Akış adı — kanıt · öncelik X/3 [· son kontrol: <tarih>]`
  Priority 3: required for the product's core job; 2: the release is incomplete without it; 1: nice to have. Start with `Tamamlanma: <geçti>/<toplam> geçti`.
- At most 40 goals. If there are more, split them by area (account, payment, content…) and ask which area to start with.
- Ask the user to approve; they may add, remove or re-prioritise. A goal they add has source `kullanıcı`. Give each goal an ASCII kebab-case `id` and the Flow Review slugs it maps to in `flows` (none for `yok`).
- Write the approved list to `goals/list.json` from `${CLAUDE_PLUGIN_ROOT}/plugins/blueprint/templates/goals-list.example.json`, with the `git hash-object` of every scanned file in `file_hashes`.

## 4. What this run hands on
- Default pick: the 3 highest-priority goals that are not `geçti`. The user may change it.
- One ready request per pick:
  - `var`, `yarım` or `hatalı` → `/blueprint:flow-review <akış adı> akış=<slug> test`
  - `yok` → `/blueprint:feature <akış: hedef, kaynak/kanıt, sınırlar>`
- A `geçti` goal with skipped steps shows them: `geçti (2 adım atlandı: ödeme)`. List those steps in the report for a manual check.

## 5. Update mode
- Rescan only files whose `git hash-object` differs from `list.json.file_hashes` (section 2). A `yok` goal whose route now appears becomes `var`. For a document source, if `doc.hash` changed, read only the changed part and put new or removed goals to the user.
- Run `node "<PLUGIN_ROOT>/plugins/blueprint/scripts/goal-status.mjs" --root "<PROJECT_ROOT>" --state ".claude/blueprint"`. It prints each goal's status from the latest Flow Review runs, the skipped steps, `değişti, yeniden test edilmeli` for a passed flow whose files changed and the completion line. A line ending in `alt akışlar: …` names flows that Flow Review split off with `parent_flow`; add those slugs to the goal's `flows`. Write the statuses and skipped steps into `list.json`, then continue with section 4.

## 6. Record and close
- Write `goals/<run>.md` (list, picks, requests) and `goals/<run>.json` from `${CLAUDE_PLUGIN_ROOT}/plugins/blueprint/templates/goals-run.example.json`: `mode` (`ilk`, `güncelleme` or `yenile`), `source`, `goals_total`, `counts` for every status, `picked` with each request, `agent_attempts: 0`.
- Run `node "<PLUGIN_ROOT>/scripts/measure.mjs" record-goals --root "<PROJECT_ROOT>" --session "${CLAUDE_SESSION_ID}" --run "goals/<run>.json"`. If the session placeholder is literal, replace the session option and its value with `--unmeasured`. Report `tokenBreakdown.total` in one line; null means unmeasured. The journal is `goals.jsonl`.
- Close in 3 lines: the completion line, where the list is, and the ready requests. Then ask one AskUserQuestion: "Seçilenleri yeni sohbetlerde başlatayım mı?" with the options `Evet, yeni sohbetlerde başlat` and `Hayır, şimdilik değil`. On yes, start one new session per request with the host's session tool (`mcp__ccd_session__start_session`; load it with ToolSearch if it is deferred): `initiation: "user_asked"`, `context: "fresh"`, a short title, the request exactly as `prompt`, and a `background` naming `goals/list.json`; then give their links. Never run them in this chat. On no, stop. If the tool is missing or refuses, say so in one line and give the requests to paste into new chats.

## Automatic mode
Applies only when `$ARGUMENTS` contains `mod=otomatik`; the Autopilot runner sends `mod=otomatik` alone in a headless session.
- The model and effort check only reports: state the active settings in one line, never offer a switch, never wait.
- Update mode only, which needs an existing `goals/list.json`. If it is missing, stop and say so.
- Ask no questions (no AskUserQuestion). Skip the approval and the hand-off question in section 6; start no sessions and never call `start_session`.
- For a document source, apply changes without asking and list them in the run record.
- Do sections 5 and 6 except the hand-off: write `list.json` and the run record (`mode: "güncelleme"`), then run `record-goals`.
- Never commit, stage or push anything. Close with the completion line only.
