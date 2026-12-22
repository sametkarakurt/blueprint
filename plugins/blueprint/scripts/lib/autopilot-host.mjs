// What Blueprint Autopilot needs to know about the agent CLI it drives: arguments, the output
// stream, limit detection, models, prompts and the state folder. The loop stays host-neutral.
import { join } from 'node:path';
import { detectClaudeLimit, parseEvents } from './claude-limit.mjs';
import { Exit, USAGE } from './autopilot-runner.mjs';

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

export function hostFor(name, { pluginRoot }) {
  if (name === 'claude') return claudeHost({ pluginRoot });
  if (name === 'codex') throw new Exit(4, 'Codex host henüz yok');
  throw new Exit(4, USAGE);
}
