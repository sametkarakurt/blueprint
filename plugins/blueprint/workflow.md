# Shared Blueprint workflow

Apply these rules to Build, Feature and Feature Review in every project. Read this file once per task. Follow the host and project rules, including tighter limits, permissions and approvals. These defaults do not authorize delegation, external actions or changes to the user's configuration.

## Scope and agents

Start solo. Choose the smallest applicable scope before delegating. Count the main agent and every subagent spawn across the task, including failed attempts and completed agents. Reuse agents. Tests, review, revisions and retries never reset the limit.

| Scope | Example | Maximum including main |
| --- | --- | ---: |
| small | Local edit, copy, configuration, focused review | 1 |
| medium | One app or service, UI using an existing API | 2 |
| cross-stack | Coordinated implementation in client and server | 3 |
| large | Cross-system architecture or complex migration | 4 |

These are ceilings. Use one agent when unsure. Only the main agent may delegate and only for independent work with a clear benefit. Run specialist checks yourself by default. Reserve capacity for required independent review. Reclassify only when the implementation scope changes. A higher limit requires an explicit user request and host permission. Preserve the active thread's ownership of product edits.

## Model selection

Keep the main model unchanged. Before the first authorized delegation, check the live model list once (`list_agent_models` when available). Choose a supported model and effort for the subtask, using current family equivalents. Never assume a model ID is available across accounts.

| Work | Preferred family | Effort |
| --- | --- | --- |
| File lookup, log summary, predefined checks | Luna | low |
| Simple edits, unit tests, documentation | Luna | medium |
| Visual checks, simulator and browser interaction | Terra | low |
| Implementation, integration tests, routine review | Sol | medium |
| Difficult debugging, security and data integrity | Sol | high |
| Exceptional architecture or unresolved high-risk reasoning | Astra | high |

When supported and authorized, explicitly set the model and reasoning effort and use `fork_turns="none"`. Check pinned roles first. Use a configurable role only if it preserves the required instructions, permissions and review independence. If a suitable option is unavailable, stay solo or choose a verified equivalent. Never automatically escalate to Astra. Give each agent only the goal, relevant paths, constraints, ownership and acceptance checks. Omit unrelated history and secrets.

## Discovery, design and verification

- Start from the project’s `.codex/blueprint/profile.md`, design notes and any saved task decisions. Reuse confirmed facts. Verify current paths, conflicting or stale evidence, changed contracts and safety-sensitive assumptions at their source. Keep mandatory reads. Do not repeat full scans or re-read unchanged files. Limit command output to relevant excerpts, exit codes and short summaries.
- Ask only unresolved questions. If a substantial screen addition could be expanded or compact, show both footprints in the first preview when the choice is open. Respect supplied references, existing approvals, project design tokens and accessibility requirements.
- For code, start with a failing targeted test, then fix and rerun affected checks. Iterate with targeted tests. Before delivery run required full suites, type checks, lint, builds, audits, integration, security, accessibility and E2E checks applicable to the changed areas. Verify visual work on a running preview when possible. Rerun affected gates after later edits. Record skipped, failed and blocked checks accurately. Token economy never relaxes verification.
- Count failed test runs per area once per invocation. Classify an expected TDD failure only when it failed for the intended missing behavior. A mixed or unrelated failure is unexpected. Keep baseline audit issues and blocked checks distinct. Do not claim savings without comparable measurements.
