# Shared Blueprint workflow

Apply these rules to Build, Discover, Flow Review, Goals, Feature, Feature Review and Autopilot in every project. Read this file once per task. Follow the host and project rules, including tighter limits, permissions and approvals. These defaults do not authorize delegation, external actions or changes to the user's configuration.

## Scope and agents

Start solo. Choose the smallest applicable scope before delegating. Count the main agent and every subagent spawn across the task, including failed attempts and completed agents. Reuse agents. Tests, review, revisions and retries never reset the limit. When a subagent or external coding job fails or its output is rejected, add a one-line reason to the work card before relaunching. Ask the user before a relaunch that would exceed the limit.

| Scope | Example | Maximum including main |
| --- | --- | ---: |
| small | Local edit, copy, configuration, focused review | 1 |
| medium | One app or service, UI using an existing API | 2 |
| cross-stack | Coordinated implementation in client and server | 3 |
| large | Cross-system architecture or complex migration | 4 |

These are ceilings. Use one agent when unsure. Only the main agent may delegate and only for independent work with a clear benefit. Run specialist checks yourself by default. Reserve capacity for required independent review. Reclassify only when the implementation scope changes. A higher limit requires an explicit user request and host permission. Keep the main thread responsible for integration. In native Codex, product edits stay in the active thread. In Claude Code, an authorized implementation agent can own a bounded set of files. Count external coding jobs as launches too. Subagents must never launch other agents or coding jobs.

## Model selection

At the start of each task, classify its scope and choose the least costly main model and reasoning effort that can handle it reliably. Prefer a fast model for small, reversible work; use a stronger model for cross-stack changes, difficult debugging, security or data-integrity work, and unresolved architecture. Reassess only when new evidence materially increases the task's difficulty or risk.

For a focused, read-only Flow Review with no live walk or complex risk, recommend Luna / low in Codex or Haiku / low in Claude Code when available. Use the table below when the requested review needs greater capability. A Flow Review with `test` walks the running app: use the visual checks, simulator and browser row (Terra / low in Codex, Sonnet / low in Claude Code). For Goals, recommend Terra / low in Codex or Sonnet / low in Claude Code for a first list or a document source, which needs judgement about which flows the product requires; when the list exists and only statuses are refreshed, recommend Luna / low or Haiku / low.

Autopilot never asks for model approval in automatic mode: its Feature jobs run on Sonnet / medium and its Goals refresh on Sonnet / low (the `model: sonnet` default of the Goals command), and the report shows the choice. In Codex (`--host codex`) its Feature jobs run on Sol / medium and its Goals refresh on Luna / low, and the runner, not the job, commits a clean `done` result.

Make the choice visible at startup, before project inspection, session claims initiated by the agent, or other task work. In the user's language, show the active model and effort, the recommended model and effort, and a task-specific reason explaining why this capability and effort are sufficient (or necessary) for the requested work. Mention the tradeoff with the active settings, such as expected lower reasoning cost for a focused read-only scan or stronger reasoning for risky implementation. Do not invent savings. For example: `Model recommendation: Luna · effort: low` followed by the reason that a short route map and targeted static scan need little reasoning and no implementation. Mark unknown settings explicitly. Compare both model and effort independently.

If both settings match, report that and continue. If either setting differs or is unknown, offer automatic switching when the host exposes a supported way to do it, along with continuing on the current settings. Use the structured question tool if available. Wait for the user's answer before continuing. The automatic-switch choice explicitly authorizes applying the recommended settings and, if necessary, sending one continuation to this same thread. Never ask the user to operate the model picker, edit configuration, or issue model-switch commands. If automatic switching is unavailable or fails, explain why and offer to continue with the current settings or stop. A user who explicitly chooses to continue resolves the choice for this task; do not ask again on an ordinary follow-up.

### Automatic switching in Codex Desktop

- Run `node "<plugin-root>/scripts/model-status.mjs"` read-only at startup to obtain the current `CODEX_THREAD_ID`, latest turn ID, model and effort. Prefer authoritative live host settings when available; the local rollout is a fallback and unknown values are not proof of a match. Do not read or display raw transcripts.
- If the host offers a documented control to change the active model and effort directly, use it after approval and verify the result. Otherwise, on Codex Desktop, discover `mcp__codex_app__send_message_to_thread` (or its equivalent exposed by the host). This tool accepts `threadId`, `model`, `thinking`, and `prompt`. Use it only after the user explicitly selects automatic switching in this conversation. Send one continuation to the current `CODEX_THREAD_ID` with the exact available model ID as `model` and the recommended effort as `thinking`. The prompt refers to the existing approved Blueprint task, says the automatic switch was requested, preserves the original request and asks to verify the active settings before continuing. Never target another thread, create a new chat, or start a second implementation process.
- After the tool accepts the continuation, end the current turn immediately and let the continuation run with the new settings. Its acceptance does not establish that the model changed. On resume, verify the new turn (including the turn ID when available), model and effort before claiming the task or doing project work. If both match, report the actual settings and proceed. If the continuation was rejected, stayed on the old turn, or its settings differ or cannot be verified, report the limitation and offer current settings or stop. Make at most one automatic switch attempt for the approved choice to avoid continuation loops; never switch to an unapproved model.

### Automatic switching in Claude Code

The explicit Blueprint slash commands declare native per-turn defaults in their frontmatter: Haiku/low for focused Discover and Flow Review, Sonnet/low for Goals, Sonnet/medium for Build, Feature and Feature Review. These defaults are applied by Claude Code for the invoked turn when supported; they are not a confirmed session-wide change. Report and verify the effective settings before project work. When a request requires a different model or effort, use an available documented host control with the user's approval if supported; otherwise explain the recommended choice and offer current settings or stop. Do not ask for a manual switch. Recheck on a later turn if the previous per-turn override has expired.

### Codex model for a Claude Code handoff

The startup recommendation follows the active host: Claude models in Claude Code, Codex models in Codex. When Claude Code hands work to an external Codex job, also recommend the Codex model and effort for that job before launching it. Choose from the table's Codex column for the delegated work and give a task-specific reason, for example `Codex model recommendation: Sol (gpt-6.2-sol) · effort: medium` because the card is routine single-app implementation. Use the exact model ID the Codex account accepts, from the Codex configuration or the last successful job; mark it unknown otherwise. Offer the recommendation and, as other choices, a saved project preference or the Codex defaults; a saved preference is a choice to show, never applied silently. Ask together with the card approval when the handoff is already planned, otherwise right before the launch, and wait for the answer. Pass the approved model and effort explicitly to the runner (`--model` and `--effort` for the Codex plugin, `BLUEPRINT_CODEX_MODEL` and `BLUEPRINT_CODEX_EFFORT` for `scripts/run-codex.mjs`). Reuse the approved choice for retries and follow-ups of the same task; ask again only when the handed-off scope or risk changes.

Check the host's available models and supported effort controls before choosing. Use `list_agent_models` on Codex when available, resolving the family to its exact available model ID. In Claude Code, use only model aliases and options exposed by the current account and host. Never assume an account supports a particular model or effort. A list of subagent models is insufficient evidence that the active session changed. Only choose from settings the host actually exposes, using the current model when availability cannot be established. Preserve the host's ability to control the main model; never imply that the recommendation was applied when it was not.

Before the first authorized delegation, check role defaults and enforced overrides once. A main-session model choice does not grant delegation permission or change the agent ceiling. If model availability or the effective choice is unclear, stay solo.

| Task | Codex | Claude Code | Effort if supported |
| --- | --- | --- | --- |
| Main model for file lookup, log or web search summary, predefined checks, simple edits, unit tests or documentation | Luna | Haiku or Sonnet | low for lookup/checks; medium for edits |
| Main model for visual checks, simulator and browser | Terra | Sonnet | low |
| Main model for implementation, design, integration tests or routine review | Sol | Sonnet | medium |
| Main model for difficult debugging, security, data integrity or cross-stack work | Sol | Sonnet or Opus | high |
| Main model for exceptional architecture or unresolved high-risk reasoning | Astra | Opus | high |
| Delegated file lookup, log or web search summary, predefined checks | Luna | Haiku | low |
| Delegated simple edits, unit tests or documentation | Luna | Haiku | medium |
| Delegated visual checks, simulator and browser | Terra | Sonnet | low |
| Delegated implementation, design, integration tests or routine review | Sol | Sonnet | medium |
| Delegated difficult debugging, security or data integrity | Sol | Sonnet | high |
| Delegated exceptional architecture or unresolved high-risk reasoning | Astra | Opus | high |

Choose an available equivalent for the task. Never automatically escalate to Astra or Opus; use the exceptional tier only when the task's unresolved risk justifies it. For delegation, explicitly select the model and supported effort when authorized. In Codex use `fork_turns="none"`. In Claude use the Agent tool's model option when available or a role with the matching default. Use a different role only if all restrictions, permissions and review independence are preserved. If no match exists, stay solo. Give agents only the goal, relevant paths, constraints, ownership and acceptance checks. Omit unrelated history and secrets.

## Discovery, design and verification

- Start each Feature in a fresh session. If a Feature already finished in the current session, suggest a new session before starting: carried context multiplies cached input for every later turn.
- Use saved task decisions, `profile.md` and design notes from the active host’s state directory (`.codex/blueprint/` or `.claude/blueprint/`). Reuse confirmed facts. Verify current paths, conflicting or stale evidence, changed contracts and safety-sensitive assumptions at their source. Keep mandatory reads. Do not repeat full scans or re-read unchanged files. Limit command output to relevant excerpts, exit codes and short summaries.
- Ask only unresolved questions. If a substantial screen addition could be expanded or compact, show both footprints in the first preview when the choice is open. Respect supplied references, existing approvals, project design tokens and accessibility requirements. Revise a mock by editing only the changed option or section; never rewrite the whole file.
- For code, start with a failing targeted test, then fix and rerun affected checks. Iterate with targeted tests. Before delivery run required full suites, type checks, lint, builds, audits, integration, security, accessibility and E2E checks applicable to the changed areas. Verify visual work on a running preview when possible. Rerun affected gates after later edits. Record skipped, failed and blocked checks accurately. Token economy never relaxes verification.
- Count failed test runs per area once per invocation. Classify an expected TDD failure only when it failed for the intended missing behavior. A mixed or unrelated failure is unexpected. Keep baseline audit issues and blocked checks distinct. Do not claim savings without comparable measurements.

## Results and review

- Record the scope key from the table as `size`, subagent launch attempts excluding the main agent as `agent_attempts` (0 for solo), and failed runs by area as `test_failures`. Put the verified expected subset in `expected_red`. Omit unknown historical values. Include only verified models.
- Report the measurement window, cached input, uncached input, output, total and available agent samples versus attempts. Null means unknown. Do not add agent samples to a reported total or estimate billing or unmeasured phases.
- For Feature Review, use the most recent applied review's ISO timestamp with `--since`. Compare matching size groups in `comparison.before` and `comparison.after` within one runtime and measurement scope. Exclude unknown sizes and undated rows. Report counts and measured samples, token averages, attempts per recorded run, retries by area and writer, unexpected failures per classified run, stops per known outcome and average design rounds. Separate expected and unclassified failures. Avoid conclusions from a single observation or missing data. If quality materially regresses despite lower usage, propose rollback first. Keep checks that protect quality.
