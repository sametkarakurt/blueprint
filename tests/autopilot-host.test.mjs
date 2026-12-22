import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ALLOWED, DISALLOWED, hostFor } from '../plugins/blueprint/scripts/lib/autopilot-host.mjs';
import { Exit } from '../plugins/blueprint/scripts/lib/autopilot-runner.mjs';

const pluginRoot = join(dirname(fileURLToPath(import.meta.url)), '..', 'plugins', 'blueprint');

test('the claude host builds the same arguments as before', () => {
  const host = hostFor('claude', { pluginRoot });
  const call = resume => host.args({ prompt: 'x', settings: host.feature, resume, worktree: '/w', extraAllowed: ['Bash(npm test:*)'] });
  const tail = ['--output-format', 'stream-json', '--verbose', '--model', 'sonnet', '--effort', 'medium',
    '--permission-mode', 'auto', '--permission-prompts', 'none', '--allowedTools', ...ALLOWED, 'Bash(npm test:*)',
    '--disallowedTools', ...DISALLOWED];
  assert.deepEqual(call(null), ['-p', 'x', ...tail]);
  assert.deepEqual(call('s1'), ['-p', 'x', '--resume', 's1', ...tail]);
  const goals = host.args({ prompt: host.goalsPrompt(), settings: host.goals, resume: null, worktree: '/w', extraAllowed: [] });
  assert.deepEqual(goals.slice(0, 2), ['-p', '/blueprint:goals mod=otomatik']);
  assert.deepEqual(goals.slice(-3), [...DISALLOWED.slice(-1), 'Bash(git add:*)', 'Bash(git commit:*)']);
});

test('the claude host keeps its names, folder and prompts', () => {
  const host = hostFor('claude', { pluginRoot });
  assert.equal(host.name, 'claude');
  assert.equal(host.label, 'Claude Code');
  assert.equal(host.stateHost, 'claude');
  assert.equal(host.stateDir, '.claude/blueprint');
  assert.equal(host.command, '/blueprint:feature');
  assert.equal(host.buildCommand, '/blueprint:build');
  assert.equal(host.goalsCommand, '/blueprint:goals');
  assert.equal(host.featurePrompt('/blueprint:feature a slug=a mod=otomatik'), '/blueprint:feature a slug=a mod=otomatik');
  assert.equal(host.commitsItself, true);
  assert.equal(host.measureScript, join(pluginRoot, '..', '..', 'scripts', 'measure.mjs'));
  assert.deepEqual(host.feature, { model: 'sonnet', effort: 'medium', reason: 'Feature işi: tek uygulama, orta kapsam' });
});

test('the claude host reads the session and keeps only result and assistant errors', () => {
  const host = hostFor('claude', { pluginRoot });
  assert.deepEqual(host.take('{"type":"system","session_id":"s1"}'), { session: 's1' });
  const result = { type: 'result', is_error: true, result: 'Claude usage limit reached|1766440800', session_id: 's1' };
  assert.deepEqual(host.take(JSON.stringify(result)), { session: 's1', keep: result });
  assert.deepEqual(host.take('{"type":"user","message":{"content":"rate limit"}}'), {});
  assert.deepEqual(host.take('not json'), {});
  assert.equal(host.limit([result], '', new Date()).limited, true);
  assert.equal(host.limit([], 'rate limit', new Date()).limited, false);
  assert.equal(host.modelRejected([result], 'model_not_found'), false);
});

test('an unknown host stops with exit 4', () => {
  assert.throws(() => hostFor('gemini', { pluginRoot }), e => e instanceof Exit && e.code === 4 && /--host claude\|codex/.test(e.message));
});
