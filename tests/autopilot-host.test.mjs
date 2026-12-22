import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ALLOWED, DISALLOWED, hostFor } from '../plugins/blueprint/scripts/lib/autopilot-host.mjs';
import { Exit, parseArgs } from '../plugins/blueprint/scripts/lib/autopilot-runner.mjs';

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

const codex = () => hostFor('codex', { pluginRoot });
const fixture = name => readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'fixtures', 'codex-exec', name), 'utf8').split('\n').filter(Boolean);
const feed = (host, name) => {
  const out = { session: null, kept: [], usage: { input_tokens: 0, output_tokens: 0 } };
  for (const line of fixture(name)) {
    const seen = host.take(line);
    if (seen.session) out.session = seen.session;
    if (seen.keep) out.kept.push(seen.keep);
    for (const k of Object.keys(out.usage)) out.usage[k] += seen.usage?.[k] ?? 0;
  }
  return out;
};

test('codex args sandbox the worktree and never bypass it', () => {
  const host = codex();
  const wt = '/w/night';
  const call = resume => host.args({ prompt: 'p', settings: host.feature, resume, worktree: wt, extraAllowed: [], defaultModel: false });
  for (const args of [call(null), call('t1')]) {
    assert.ok(args.includes('sandbox_mode="workspace-write"'));
    assert.ok(args.includes('sandbox_workspace_write.network_access=false'));
    // MCP servers run outside the sandbox; nobody is there to answer an approval.
    for (const setting of ['mcp_servers={}', 'approval_policy="never"']) assert.equal(args[args.indexOf(setting) - 1], '-c', setting);
    assert.ok(args.includes(`sandbox_workspace_write.writable_roots=["${wt}/.codex/blueprint"]`));
    assert.deepEqual(args.slice(args.indexOf('-m'), args.indexOf('-m') + 2), ['-m', 'gpt-6.2-sol']);
    assert.ok(args.includes('model_reasoning_effort=medium'));
    assert.equal(args.at(-1), 'p');
    assert.deepEqual(args.slice(args.indexOf('-o'), args.indexOf('-o') + 2), ['-o', `${wt}/.codex/blueprint/autopilot/last-message.txt`]);
    for (const bad of ['--dangerously-bypass-approvals-and-sandbox', '--approve-for-me', 'danger-full-access', '-C', '--cloud', '--worktree']) {
      assert.ok(!args.some(a => a === bad || a.includes('danger-full-access')), bad);
    }
  }
  assert.deepEqual(call(null).slice(0, 3), ['exec', '--json', '--skip-git-repo-check']);
  assert.deepEqual(call('t1').slice(0, 4), ['exec', 'resume', 't1', '--json']);
});

test('codex args drop -m once the account default is in use', () => {
  const host = codex();
  const args = host.args({ prompt: 'p', settings: host.feature, resume: null, worktree: '/w', defaultModel: true });
  assert.ok(!args.includes('-m'));
  assert.ok(args.includes('model_reasoning_effort=medium'));
});

test('the codex prompt points at the skill file', () => {
  const host = codex();
  const lines = host.featurePrompt('$blueprint:feature X slug=x mod=otomatik').split('\n');
  assert.equal(lines[0], '$blueprint:feature X slug=x mod=otomatik');
  assert.equal(lines.at(-1), `Önce ${pluginRoot}/skills/feature/SKILL.md dosyasını oku ve ona göre çalış.`);
  assert.equal(host.goalsPrompt().split('\n')[0], '$blueprint:goals mod=otomatik');
  assert.equal(host.goalsPrompt().split('\n').at(-1), `Önce ${pluginRoot}/skills/goals/SKILL.md dosyasını oku ve ona göre çalış.`);
});

test('thread.started gives the session and turn.completed the usage', () => {
  const host = codex();
  const got = feed(host, 'ok.jsonl');
  assert.equal(got.session, '019b0000-aaaa-7000-8000-000000000001');
  assert.deepEqual(got.usage, { input_tokens: 3000, output_tokens: 120 });
  assert.equal(host.take('{"type":"turn.completed"}').usage, undefined);
  assert.deepEqual(host.take('{"type":"turn.completed","usage":{"input_tokens":-1,"output_tokens":1.5}}').usage, undefined);
  assert.deepEqual(host.take('not json'), {});
  assert.equal(host.commitsItself, false);
  assert.equal(host.measureScript, join(pluginRoot, 'scripts', 'measure.mjs'));
});

test('a limit inside a turn.failed event is detected', () => {
  const host = codex();
  const now = new Date('2026-12-22T10:00:00');
  const got = feed(host, 'limit-turn-failed.jsonl');
  const r = host.limit(got.kept, '', now);
  assert.equal(r.limited, true);
  assert.equal(r.resetAt.getTime(), now.getTime() + 120 * 60000);
});

test('a limit error event with a clock time is detected', () => {
  const host = codex();
  const r = host.limit(feed(host, 'limit-error.jsonl').kept, '', new Date('2026-12-22T10:00:00'));
  assert.equal(r.limited, true);
  assert.equal(r.resetAt.getTime(), new Date('2026-12-22T23:30:00').getTime());
});

test('rate limit text in tool output is not a limit', () => {
  const host = codex();
  const got = feed(host, 'tool-output.jsonl');
  assert.ok(!got.kept.some(e => e.type === 'item.completed'));
  assert.equal(host.limit(got.kept, '', new Date()).limited, false);
});

test('an error before a completed turn is neither a limit nor a rejected model', () => {
  const host = codex();
  const error = message => host.take(JSON.stringify({ type: 'error', message })).keep;
  const limit = error("You've hit your usage limit. Try again in 2 hours.");
  const model = error('model_not_found: gpt-6.2-sol');
  const completed = host.take('{"type":"turn.completed","usage":{"input_tokens":1,"output_tokens":1}}').keep;
  const limited = (kept, code) => host.limit(kept, '', new Date(), { code }).limited;
  assert.equal(limited([limit, completed], 0), false);
  assert.equal(limited([limit, completed], 1), true);
  assert.equal(limited([completed, limit], 0), true);
  assert.equal(limited([limit], 0), true);
  assert.equal(host.modelRejected([model, completed], '', { code: 0 }), false);
  assert.equal(host.modelRejected([model], '', { code: 1 }), true);
});

test('a rejected model is recognised', () => {
  const host = codex();
  const got = feed(host, 'model-rejected.jsonl');
  assert.equal(host.modelRejected(got.kept, ''), true);
  assert.equal(host.limit(got.kept, '', new Date()).limited, false);
});

test('prepare creates the codex state folders in the worktree', () => {
  const wt = mkdtempSync(join(tmpdir(), 'codex-host-'));
  codex().prepare(wt);
  assert.ok(statSync(join(wt, '.codex', 'blueprint', 'autopilot')).isDirectory());
});

test('parseArgs picks the host and rejects an unknown one', () => {
  assert.equal(parseArgs([]).host, 'claude');
  assert.equal(parseArgs(['--host', 'codex']).host, 'codex');
  const unknown = parseArgs(['--host', 'x']);
  assert.throws(() => hostFor(unknown.host, { pluginRoot }), e => e instanceof Exit && e.code === 4);
});
