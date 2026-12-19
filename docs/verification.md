# Blueprint — verification log

Results of checking the spec's §12 risks on the author's machine (macOS, Codex CLI 0.141.0, Node 22).

| # | Risk | Result | Date |
|---|---|---|---|
| 5 | Codex limit message | Found in the CLI binary: "You've hit your usage limit for <plan> … try again at <time>" and error types `usage_limit_reached`, `rate_limit_reached`, `*_credits_depleted`. `detectLimit` covers these; "try again at HH:MM AM/PM" parsed, otherwise 60 min backoff. | 2026-12-19 |
| 6 | Two Codex jobs in parallel | **Not verifiable yet**: the ChatGPT account currently has no coding model in its Codex catalog (`models_cache.json` lists only `codex-auto-review`; `gpt-6.2-sol` from `~/.codex/config.toml`, `gpt-5.5`, `gpt-5.4` all return `model_not_found`). Until verified, the orchestrator runs Codex jobs **sequentially** (backend, then frontend). | 2026-12-19 |
| — | Unsupported model | `run-codex.mjs` now reports `UNAVAILABLE` (exit 4) for `model_not_found` / "not supported when using Codex", so Blueprint falls back to Claude without marking a time limit. Real run confirmed exit 4. Optional `BLUEPRINT_CODEX_MODEL` env overrides the model (`-m`). | 2026-12-19 |
| 2 | Per-agent usage from transcripts | **Works.** Subagents live in `<session>/subagents/agent-<id>.jsonl` with `agent-<id>.meta.json` → `agentType` (plugin agents appear as `<plugin>:<agent>`). A real Kochivo session measured: main 1,019,591 tokens (59 transcript lines, 36 real responses: one response is split over several lines with the same usage, so each `message.id` + `requestId` is counted once), `codex:codex-rescue` subagent measured separately. Totals count input + cache write + cache read + output. | 2026-12-19 |
