---
name: autopilot
description: Show the queue of Goals gaps the unattended Autopilot runner would work on, then give the one terminal command that starts it. Never starts the runner itself. Use when the user explicitly starts Blueprint Autopilot.
---

Read and apply the [shared Blueprint workflow](../../workflow.md) once before starting this task.

You are running `$blueprint:autopilot`. Speak the user's language (Turkish unless they write otherwise). Keep messages short. Never edit files. Work solo.

## Model and effort

Report the active model and effort in one line from what the session already shows. Never ask about them, never offer a switch and never wait.

## Start

1. Use the current workspace as `<project-root>`. Resolve `<plugin-root>` two directories above this skill folder and quote resolved script paths. If `.codex/blueprint/profile.md` is missing, ask the user to run `$blueprint:build` in a new chat and stop. If `.codex/blueprint/goals/list.json` is missing, ask for `$blueprint:goals` in a new chat and stop.
2. Run `node "<plugin-root>/scripts/autopilot.mjs" --host codex --root "<project-root>" --dry-run`. It writes nothing. Show its queue and the held goals (with reasons) as printed. On exit code 4, show its message and stop.
3. With `kuru` in the request, stop here.
4. Otherwise give the user this one line to run in their own terminal. Never start the runner yourself, not in the background either:
   `node "<plugin-root>/scripts/autopilot.mjs" --host codex --root "<project-root>"`
5. Tell the user in a few short lines: the report is `.codex/blueprint/autopilot/report.md`; finished work collects on the night branch `blueprint/autopilot-<tarih>` in a separate worktree, and nothing is pushed or merged; Ctrl-C stops it and running the same command again resumes where it left off; when a usage limit hits, it waits and continues by itself.
