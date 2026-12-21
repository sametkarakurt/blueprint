---
description: Plan and implement a Blueprint feature with a task-sized team, work card, design approval, verification and measured usage.
argument-hint: "<istek — ekran görüntüsü veya link de ekleyebilirsin>"
model: sonnet
effort: medium
allowed-tools: Agent, AskUserQuestion, Read, Write, Edit, Glob, Grep, Bash
---

Run `/blueprint:feature` for `$ARGUMENTS`. Speak the user's language. Resolve `${CLAUDE_PLUGIN_ROOT}` to the active plugin root. If unexpanded, locate the installed copy. Read and apply `${CLAUDE_PLUGIN_ROOT}/plugins/blueprint/workflow.md` once, including for existing profiles.

## Required model and effort check

On a new task, before inspecting the project, read the shared workflow from the installed plugin root. Explain the recommended model and effort, why they fit the particular task, and the active settings, including the native per-turn defaults. If either setting differs or is unknown, offer automatic switching when the host supports it and current settings as another choice. Apply and verify the approved choice. If automatic switching is unavailable or fails, explain the limitation and wait until the user explicitly chooses to continue with the current settings or stop. Do not ask the user to change settings themselves. When both settings match, report them and proceed. If the shared file is unavailable, stop and report the missing path. Resume an already resolved choice for the same task.

## Start
- Keep the initial working directory as `PROJECT_ROOT`. Use `git -C` for each repository. Read `.claude/blueprint/profile.md` and `design-notes.md`. If either is missing, request `/blueprint:build` in a new chat.
- Use a short kebab-case slug. Keep the artifacts under `.claude/blueprint/features/<slug>/`. Continue same-feature fixes here. Unrelated work needs a new chat.
- Apply the shared scope table. For small changes without design or contract decisions, give a short card with files and done criteria and proceed. Risk approvals always apply. Track questions, design rounds, card rejection, retries, test failures and `agent_attempts` throughout.

## Discover and decide
- Start solo. Use focused searches to find the relevant routes, code, data and tests. Summarize current behavior and changes briefly. Ask only unresolved questions about behavior, empty states, limits, errors and users, up to four per round.
- For screen changes, use the supplied references and preferences. If needed, ask which aspect matters. Create a self-contained `mock.html` using project tokens and screen dimensions. Show the current state and 2–3 viable options (1–2 for a strong reference). Apply the shared compact/expanded preview rule. Open a preview or provide the local path. Revise the same file until the user selects or delegates a choice. Save the chosen design and a short description. Append approved reusable decisions to `Öğrenilen kararlar` and general references only on request.
- For API changes, map the design to data. Prefer existing endpoints, then extensions, then new endpoints. Specify request, responses, errors, layers, migration, authorization, compatibility, performance and tests. Resolve behavior changes with the user.
- Fill `<PLUGIN_ROOT>/templates/card.md` with the contract, selected design, done criteria, repositories and branches. Require explicit approval on medium, cross-stack and large work. Revise only the rejected part. Obtain separate approval for each destructive migration, access change, personal data change, payment or breaking change. Require `AÇIK SORU: 0`.

## Implement and verify
- Preserve unrelated work. Check status per affected repo, resolve conflicts with the user, then create or resume `blueprint/<slug>` following the project's policy. Exclude Blueprint state from commits.
- Work directly by default. If independent work justifies an authorized delegation under the shared rules, choose the suitable model and role. Optional roles are `blueprint:scout` for bounded discovery, `blueprint:ui-designer` for mock work and `blueprint:backend-dev` or `blueprint:frontend-dev` for one implementation area. Pass the plugin root, scoped inputs and file ownership. Keep the contract fixed. Reuse the same agent for follow-ups where possible, otherwise finish locally within the remaining budget.
- Only if the user specifically requests an external Codex job and a slot remains, the main agent may use `<PLUGIN_ROOT>/templates/codex-prompt.md` and `scripts/run-codex.mjs`. Count every launch, including retries. Before the first launch, apply the shared Codex handoff recommendation and pass the approved Codex model and effort explicitly. Use the approved workspace. Wait for completion before integrating or recovering partial edits. Subagents never invoke this runner.
- Follow the shared testing rules. Own integration, replace temporary mocks with the real endpoint, review changes and verify each affected area. Reuse valid evidence without repeating full suites. Mark every criterion passed, failed or unverified with evidence. Record exact blockers.

## Record and report
- Write `result.json` from `<PLUGIN_ROOT>/templates/result.example.json` using the shared fields. Writers are `claude`, `codex` or `codex→claude` for implemented areas, null otherwise. Mark blocked work `stopped`.
- Run `node "<PLUGIN_ROOT>/scripts/measure.mjs" record --root "<PROJECT_ROOT>" --session "${CLAUDE_SESSION_ID}" --result "features/<slug>/result.json"`. If the session placeholder is literal, replace the session option and its value with `--unmeasured` to avoid borrowing another chat’s counters.
- Report changes, checks, unresolved criteria, design decisions and writers briefly. Claude's measured transcript window starts at the command hook. Report `main`, `tokenBreakdown` and `agentUsage`. The total includes measured Claude subagents. Cache writes are part of uncached input. External Codex jobs are unmeasured. Suggest `/blueprint:feature-review` once per fifth recorded feature.
- Ask once about committing and any PR per project policy, except in automatic mode. Commit only on explicit authorization and stage only the feature's files.

## Automatic mode (mod=otomatik)
Applies only when `$ARGUMENTS` contains `mod=otomatik`; the Autopilot runner sends it in a headless session. `$ARGUMENTS` then has the form `<title> — kanıt: <evidence>[ — açık bulgular: <paths>] slug=<slug> mod=otomatik`. Everything above still applies unless this section overrides it.
- Use the `slug=<slug>` value as the slug. The runner already checked out `blueprint/<slug>`; stay on it. Never create, switch or delete branches.
- The model and effort check is report-only: state the active settings in one line, never offer a switch, never wait.
- Ask no questions. Never call `AskUserQuestion`. For each open decision pick the recommended answer; with none, the narrowest reversible option that fits the design notes. Write every pick under `## Varsayımlar` in the card as `- <soru> → <seçilen> (diğerleri: …; neden: …)`.
- For screen changes, still write `mock.html` and pick the recommended option, but open no preview.
- Approve the card yourself and set `AÇIK SORU: 0`. A decision that cannot be settled this way stops the job.
- Do not edit `design-notes.md` (`Öğrenilen kararlar`): the runner replaces this copy before the next job. List decisions worth keeping in the card's `Varsayımlar` instead.
- Stop without implementing when the work needs a risk approval (destructive migration, access change, personal data, payment, breaking change) or is cross-stack or large. Write `result.json` with `outcome: "stopped"` and a one-line Turkish `stop_reason` that starts with `onay gerekiyor: ` followed by the reason.
- Commit only this feature's files, on the current branch. Never push, merge or open a PR (no push, no `gh`). Start no external Codex job. Run plain `git` in the current directory; do not use `git -C`.
- Write `features/<slug>/result.json` during the run, even when stopped: `outcome` (`done` or `stopped`), `stop_reason` (when stopped), `mode: "otomatik"`, `assumptions` (the number of `Varsayımlar` lines), `unverified` (array of the done criteria that could not be verified, each as its criterion text) and `failed` (array of the done criteria whose check ran and did not pass). Then run `measure.mjs record` as usual.
- If any done criterion failed, write `outcome: "stopped"` with a `stop_reason` that starts with `testler geçmedi: ` followed by those criteria, and list them in `failed`. The runner merges only a `done` result whose `failed` and `unverified` are both empty; anything else waits for review.
- Finish with a 3-line report: outcome, assumptions, unverified criteria.
