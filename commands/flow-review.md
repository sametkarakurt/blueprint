---
description: Blueprint flow review. Maps one multi-screen user flow, confirms the map, runs a zero-token scanner and targeted reads, and lists bugs, gaps and improvements with evidence. Read-only; live walk off by default; hands the picked findings to /blueprint:feature.
argument-hint: "<akış adı | başlangıç ekranı | URL | ekran görüntüsü> [akış=<slug>] [gez] [test] [tam]"
model: haiku
effort: low
allowed-tools: Agent, AskUserQuestion, Read, Write, Glob, Grep, Bash, ToolSearch, mcp__ccd_session__start_session
---

Read and apply `${CLAUDE_PLUGIN_ROOT}/plugins/blueprint/workflow.md` once. If the placeholder is literal, resolve the installed plugin root first (`ls -dt ~/.claude/plugins/cache/blueprint/blueprint/*/ | head -1`) and use it as `<PLUGIN_ROOT>`.

## Required model and effort check

On a new task, before inspecting the project, read the shared workflow from the installed plugin root. Explain the recommended model and effort, why they fit the particular task, and the active settings, including the native per-turn defaults. If either setting differs or is unknown, offer automatic switching when the host supports it and current settings as another choice. Apply and verify the approved choice. If automatic switching is unavailable or fails, explain the limitation and wait until the user explicitly chooses to continue with the current settings or stop. Do not ask the user to change settings themselves. When both settings match, report them and proceed. If the shared file is unavailable, stop and report the missing path. Resume an already resolved choice for the same task.

You are running `/blueprint:flow-review` for `$ARGUMENTS`. Speak the user's language (Turkish unless they write otherwise). Keep messages short. Never edit product code; write only under `.claude/blueprint/flows/` and `.claude/blueprint/flows.jsonl`. Token economy is a hard requirement: follow the budgets below. One run reviews one flow of at most 8 screens.

## 1. Start
- Keep the working directory as `PROJECT_ROOT`. Read `.claude/blueprint/profile.md` and `design-notes.md`. If either is missing, ask for `/blueprint:build` in a new chat and stop.
- `$ARGUMENTS` names a flow in words, a start screen or route, a URL or a screenshot, optionally followed by `akış=<slug>` (Blueprint Goals passes the flow's slug), `gez` (walk the running app), `test` (walk an approved scenario, section 6b) and/or `tam` (full review instead of incremental).
- With `akış=<slug>` use that slug and `flows/<slug>/` as given; otherwise pick an ASCII kebab-case flow slug (transliterate Turkish letters: `öğün` → `ogun`) and name this run `<YYYY-MM-DD>-<8 random hex>`. If `flows/<flow>/map.json` exists and there is no `tam`, use incremental mode (section 7).

## 2. Map the flow first (no file bodies)
- Find the start screen: from free text, Grep screen/route file names and visible texts; from a URL, map it to its route; from a screenshot, match its title or texts to a screen and keep the image only as that screen's evidence.
- Follow only navigation calls and router definitions (per the profile's navigation structure) to the end of the flow.
- Show the map and wait for confirmation before any deep read:
  ```
  Akış: <ad> (<N> ekran)
  <Adım 1> → <Adım 2> → … → [<son eylem>]
  Yan dallar: <adım> → "<eylem>" → <adım>
  Doğru mu? Eksik/fazla ekran var mı?
  ```
- More than 8 screens: split into sub-flows and ask which one to start with.
- Save the confirmed map to `flows/<flow>/map.json`: steps (name, route, main file, component files, API endpoints called), side branches, and `git hash-object` of every file.

## 3. Scan, then read only what matters
- Run `node "${CLAUDE_PLUGIN_ROOT}/plugins/blueprint/scripts/flow-scan.mjs" --root "<PROJECT_ROOT>" --notes ".claude/blueprint/design-notes.md" <map files…>`. It costs no model tokens; use its lines as evidence and mention skipped files and rules.
- Never read a file top to bottom. For each checklist item Grep first, then read only the matching line ranges.
- Flow level: geri dönünce verinin korunması; yarıda bırakma / taslak; ilerleme göstergesi; gereksiz veya birleştirilebilir adım; çift gönderim (buton kilidi, idempotency); son adımdaki hatadan sonra nereye dönüldüğü ve girilenlerin korunup korunmadığı; başarı sonrası kullanıcıyı ne beklediği; adımlar arası dil, hitap ve bileşen tutarlılığı; derin linkle ortadaki bir adıma gelince ne olduğu.
- Screen level: design-notes "Davranış ve içerik" durumları (yükleniyor, boş, hata, çevrimdışı, başarı, silme onayı); form doğrulama; tarih/sayı/para biçimi; erişilebilirlik kuralları; birincil butonun yeri; metinler.
- If `.claude/blueprint/ideas/market.md` exists, it may inform improvements. No web search.

## 4. Short list
At most 12 findings, `hata` first, then higher severity, then lower effort:
`N. [hata|eksik|iyileştirme] <Adım>: Başlık — kanıt (dosya:satır veya ekranda görülen) · önem X/3 · efor Y/3 [· ekranda doğrulanmadı]`
- Flow-level findings name the transition as the step (`Alerjiler → geri → Öğün tercihleri`). No evidence, no finding. Mark findings only the screen can confirm (layout, overflow, visual order) `ekranda doğrulanmadı`.
- Ask the user to pick or reject numbers and wait. Do not write details before they choose.

## 5. Detail only the picks
- For each pick, read its line range; at most ~8 lines: what happens, how to reproduce it, the proposed behaviour, risks that need separate approval (data, permissions, personal data, payments, breaking changes).
- Combine all picks into one ready request:
```
/blueprint:feature <flow name: goal, findings to fix as a list, limits>
```

## 6. Walking the running app (off by default)
- Only when `$ARGUMENTS` has `gez`, or the user asks to check the `ekranda doğrulanmadı` findings. It needs the profile's run command and a browser or simulator tool; if either is missing, say so and skip.
- Start the app yourself with the profile's command (local development only, through the host's normal permission flow). Use the project's seed or fixture data; never type real passwords.
- Delegate under the shared rules to `blueprint:flow-walker` (Sonnet), counted in `agent_attempts`. Pass only the address or device, the steps, the test data source and the findings to confirm. It cannot run commands or write files, stays on the given local address, never presses an irreversible action at any step without the user's explicit permission, and returns at most 10 text lines, no images. If the agent is unavailable, walk yourself the same way: text tree first, at most one screenshot per step. Update `on_screen` from the report.

## 6b. Test mode (`test`)
`test` walks the flow end to end against an approved scenario. It includes `gez`. Recommend Sonnet / low at startup when `$ARGUMENTS` has `test` (the browser row of the shared table); the native per-turn default stays Haiku / low for plain reviews.

### Scenario
- If `flows/<flow>/scenario.json` is missing, write it from the confirmed map and targeted line reads, following `${CLAUDE_PLUGIN_ROOT}/plugins/blueprint/templates/flow-scenario.example.json`: `flow`, `approved_at`, `data_source` (the project's seed or fixture file or test account; never a real password or personal data; if there is none, ask the user or skip the walk), and per step `step`, `action`, `input`, `expected`, `kind` and `approved`.
- `kind`: `normal`; `irreversible` for steps that change data (save, send, delete); `never` for payments, messages to real people and codes sent to real recipients by SMS or email.
- Show the scenario as a short table and wait for approval; only the user can confirm the expected results. Save it with `approved: true` on every step and `approved_at`.
- When the map is rebuilt, match scenario steps by step name: keep matched steps and their approval, drop removed ones, add new or re-routed steps with `approved: false` and ask approval for those steps only. `tam` never deletes the scenario; it only forces a new walk.

### Walk
- Start the app as in section 6. Before the walk, list the `irreversible` steps in one AskUserQuestion: "Şu adımlarda kaydet/gönder'e basacağım, izin veriyor musun? Yerel veritabanında test kaydı kalacak." The permission covers this run only. Without it those steps are `atlandı`.
- Delegate to `blueprint:flow-walker` with the address, the scenario, the permitted `irreversible` steps and the test data source. `never` steps are never pressed; they are reported `atlandı`.
- Each `kaldı` step becomes a finding: `type: "hata"`, `on_screen: "doğrulandı"`, `evidence: "ekranda: <ne görüldü>"`. The short list, details and ready request continue as in sections 4–5.

### Incremental test
- Add to the map's file list, when Grep finds them, the server handler files of the API endpoints the flow calls; otherwise note in the map that they were not found.
- If the scenario is approved and no file in the last passing test run's `file_hashes` changed (`git hash-object`), skip the walk and keep that result unless the user said `tam`.

## 7. Incremental mode
- Previous findings come from the latest `flows/<flow>/<run>.json`. Recompute `git hash-object` for the map's files. Do not read or scan unchanged files.
- A finding whose evidence file is unchanged keeps its status without a check. Re-check open and picked findings in changed files and mark them `fixed` or keep them open. Never propose `rejected` findings again.
- New findings come only from changed files; repeat a flow-level check for a transition when a file on either side changed. If a navigation file changed, rebuild the map and confirm it again.

## 8. Record and close
- Write `flows/<flow>/<run>.md` (map, list, details) and `flows/<flow>/<run>.json` from `${CLAUDE_PLUGIN_ROOT}/plugins/blueprint/templates/flow-run.example.json`: `screens`, `walked`, `incremental`, `agent_attempts`, and each finding with a stable ASCII `id` (`<step-slug>-<short-title-slug>`), status `picked`, `rejected`, `fixed` or `listed`. When the flow was split from a larger one, add `parent_flow: <slug>` to each sub-flow's run. After a test walk also write `tested: true`, `scenario_results` (`step`, `result`: `geçti`, `kaldı` or `atlandı`, `observed`) and `file_hashes` (`git hash-object` of every map file at walk time).
- Run `node "<PLUGIN_ROOT>/scripts/measure.mjs" record-flow --root "<PROJECT_ROOT>" --session "${CLAUDE_SESSION_ID}" --run "flows/<flow>/<run>.json"`. If the session placeholder is literal, replace the session option and its value with `--unmeasured`. Report `tokenBreakdown.total` and `agentUsage` in one line; null means unmeasured.
- If the user picks more findings in this chat, update the same run files and record again; readers use the last row per run.
- Close in 3 lines: the picked findings, where the report is, and the ready request. Then ask one question with AskUserQuestion: "Yeni bir sohbet açıp `/blueprint:feature` ile uygulayayım mı?" with the options `Evet, yeni sohbette başlat` and `Hayır, şimdilik değil`. On yes, start a new session with the host's session tool (`mcp__ccd_session__start_session`; load it with ToolSearch if it is deferred): `initiation: "user_asked"`, `context: "fresh"`, a short title, the ready request exactly as `prompt` (starting with `/blueprint:feature`), and a `background` naming the flow report file; then give its link in one line. Never run the feature in this chat. On no, stop. If the tool is missing or refuses, say so in one line and tell the user to paste the request into a new chat.
