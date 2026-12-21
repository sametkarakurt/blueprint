---
description: Blueprint autopilot. Shows the queue of Goals gaps the unattended runner would work on, then gives the one terminal command that starts it. Never starts the runner itself.
argument-hint: "[kuru]"
model: haiku
effort: low
allowed-tools: Read, Bash
---

Read and apply `${CLAUDE_PLUGIN_ROOT}/plugins/blueprint/workflow.md` once. If the placeholder is literal, resolve the installed plugin root first (`ls -dt ~/.claude/plugins/cache/blueprint/blueprint/*/ | head -1`) and use it as `<PLUGIN_ROOT>`.

## Required model and effort check

On a new task, before inspecting the project, read the shared workflow from the installed plugin root. Explain the recommended model and effort, why they fit the particular task, and the active settings, including the native per-turn defaults. If either setting differs or is unknown, offer automatic switching when the host supports it and current settings as another choice. Apply and verify the approved choice. If automatic switching is unavailable or fails, explain the limitation and wait until the user explicitly chooses to continue with the current settings or stop. Do not ask the user to change settings themselves. When both settings match, report them and proceed. If the shared file is unavailable, stop and report the missing path. Resume an already resolved choice for the same task.

You are running `/blueprint:autopilot` for `$ARGUMENTS`. Speak the user's language (Turkish unless they write otherwise). Keep messages short. Never edit files. Work solo.

## Steps
- Keep the working directory as `PROJECT_ROOT`. If `.claude/blueprint/profile.md` is missing, ask for `/blueprint:build` in a new chat and stop. If `.claude/blueprint/goals/list.json` is missing, ask for `/blueprint:goals` in a new chat and stop.
- Run `node "<PLUGIN_ROOT>/scripts/autopilot.mjs" --root "<PROJECT_ROOT>" --dry-run`. It writes nothing. Show its queue and the held goals (with reasons) as printed. On exit code 4, show its message and stop.
- With `kuru` in `$ARGUMENTS`, stop here.
- Otherwise give the user this one line to run in their own terminal, and never start the runner yourself, not in the background either:
  `node "<PLUGIN_ROOT>/scripts/autopilot.mjs" --root "<PROJECT_ROOT>"`
- Tell the user in a few short lines: the report is `.claude/blueprint/autopilot/report.md`; finished work collects on the night branch `blueprint/autopilot-<tarih>` in a separate worktree, and nothing is pushed or merged; Ctrl-C stops it and running the same command again resumes where it left off; when a usage limit hits, it waits and continues by itself.
