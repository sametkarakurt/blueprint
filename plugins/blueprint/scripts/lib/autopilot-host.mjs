// What Blueprint Autopilot needs to know about the agent CLI it drives: arguments, the output
// stream, limit detection, models, prompts and the state folder. The loop stays host-neutral.
import { join } from 'node:path';
import { detectClaudeLimit, parseEvents } from './claude-limit.mjs';
import { Exit, USAGE } from './autopilot-runner.mjs';
import { detectLimit, modelRejected } from './codex-limit.mjs';
import { stateDirectory } from './state.mjs';

// Risky, cross-stack and large work never reaches the queue, so one Feature job is a single focused build.
export const FEATURE = { model: 'sonnet', effort: 'medium', reason: 'Feature işi: tek uygulama, orta kapsam' };
// Goals only updates Blueprint state; it must not commit onto the night branch. Sonnet matches the
// `model: sonnet` frontmatter of commands/goals.md, which would override a cheaper --model anyway.
export const GOALS_RUN = { model: 'sonnet', effort: 'low', deny: ['Bash(git add:*)', 'Bash(git commit:*)'] };
export const ALLOWED = ['Read', 'Edit', 'Write', 'Glob', 'Grep', 'Agent', 'Bash(git status:*)', 'Bash(git diff:*)', 'Bash(git add:*)',
  'Bash(git commit:*)', 'Bash(git log:*)', 'Bash(node:*)', 'Bash(npm:*)', 'Bash(npx:*)', 'Bash(pnpm:*)', 'Bash(yarn:*)'];
export const DISALLOWED = ['AskUserQuestion', 'Bash(git push:*)', 'Bash(git merge:*)', 'Bash(git rebase:*)', 'Bash(git checkout:*)',
  'Bash(git switch:*)', 'Bash(git -C * push:*)', 'Bash(git -C * merge:*)', 'Bash(git -C * rebase:*)', 'Bash(git -C * checkout:*)',
  'Bash(git -C * switch:*)', 'Bash(gh:*)', 'Bash(npm publish:*)', 'Bash(pnpm publish:*)', 'Bash(yarn publish:*)', 'Bash(npm login:*)',
  'Bash(curl:*)', 'Bash(wget:*)', 'Bash(ssh:*)', 'Bash(scp:*)', 'Bash(rsync:*)'];
export const LIMIT_PROMPT = 'Limit yenilendi. Aynı Blueprint işine kaldığın yerden, otomatik modda devam et.';
export const CONTINUE_PROMPT = 'Önceki deneme yarıda kaldı. Aynı Blueprint işine kaldığın yerden, otomatik modda devam et.';
export const GOALS_PROMPT = '/blueprint:goals mod=otomatik';

// `claude -p … --output-format stream-json`. Commits are made by Feature itself.
function claudeHost({ pluginRoot }) {
  return {
    name: 'claude',
    label: 'Claude Code',
    stateHost: 'claude',
    stateDir: '.claude/blueprint',
    bin: () => process.env.BLUEPRINT_CLAUDE_BIN || 'claude',
    command: '/blueprint:feature',
    buildCommand: '/blueprint:build',
    goalsCommand: '/blueprint:goals',
    feature: FEATURE,
    goals: GOALS_RUN,
    featurePrompt: request => request,
    goalsPrompt: () => GOALS_PROMPT,
    limitPrompt: LIMIT_PROMPT,
    continuePrompt: CONTINUE_PROMPT,
    args({ prompt, settings: { model, effort, deny = [] }, resume, extraAllowed }) {
      return ['-p', prompt, ...(resume ? ['--resume', resume] : []), '--output-format', 'stream-json', '--verbose',
        '--model', model, '--effort', effort, '--permission-mode', 'auto', '--permission-prompts', 'none',
        '--allowedTools', ...ALLOWED, ...extraAllowed, '--disallowedTools', ...DISALLOWED, ...deny];
    },
    // Only result and assistant-error events are kept: tool output never decides a limit.
    take(line) {
      const [event] = parseEvents(line);
      const seen = {};
      if (!event) return seen;
      if (typeof event.session_id === 'string' && event.session_id) seen.session = event.session_id;
      if (event.type === 'result' || (event.type === 'assistant' && event.error)) seen.keep = event;
      return seen;
    },
    limit: kept => detectClaudeLimit(kept),
    modelRejected: () => false,
    commitsItself: true,
    // pluginRoot is plugins/blueprint; the Claude plugin root, which holds scripts/measure.mjs, is the repository root.
    measureScript: join(pluginRoot, '..', '..', 'scripts', 'measure.mjs'),
    prepare() {},
  };
}

export const CODEX_FEATURE = { model: 'gpt-6.2-sol', effort: 'medium', reason: 'Feature işi: uygulama ve test, orta kapsam' };
export const CODEX_GOALS = { model: 'gpt-6-luna', effort: 'low' };

// Every call, new or resumed, gets the same box: write in the worktree's Blueprint state folder only, no network.
// `codex exec resume` accepts neither -s nor -C, so the box is given with -c and the process cwd is the worktree.
const sandbox = worktree => ['-c', 'sandbox_mode="workspace-write"', '-c', 'sandbox_workspace_write.network_access=false',
  '-c', `sandbox_workspace_write.writable_roots=[${JSON.stringify(join(worktree, '.codex', 'blueprint'))}]`,
  // MCP servers run outside the sandbox, and nobody is there to answer an approval.
  '-c', 'mcp_servers={}', '-c', 'approval_policy="never"'];
const count = n => Number.isInteger(n) && n >= 0;

// `codex exec --json`. The runner makes the commit: Codex gets no commit, push or network permission.
function codexHost({ pluginRoot }) {
  const skillLine = skill => `Önce ${pluginRoot}/skills/${skill}/SKILL.md dosyasını oku ve ona göre çalış.`;
  // stderr plus one `error:` line per kept event, because errorLines only trusts lines that look like errors.
  const errorText = (kept, stderr) => [String(stderr ?? ''), ...kept.filter(e => e.type !== 'turn.completed').map(e => `error: ${e.error?.message ?? e.message ?? ''}`)].join('\n');
  // A clean exit whose last kept event is a completed turn worked, whatever errors it recovered from on the way.
  const succeeded = (kept, code) => code === 0 && kept.at(-1)?.type === 'turn.completed';
  return {
    name: 'codex',
    label: 'Codex',
    stateHost: 'codex',
    stateDir: '.codex/blueprint',
    bin: () => process.env.BLUEPRINT_CODEX_BIN || 'codex',
    command: '$blueprint:feature',
    buildCommand: '$blueprint:build',
    goalsCommand: '$blueprint:goals',
    feature: CODEX_FEATURE,
    goals: CODEX_GOALS,
    featurePrompt: request => `${request}\n\n${skillLine('feature')}`,
    goalsPrompt: () => `$blueprint:goals mod=otomatik\n\n${skillLine('goals')}`,
    limitPrompt: LIMIT_PROMPT,
    continuePrompt: CONTINUE_PROMPT,
    args({ prompt, settings: { model, effort }, resume, worktree, defaultModel }) {
      return ['exec', ...(resume ? ['resume', resume] : []), '--json', '--skip-git-repo-check', ...sandbox(worktree),
        ...(defaultModel ? [] : ['-m', model]), '-c', `model_reasoning_effort=${effort}`,
        '-o', join(worktree, '.codex', 'blueprint', 'autopilot', 'last-message.txt'), prompt];
    },
    // Failures and completed turns are kept, in order: tool output (item.completed) never decides a limit.
    take(line) {
      let event;
      try { event = JSON.parse(line); } catch { return {}; }
      if (!event || typeof event !== 'object') return {};
      if (event.type === 'thread.started' && typeof event.thread_id === 'string' && event.thread_id) return { session: event.thread_id };
      if (event.type === 'turn.completed') {
        const usage = {};
        for (const key of ['input_tokens', 'output_tokens']) if (count(event.usage?.[key])) usage[key] = event.usage[key];
        return { keep: event, ...(Object.keys(usage).length ? { usage } : {}) };
      }
      if (event.type === 'turn.failed' || event.type === 'error') return { keep: event };
      return {};
    },
    limit: (kept, stderr, now, { code } = {}) => (succeeded(kept, code) ? { limited: false, resetAt: null } : detectLimit(errorText(kept, stderr), now)),
    modelRejected: (kept, stderr, { code } = {}) => !succeeded(kept, code) && modelRejected(errorText(kept, stderr)),
    commitsItself: false,
    measureScript: join(pluginRoot, 'scripts', 'measure.mjs'),
    prepare(worktree) { stateDirectory(worktree, ['autopilot'], true, 'codex'); },
  };
}

export function hostFor(name, { pluginRoot }) {
  if (name === 'claude') return claudeHost({ pluginRoot });
  if (name === 'codex') return codexHost({ pluginRoot });
  throw new Exit(4, USAGE);
}
