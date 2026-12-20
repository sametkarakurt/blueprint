---
description: Blueprint project setup. Scans the project, asks only what the code cannot answer (inconsistent or missing design and structure decisions), and writes .claude/blueprint/profile.md and design-notes.md. Run once per project.
argument-hint: "[güncelle]"
model: sonnet
effort: medium
allowed-tools: Agent, AskUserQuestion, Read, Write, Edit, Glob, Grep, Bash
---

Read and apply `${CLAUDE_PLUGIN_ROOT}/plugins/blueprint/workflow.md` once, including for older projects. If the placeholder is literal, resolve the installed plugin root first.

## Required model and effort check

On a new task, before inspecting the project, read the shared workflow from the installed plugin root. Explain the recommended model and effort, why they fit the particular task, and the active settings, including the native per-turn defaults. If either setting differs or is unknown, offer automatic switching when the host supports it and current settings as another choice. Apply and verify the approved choice. If automatic switching is unavailable or fails, explain the limitation and wait until the user explicitly chooses to continue with the current settings or stop. Do not ask the user to change settings themselves. When both settings match, report them and proceed. If the shared file is unavailable, stop and report the missing path. Resume an already resolved choice for the same task.

You are running `/blueprint:build`: Blueprint's one-time project setup. Talk to the user in their language (Turkish unless they write otherwise). Keep messages short.

The goal: every item of the checklist below ends as known. Finish only when open items = 0.

## Files
- Output: `.claude/blueprint/profile.md` and `.claude/blueprint/design-notes.md` in the current working directory.
- `PLUGIN_ROOT`: `${CLAUDE_PLUGIN_ROOT}` if it was expanded to a path; otherwise run `ls -dt ~/.claude/plugins/cache/blueprint/blueprint/*/ | head -1`.
- Templates: `<PLUGIN_ROOT>/templates/profile.md`, `<PLUGIN_ROOT>/templates/design-notes.md`. Keep their headings. Limits: profile ≤ ~150 lines, design notes ≤ ~200 lines; compress wording if longer.
- If both files already exist: update mode. Use recorded repository revisions and focused checks to verify changes. Preserve earlier decisions and ask only about changed or open items.

## Steps
1. **Scan.** Start solo and check the relevant front end, back end, shared code, repositories and rules. Reuse confirmed inventory on refresh. If a baseline is missing, use focused searches to complete the checklist. For optional independent lookups within the shared budget, use `blueprint:scout` with a bounded question.
2. **Classify.** Every item is `bulundu` (write it with its source, do not ask), `tutarsız` (ask: show the real variants with usage counts) or `yok` (ask: propose a default marked "(Önerilen)").
3. **Ask.** Use AskUserQuestion, at most 4 questions per round, options built from the evidence. Never ask about back-end design taste; for the back end only `tutarsız`/`yok` items.
4. **No design system at all** (no palette and no reusable components): prepare 2–3 directions (palette, buttons, card) in one HTML page, show it in the app's preview, and let the user pick. Write the chosen values into design-notes.
5. **Write** both files from the templates. Each profile line: `- <madde>: <değer> (kaynak: <dosya>)`. Save each repository revision and any local exceptions. Record answers the user gave as decisions in design-notes.
6. **Close.** Print a 5-line summary and the line `Açık madde: 0`. Tell the user: start each `/blueprint:feature` in a new chat (this chat is locked after build).

## Checklist
Front end — visual base: color palette (primary, secondary, background, surface, text, border, success/warning/error), dark mode; font, type scale, weights; spacing scale, corner radius, shadow; icon set; imagery/illustration style.
Front end — components: button kinds (primary, secondary, plain, danger) and sizes; form field; card; list/row; modal/bottom sheet; tabs; top bar and back button; toast; badge; loading indicator (spinner/skeleton).
Front end — layout: navigation structure; screen padding; header structure; primary button placement; scrolling and safe areas; screen widths; one example screen per type (list, detail, form, dashboard).
Front end — behavior and content: loading, empty, error, offline, success, delete-confirmation states; language and form of address; date/number/currency formats; animation and haptics; accessibility (touch target, contrast, large text).
Back end: layers and where a new endpoint goes, an example endpoint; URL naming; response shape; error codes; pagination; validation; authorization; database access and migrations; logging; environment config; feature flags.
Shared: how the front end calls the API and where its types live; repository layout (single or several repos, which folders are git repos); branch and commit conventions; commands (lint, typecheck, test, single test, build, run the app and see a screen, relevant audit scripts); project rule files and closed areas; definition of done.
