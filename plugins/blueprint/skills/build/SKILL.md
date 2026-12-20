---
name: build
description: Set up or refresh a Blueprint project profile and design notes from repository evidence and the user's decisions. Run at project onboarding or when project conventions change.
---

Read and apply the [shared Blueprint workflow](../../workflow.md) once before starting this task. It applies even when the project profile predates these rules.

## Required model and effort check

On a new task, before reading project files or claiming a session, read the shared workflow relative to the actual installed skill and run its `model-status.mjs` check. Explain the recommended model and effort, why they fit the particular task, and the active settings. If either setting differs or is unknown, offer automatic switching and current settings when supported. After explicit approval, follow the shared Codex Desktop same-thread continuation instructions, then verify the new turn before work. If switching is unavailable or fails, explain the limitation and wait until the user explicitly chooses to continue with the current settings or stop. Do not ask the user to change settings themselves. When both settings match, report them and proceed. If the shared file is unavailable, stop and report the missing path. Resume an already resolved choice for the same task.

# Blueprint project setup

Use the current workspace as the project root and speak the user's language. Keep repository scanning read-only. Write Blueprint artifacts under `.codex/blueprint/` in the project root.

## Start

- Run `node <plugin-root>/scripts/session-lock.mjs claim build` from the project root. Resolve `<plugin-root>` two directories above this skill's folder, and quote the resolved script path. On `blocked`, stop and point the user to a new chat. On another error, diagnose it before proceeding. On `unavailable`, enforce one Blueprint build or feature in this conversation from context. A reply to an open question continues this build.
- Read the [profile template](../../templates/profile.md) and [design notes template](../../templates/design-notes.md). Use existing `.codex/blueprint/profile.md` and `.codex/blueprint/design-notes.md` as the starting point when present. For either missing file, reuse decisions from the corresponding `.claude/blueprint/` file if present. Keep prior decisions unless evidence changed or the user revises them.

## Inventory and decisions

1. On refresh, identify changes since the last profile using recorded revisions or focused checks. Reuse still-valid evidence and recheck only changed or uncertain areas. If there is no reliable baseline, complete the inventory with targeted searches. Use [the inventory](references/inventory.md) to cover the frontend, backend, and shared areas. Find actual Git worktrees and project rule files. Record each applicable item as `bulundu` with a source, `tutarsız` with the observed variants and usage counts, or `yok`. Mark absent areas as out of scope from evidence (for example, a static site with no backend). Treat a confirmed absence or an explicit user deferral as a decision.
2. Ask only about unresolved choices, in rounds of up to four related questions. For conflicting conventions, present the variants actually used. For missing conventions, suggest a default labelled `Önerilen`. Use structured choices if available, or a numbered question in chat and wait for the answer. Keep backend questions to decisions the repository and request leave open.
3. If the project has a UI but lacks both a palette and reusable components, write `.codex/blueprint/style-directions.html` with two or three self-contained style options. Include palette swatches with values, type, buttons, a card, and a list row. Open it in the available preview or link the absolute file path. Ask the user to choose a direction and record its values in the design notes.
4. Write `.codex/blueprint/profile.md` and `.codex/blueprint/design-notes.md` with the template headings. Support profile entries with a source path or the user's decision. Include absolute Git repository paths for feature work and retain learned decisions and general references. Record the revision used for each Git repository and project-specific exceptions to the shared workflow. Keep the profile within roughly 150 lines and design notes within roughly 200 lines.
5. Summarize the established conventions and any open items. Report `Açık madde: 0` only when every applicable item is resolved. Ask the user to start a new chat with the `$blueprint:feature` skill.
