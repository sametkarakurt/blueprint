---
name: feature
description: Plan, design, implement, and verify a change using the Blueprint project profile, with a mock and work card approval for larger changes. Use when the user explicitly starts a Blueprint feature.
---

Read and apply the [shared Blueprint workflow](../../workflow.md) once before starting this task. It applies even when the project profile predates these rules.

## Required model and effort check

On a new task, before reading project files or claiming a session, read the shared workflow relative to the actual installed skill and run its `model-status.mjs` check. Explain the recommended model and effort, why they fit the particular task, and the active settings. If either setting differs or is unknown, offer automatic switching and current settings when supported. After explicit approval, follow the shared Codex Desktop same-thread continuation instructions, then verify the new turn before work. If switching is unavailable or fails, explain the limitation and wait until the user explicitly chooses to continue with the current settings or stop. Do not ask the user to change settings themselves. When both settings match, report them and proceed. If the shared file is unavailable, stop and report the missing path. Resume an already resolved choice for the same task.

Use the active Codex thread for discovery, design, implementation, and verification. Talk in the user's language. Keep questions and updates short.

Use the project workspace root, even when product code lives in several repositories. Resolve the plugin root two directories above this skill folder. Commands below run from the project root. Paths beginning with `.codex/blueprint/` are relative to that root.

## Start or continue

1. Ask what to change if the invocation has no request. Read `.codex/blueprint/profile.md` and `.codex/blueprint/design-notes.md`. If the pair is incomplete, ask the user to run Blueprint Build in a new chat. Build can reuse notes from an older installation.
2. For a new feature, derive a short lowercase kebab-case slug and append a random eight-character hex suffix so concurrent chats can use different work folders and branches. Continue the same slug for follow-ups and use its saved card and result.
3. Run `node "<plugin-root>/scripts/session-lock.mjs" claim feature "<slug>"`. If blocked, direct the user to start a new chat for unrelated work. If the thread ID is unavailable, use the chat history to enforce one Build or Feature per chat. Stop and report other lock errors.
4. Use `.codex/blueprint/features/<slug>/` for the card, mock and result. Track questions, design rounds, card revisions, and retries and test failures by area.

Use the shared scope table for agent limits and the result size. A small change touches one component or a few lines, with no contract or design decision. Give it a short card with the target files and done criteria, then move to implementation. Treat cross-stack work as requiring at least the medium approval gates. Larger changes follow discovery and the relevant design and API steps. The small path still requires approval for any risky action and for any commit.

## Discover and decide

- Find the relevant routes, components, API/data model and tests through focused searches. Summarize how the feature works today and what it will touch. Use the profile and notes to resolve decisions before asking about users, behavior, empty states, errors, or limits. Ask up to four related open questions at a time. Use a structured input tool when available, otherwise ask in chat and wait.
- For a screen change, use references already supplied. If none are supplied and a reference would affect the design, ask once whether to use an existing screen, an attached reference, or Blueprint options. Ask what aspect of a supplied reference matters only if unclear. Reuse project components, tokens, and learned design decisions.
- Save a self-contained `mock.html` with 2–3 viable choices, or 1–2 for a strong reference. Vary the decision under review, from layout to component to content. Show the current state for an existing screen and the required new states. When adding a large section, include open and compact variants together in round one unless the layout is already decided. Open the mock in preview when available, otherwise provide an absolute local link. Revise the same file until the user picks an option or explicitly delegates the choice. Keep the selected option and summarize it in the card. Append approved reusable decisions to `Öğrenilen kararlar` in the design notes. Add general references only when the user asks.
- For an API or data change, map each requirement to its data source. Prefer reusing an endpoint, then extending a response, then adding an endpoint. Specify the method, path, input and output, errors, affected layers, authorization, migrations, client compatibility, performance and tests as applicable.

## Approve the work card

Fill `templates/card.md` from the plugin root and omit inapplicable sections. Include the locked design, contract, done criteria, and each affected repo and planned branch. For medium, cross-stack and large work, show the card and wait for explicit approval before editing product code. Revise the requested part when the user asks for changes.

List data-destructive or transforming migrations, permission changes, personal-data changes, payments and breaking changes individually. Require a separate explicit approval for each applicable risk regardless of size. Require zero open questions on the card. Record approval decisions as a checkpoint. Use the user’s explicit approvals in the conversation as authority when resuming.

## Implement and verify

- Check each affected repository with `git -C <repo> status` before switching or editing. Ignore Blueprint's own artifacts under `.codex/blueprint/` and the legacy `.claude/blueprint/` when checking for existing product edits. If there are other pending edits, ask before proceeding on top of them. Preserve the user's changes, and use `blueprint/<slug>` unless project conventions or user instructions specify another branch. Keep Blueprint artifacts out of commits.
- Edit product code in this thread. Implement the backend first when the frontend depends on it, then connect the frontend to the real implementation. Follow the approved design, repository rules and frozen contract. If a change requires altering approved behavior or the contract, update the card and get approval for the change before implementing it.
- Apply the shared verification rules and all mandatory project checks. For a visual change, check the real screen once when the available preview or browser and environment allow it. Record exit status and relevant results. Mark each done criterion passed, failed, or unverified. If a failure persists after a focused fix or the environment prevents a check, record the specific blocker.

## Record, report and wrap up

Write `result.json` in the feature folder using the plugin's `templates/result.example.json`. Set the writer to `codex` for each area that was implemented, and use null for unused areas. Follow the shared result rules for scope, models, attempts and failed test runs (`expected_red` and `test_failures`). Record verification or implementation blockers as `outcome: stopped`.

Run `node "<plugin-root>/scripts/measure.mjs" record --result "features/<slug>/result.json"`. Label the returned usage as the thread's measured token change between the first claim and this record. It can include other turns in that interval. Follow the shared reporting rules for `tokenBreakdown` and `agentUsage`. Keep child samples separate from the thread delta. Use the reported feature count to suggest Blueprint Feature Review after each fifth recorded feature, once in this thread.

Summarize the changes, tests, done criteria, blockers, and approved design decisions. Ask once whether to commit if the user has neither authorized nor declined a commit. After approval, stage only reviewed feature changes, verify the staged diff, and preserve user-staged changes. If user edits overlap the feature or staged changes would be included unintentionally, clarify the commit scope before proceeding. Treat pushing or opening a PR as separate actions requiring authorization.

Continue same-feature fixes in this chat and refresh the result after verification. Start unrelated work in a new chat.

## Automatic mode (mod=otomatik)

Applies only when the request contains `mod=otomatik`; the Autopilot runner sends it in a headless session. The request then has the form `<title> — kanıt: <evidence>[ — açık bulgular: <paths>] slug=<slug> mod=otomatik`. Everything above still applies unless this section overrides it, including the model and effort check, which becomes report-only.
- Use the `slug=<slug>` value as the slug, exactly as given: add no random hex suffix. The runner already checked out `blueprint/<slug>`; stay on it. Never create, switch or delete branches.
- The model and effort check is report-only: state the active settings in one line, never offer a switch, never wait.
- Ask no questions. For each open decision pick the recommended answer; with none, the narrowest reversible option that fits `.codex/blueprint/design-notes.md`. Write every pick under `## Varsayımlar` in the card as `- <soru> → <seçilen> (diğerleri: …; neden: …)`.
- For screen changes, still write `mock.html` and pick the recommended option, but open no preview.
- Approve the card yourself and set `AÇIK SORU: 0`. A decision that cannot be settled this way stops the job.
- Do not edit `design-notes.md` (`Öğrenilen kararlar`): the runner replaces this copy before the next job. List decisions worth keeping in the card's `Varsayımlar` instead.
- Stop without implementing when the work needs a risk approval (destructive migration, access change, personal data, payment, breaking change) or is cross-stack or large. Write `result.json` with `outcome: "stopped"` and a one-line Turkish `stop_reason` that starts with `onay gerekiyor: ` followed by the reason.
- Never commit, stage, push, merge or open a PR; the runner commits a clean `done` job itself, so only write `result.json`. Use git for reading only (`status`, `diff`, `log`). Start no external job.
- Write `.codex/blueprint/features/<slug>/result.json` during the run, even when stopped: `outcome` (`done` or `stopped`), `stop_reason` (when stopped), `mode: "otomatik"`, `assumptions` (the number of `Varsayımlar` lines), `unverified` (array of the done criteria that could not be verified, each as its criterion text) and `failed` (array of the done criteria whose check ran and did not pass). Then run `measure.mjs record` as usual.
- A check the sandbox prevents (`EPERM`, no network) is not a failure: list that criterion in `unverified` with the reason, never in `failed`.
- If any done criterion failed, write `outcome: "stopped"` with a `stop_reason` that starts with `testler geçmedi: ` followed by those criteria, and list them in `failed`. The runner merges only a `done` result whose `failed` and `unverified` are both empty; anything else waits for review.
- Finish with a 3-line report: outcome, assumptions, unverified criteria. Skip the commit question.
