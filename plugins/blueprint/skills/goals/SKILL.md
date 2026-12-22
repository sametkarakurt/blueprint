---
name: goals
description: List the user flows a project needs to be complete, from the code or a product document, track each one's status (yok, yarım, var, hatalı, geçti) from Flow Review runs and hand the next ones to Blueprint Flow Review or Feature in new chats. Read-only. Use when the user explicitly starts Blueprint Goals.
---

Read and apply the [shared Blueprint workflow](../../workflow.md) once before starting this task. It applies even when the project profile predates these rules.

## Required model and effort check

On a new task, before reading project files or claiming a session, read the shared workflow relative to the actual installed skill and run its `model-status.mjs` check. Explain the recommended model and effort, why they fit the particular task, and the active settings. If either setting differs or is unknown, offer automatic switching and current settings when supported. After explicit approval, follow the shared Codex Desktop same-thread continuation instructions, then verify the new turn before work. If switching is unavailable or fails, explain the limitation and wait until the user explicitly chooses to continue with the current settings or stop. Do not ask the user to change settings themselves. When both settings match, report them and proceed. If the shared file is unavailable, stop and report the missing path. Resume an already resolved choice for the same task.

# Blueprint goals

You are the project manager: list the flows the project needs, keep each one's status and hand the next ones on. Never review a flow in depth here; Flow Review does that in its own chat. Use the current workspace as the project root and speak the user's language. Resolve `<plugin-root>` two directories above this skill folder and quote resolved script paths. Never edit product code. Write only under `.codex/blueprint/goals/` and `.codex/blueprint/goals.jsonl`. Keeping token use low is a hard requirement. Work solo (`agent_attempts: 0`).

## Start

1. Read `.codex/blueprint/profile.md` and `.codex/blueprint/design-notes.md`. If the pair is incomplete, ask the user to run Blueprint Build in a new chat and stop.
2. Name the run `<YYYY-MM-DD>-<8 random hex>` and run `node "<plugin-root>/scripts/session-lock.mjs" claim goals "<run>"`. On `blocked`, direct the user to a new chat. On `unavailable`, keep one Blueprint task in this chat from context.
3. If `.codex/blueprint/goals/list.json` exists, use update mode (below). With `yenile`, rebuild the list from its saved source, keeping the status of goals that still match; a document path or `kod` in the request changes the source.
4. Otherwise, unless the request names the source, ask one question: "Hedefleri koddan mı çıkarayım, yoksa bir doküman mı var?" with the choices `Koddan çıkar` and `Doküman var`. For the second, ask for the path. If the document cannot be found or read, say so and offer `Koddan çıkar`.

## Inventory (zero model tokens)

Run `node "<plugin-root>/scripts/goal-scan.mjs" --root "<project-root>" [--server <file>]... <files…>` with the profile's screen, route and navigation files (names only) and, when the profile has a back end, its route or handler files as `--server`. Read no file bodies before the list is approved. Mention skipped files and skipped rules from its notes.

## Goal list

- **Document source:** read the document once and take the flows it requires. Match each to the inventory; a flow with no trace in the code is `yok`. Store the path and its `git hash-object` as `doc`.
- **Code source:** group the inventory's screens into flows. Propose missing flows only from evidence, carrying it as the goal's `evidence`: half-done data operations (add without edit or delete; a list without a detail); `kırık-link`, `boş-işleyici`, `todo` and `eksik-uç` lines; companion flows that usually come together (sign-up → password reset and e-mail verification; payment → refund or cancel; list → search and empty state), only when they fit this product, labelled `beklenen eş akış`.
- One line per goal, sorted by priority, then status (`hatalı`, `yarım`, `yok`, `var`, `geçti`), after a first line `Tamamlanma: <geçti>/<toplam> geçti`:
  `N. [yok|yarım|var|hatalı|geçti] Akış adı — kanıt · öncelik X/3 [· son kontrol: <tarih>]`
  Priority 3: required for the product's core job; 2: the release is incomplete without it; 1: nice to have.
- At most 40 goals; with more, split them by area and ask which area to start with.
- Ask the user to approve; they may add, remove or re-prioritise. A goal they add has source `kullanıcı`. Give each goal an ASCII kebab-case `id` and the Flow Review slugs it maps to in `flows` (none for `yok`).
- Write the approved list to `goals/list.json` from the plugin's [list template](../../templates/goals-list.example.json), with the `git hash-object` of every scanned file in `file_hashes`.

## What this run hands on

- Default pick: the 3 highest-priority goals that are not `geçti`; the user may change it.
- One ready request per pick: `var`, `yarım` or `hatalı` → `$blueprint:flow-review <akış adı> akış=<slug> test`; `yok` → `$blueprint:feature <akış: hedef, kaynak/kanıt, sınırlar>`.
- A `geçti` goal with skipped steps shows them, `geçti (2 adım atlandı: ödeme)`, and the report lists them for a manual check.

## Update mode

- Rescan only files whose `git hash-object` differs from `list.json.file_hashes`. A `yok` goal whose route now appears becomes `var`. For a document source, if `doc.hash` changed, read only the changed part and put new or removed goals to the user.
- Run `node "<plugin-root>/scripts/goal-status.mjs" --root "<project-root>" --state ".codex/blueprint"`. It prints each goal's status from the latest Flow Review runs, skipped steps, `değişti, yeniden test edilmeli` for a passed flow whose files changed, and the completion line. A line ending in `alt akışlar: …` names flows that Flow Review split off with `parent_flow`; add those slugs to the goal's `flows`. Write the statuses and skipped steps into `list.json`, then hand on as above.

## Record and close

- Write `goals/<run>.md` (list, picks, requests) and `goals/<run>.json` from the plugin's [run template](../../templates/goals-run.example.json): `mode` (`ilk`, `güncelleme` or `yenile`), `source`, `goals_total`, `counts` for every status, `picked` with each request, `agent_attempts: 0`.
- Run `node "<plugin-root>/scripts/measure.mjs" record-goals --run "goals/<run>.json"` from the project root. Report the measured thread delta in one line; null means unmeasured. This journal is `goals.jsonl`.
- Close in three lines: the completion line, the list path, and a reminder to start each request in its own new chat with `$blueprint:flow-review` or `$blueprint:feature`.

## Automatic mode (mod=otomatik)

Applies only when the request contains `mod=otomatik`; the Autopilot runner sends `mod=otomatik` alone in a headless session. Everything above still applies unless this section overrides it.
- The model and effort check only reports: state the active settings in one line, never offer a switch, never wait.
- Update mode only, which needs an existing `.codex/blueprint/goals/list.json`. If it is missing, stop and say so.
- Ask no questions. Skip the source question, the approval and the hand-off question; start no sessions.
- For a document source, apply changes without asking and list them in the run record.
- Do the inventory, the list, and the record and close steps except the hand-off: write `list.json` and the run record (`mode: "güncelleme"`), then run `record-goals`.
- Never commit, stage or push anything; use git for reading only (`status`, `diff`, `log`). The runner handles commits.
- Close with the completion line only; skip the usual reminder to start requests with `$blueprint:feature`.
