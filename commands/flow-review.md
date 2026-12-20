---
description: Blueprint flow review. Maps one multi-screen user flow, confirms the map, runs a zero-token scanner and targeted reads, and lists bugs, gaps and improvements with evidence. Read-only; live walk off by default; hands the picked findings to /blueprint:feature.
argument-hint: "<akış adı | başlangıç ekranı | URL | ekran görüntüsü> [gez] [tam]"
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
- `$ARGUMENTS` names a flow in words, a start screen or route, a URL or a screenshot, optionally followed by `gez` (walk the running app) and/or `tam` (full review instead of incremental).
- Pick an ASCII kebab-case flow slug (transliterate Turkish letters: `öğün` → `ogun`) and name this run `<YYYY-MM-DD>-<8 random hex>`. If `flows/<flow>/map.json` exists and there is no `tam`, use incremental mode (section 7).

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

## 7. Incremental mode
- Previous findings come from the latest `flows/<flow>/<run>.json`. Recompute `git hash-object` for the map's files. Do not read or scan unchanged files.
- A finding whose evidence file is unchanged keeps its status without a check. Re-check open and picked findings in changed files and mark them `fixed` or keep them open. Never propose `rejected` findings again.
- New findings come only from changed files; repeat a flow-level check for a transition when a file on either side changed. If a navigation file changed, rebuild the map and confirm it again.

## 8. Record and close
- Write `flows/<flow>/<run>.md` (map, list, details) and `flows/<flow>/<run>.json` from `${CLAUDE_PLUGIN_ROOT}/plugins/blueprint/templates/flow-run.example.json`: `screens`, `walked`, `incremental`, `agent_attempts`, and each finding with a stable ASCII `id` (`<step-slug>-<short-title-slug>`), status `picked`, `rejected`, `fixed` or `listed`.
- Run `node "<PLUGIN_ROOT>/scripts/measure.mjs" record-flow --root "<PROJECT_ROOT>" --session "${CLAUDE_SESSION_ID}" --run "flows/<flow>/<run>.json"`. If the session placeholder is literal, replace the session option and its value with `--unmeasured`. Report `tokenBreakdown.total` and `agentUsage` in one line; null means unmeasured.
- If the user picks more findings in this chat, update the same run files and record again; readers use the last row per run.
- Close in 3 lines: the picked findings, where the report is, and the ready request. Then ask one question with AskUserQuestion: "Yeni bir sohbet açıp `/blueprint:feature` ile uygulayayım mı?" with the options `Evet, yeni sohbette başlat` and `Hayır, şimdilik değil`. On yes, start a new session with the host's session tool (`mcp__ccd_session__start_session`; load it with ToolSearch if it is deferred): `initiation: "user_asked"`, `context: "fresh"`, a short title, the ready request exactly as `prompt` (starting with `/blueprint:feature`), and a `background` naming the flow report file; then give its link in one line. Never run the feature in this chat. On no, stop. If the tool is missing or refuses, say so in one line and tell the user to paste the request into a new chat.
