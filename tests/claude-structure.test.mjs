import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { join, dirname, basename } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const json = (p) => JSON.parse(readFileSync(join(root, p), 'utf8'));
const mdIn = (dir) => existsSync(join(root, dir))
  ? readdirSync(join(root, dir)).filter((f) => f.endsWith('.md')).map((f) => join(dir, f))
  : [];
const frontmatter = (text) => {
  const m = text.match(/^---\n([\s\S]*?)\n---/);
  return m ? m[1] : null;
};
const field = (fm, key) => {
  const m = fm.match(new RegExp(`^${key}:\\s*(.+)$`, 'm'));
  return m ? m[1].trim() : null;
};

test('plugin.json describes the blueprint plugin', () => {
  const p = json('.claude-plugin/plugin.json');
  assert.equal(p.name, 'blueprint');
  assert.ok(p.version);
  assert.ok(p.description);
});

test('marketplace.json offers blueprint from the repo root', () => {
  const m = json('.claude-plugin/marketplace.json');
  assert.equal(m.name, 'blueprint');
  assert.equal(m.plugins[0].name, 'blueprint');
  assert.equal(m.plugins[0].source, './');
});

test('hooks.json has a hooks object', () => {
  const h = json('hooks/hooks.json');
  assert.equal(typeof h.hooks, 'object');
});

test('commands have a description in frontmatter', () => {
  for (const f of mdIn('commands')) {
    const fm = frontmatter(readFileSync(join(root, f), 'utf8'));
    assert.ok(fm, `${f} has no frontmatter`);
    assert.ok(field(fm, 'description'), `${f} has no description`);
  }
});

test('agents have name, description and a haiku/sonnet model', () => {
  for (const f of mdIn('agents')) {
    const fm = frontmatter(readFileSync(join(root, f), 'utf8'));
    assert.ok(fm, `${f} has no frontmatter`);
    assert.equal(field(fm, 'name'), basename(f, '.md'));
    assert.ok(field(fm, 'description'), `${f} has no description`);
    assert.ok(['haiku', 'sonnet'].includes(field(fm, 'model')), `${f} model`);
  }
});

test('every ${CLAUDE_PLUGIN_ROOT} path referenced exists', () => {
  const files = [...mdIn('commands'), ...mdIn('agents'), 'hooks/hooks.json'];
  for (const f of files) {
    const text = readFileSync(join(root, f), 'utf8');
    for (const m of text.matchAll(/\$\{CLAUDE_PLUGIN_ROOT\}\/([\w./-]+)/g)) {
      const p = join(root, m[1]);
      assert.ok(existsSync(p) && statSync(p).isFile(), `${f} references missing ${m[1]}`);
    }
  }
});

test('templates exist', () => {
  for (const t of ['profile.md', 'design-notes.md', 'card.md', 'codex-prompt.md', 'agent-report.md', 'result.example.json']) {
    assert.ok(existsSync(join(root, 'templates', t)), `templates/${t} missing`);
  }
});

test('card template ends with the open-question gate', () => {
  const text = readFileSync(join(root, 'templates/card.md'), 'utf8').trim();
  assert.match(text.split('\n').at(-1), /^AÇIK SORU: /);
});

test('result example has exactly the metrics schema keys', () => {
  const r = json('templates/result.example.json');
  assert.deepEqual(Object.keys(r).sort(), ['agent_attempts', 'expected_red', 'card_rejected', 'date', 'design_rounds', 'mode', 'models', 'outcome', 'questions',
    'retries', 'size', 'slug', 'test_failures', 'title', 'writers'].sort());
  assert.deepEqual(Object.keys(r.writers).sort(), ['backend', 'frontend']);
  assert.deepEqual(Object.keys(r.retries).sort(), ['backend', 'frontend']);
  assert.deepEqual(Object.keys(r.test_failures).sort(), ['backend', 'frontend']);
});

test('codex prompt template has all placeholders', () => {
  const text = readFileSync(join(root, 'templates/codex-prompt.md'), 'utf8');
  for (const p of ['{{ROLE}}', '{{CARD}}', '{{PROFILE_RULES}}', '{{MOCK_DESCRIPTION}}', '{{REPO_DIR}}', '{{BACKEND_READY}}']) {
    assert.ok(text.includes(p), `missing ${p}`);
  }
});

test('both hosts share one policy and Claude commands set native per-turn defaults', () => {
  const read = file => readFileSync(join(root, file), 'utf8');
  const defaults = { build: ['sonnet', 'medium'], discover: ['haiku', 'low'], feature: ['sonnet', 'medium'],
    'feature-review': ['sonnet', 'medium'], 'flow-review': ['haiku', 'low'], goals: ['sonnet', 'low'] };
  for (const [name, [model, effort]] of Object.entries(defaults)) {
    const command = read('commands/' + name + '.md');
    assert.match(command, /plugins\/blueprint\/workflow\.md/);
    assert.equal(field(frontmatter(command), 'model'), model);
    assert.equal(field(frontmatter(command), 'effort'), effort);
    assert.doesNotMatch(command, /three times in parallel|[Dd]ispatch `blueprint:|do not explore/);
    const gate = command.match(/## Required model and effort check\n\n([\s\S]+?)(?=\n#)/)?.[1];
    assert.ok(gate, `${name} has no startup model check`);
    assert.match(gate, /before inspecting the project/);
    assert.match(gate, /either setting differs or is unknown/);
    assert.match(gate, /offer automatic switching/);
    assert.doesNotMatch(gate, /switch manually/);
  }
  const policy = read('plugins/blueprint/workflow.md');
  for (const family of ['Haiku','Sonnet','Opus','Astra']) assert.ok(policy.includes(family));
  assert.match(policy, /Make the choice visible/);
  assert.match(policy, /Model recommendation:/);
  assert.match(policy, /task-specific reason/);
  assert.match(policy, /per-turn defaults/);
  assert.match(policy, /Wait for the user's answer before continuing/);
  const handoff = policy.match(/### Codex model for a Claude Code handoff\n\n([\s\S]+?)(?=\n#|\nCheck the host)/)?.[1];
  assert.ok(handoff, 'missing Codex handoff model recommendation');
  for (const rule of [/Codex model recommendation:/, /task-specific reason/, /never applied silently/,
    /wait for the answer/, /BLUEPRINT_CODEX_EFFORT/, /`--model` and `--effort`/]) assert.match(handoff, rule);
  assert.match(read('commands/feature.md'), /Codex handoff recommendation/);
  assert.match(read('commands/feature-review.md'), /--since/);
  assert.match(read('commands/discover.md'), /record-ideas/);
  assert.match(read('commands/discover.md'), /blueprint:market-scout/);
  assert.match(read('agents/market-scout.md'), /^tools: WebSearch$/m);
  assert.match(read('commands/feature.md'), /agent_attempts/);
  const flow = read('commands/flow-review.md');
  for (const term of [/record-flow/, /flow-scan\.mjs/, /blueprint:flow-walker/, /gez/]) assert.match(flow, term);
  for (const file of ['commands/flow-review.md', 'agents/flow-walker.md']) assert.doesNotMatch(read(file), /final irreversible/);
  assert.match(read('agents/flow-walker.md'), /local address/);
  const walker = frontmatter(read('agents/flow-walker.md'));
  assert.equal(field(walker, 'model'), 'sonnet');
  assert.equal(field(walker, 'tools'), null);
  const denied = field(walker, 'disallowedTools') ?? '';
  for (const tool of ['Bash', 'Edit', 'Write', 'NotebookEdit']) assert.ok(denied.split(/,\s*/).includes(tool), tool);
  for (const agent of mdIn('agents')) assert.doesNotMatch(read(agent), /run-codex|Codex first/);
});

test('flow review has a scenario test mode and the walker compares expected results', () => {
  const read = file => readFileSync(join(root, file), 'utf8');
  const flow = read('commands/flow-review.md');
  for (const term of ['test', 'scenario.json', 'akış=', 'irreversible', 'never', 'file_hashes', 'scenario_results', 'parent_flow',
    'Sonnet', 'Yerel veritabanında test kaydı kalacak.', '[akış=<slug>] [gez] [test] [tam]']) assert.ok(flow.includes(term), term);
  assert.match(flow, /`ogun`\)\. Name this run `<YYYY-MM-DD>-<8 random hex>`/);
  const walker = read('agents/flow-walker.md');
  for (const term of ['geçti | kaldı', 'atlandı', '12 lines', 'uyumlu | farklı', '10 lines']) assert.ok(walker.includes(term), term);
  assert.match(walker, /`never` steps are never pressed/i);
});

test('the goals command lists, hands off in new chats and records its run', () => {
  const read = file => readFileSync(join(root, file), 'utf8');
  const goals = read('commands/goals.md');
  for (const term of ['record-goals', 'goal-scan.mjs', 'goal-status.mjs', 'mcp__ccd_session__start_session', 'akış=', '/blueprint:flow-review',
    'test', '/blueprint:feature', 'Evet, yeni sohbetlerde başlat', 'alt akışlar', 'Koddan çıkar', 'Doküman var', 'list.json', 'goals.jsonl']) {
    assert.ok(goals.includes(term), term);
  }
  assert.doesNotMatch(goals, /metrics\.jsonl|ideas\.jsonl|flows\.jsonl/);
  assert.match(read('plugins/blueprint/workflow.md'), /Goals/);
  assert.match(read('README.md'), /\/blueprint:goals/);
});

test('autopilot command runs the dry run and never starts the runner itself', () => {
  const c = readFileSync(join(root, 'commands/autopilot.md'), 'utf8');
  assert.equal(field(frontmatter(c), 'model'), 'haiku');
  assert.equal(field(frontmatter(c), 'effort'), 'low');
  assert.match(c, /autopilot\.mjs.*--dry-run/);
  assert.match(c, /never start the runner/i);
  assert.doesNotMatch(c, /offer automatic switching/);
  assert.match(c, /never ask about them or wait/);
});

test('feature and goals define an automatic mode without questions or pushes', () => {
  const read = file => readFileSync(join(root, file), 'utf8');
  const f = read('commands/feature.md');
  assert.match(f, /## Automatic mode \(mod=otomatik\)/);
  for (const term of ['Varsayımlar', 'stop_reason', 'assumptions', 'unverified', 'slug=<slug>', 'except in automatic mode']) assert.ok(f.includes(term), term);
  assert.match(f, /never push|no push/i);
  assert.match(f, /never call `AskUserQuestion`/i);
  assert.ok(f.includes('onay gerekiyor: '));
  assert.ok(f.includes('`testler geçmedi: `'));
  assert.ok(f.includes('Run plain `git` in the current directory; do not use `git -C`.'));
  assert.match(f, /Do not edit `design-notes\.md`/);
  assert.match(read('plugins/blueprint/workflow.md'), /Goals refresh on Sonnet \/ low/);
  assert.match(read('README.md'), /Goals güncellemesi Sonnet\/low/);
  assert.match(f, /`failed` \(array of the done criteria whose check ran and did not pass\)/);
  assert.match(f, /merges only a `done` result whose `failed` and `unverified` are both empty/);
  const g = read('commands/goals.md');
  const auto = g.slice(g.indexOf('## Automatic mode'));
  assert.match(auto, /never offer a switch, never wait/);
  assert.match(auto, /never call `start_session`/);
  assert.match(auto, /document source, apply changes without asking/);
  assert.match(read('templates/card.md'), /## Varsayımlar/);
});

test('every script a command runs exists in the plugin', () => {
  const missing = mdIn('commands').flatMap((f) =>
    [...readFileSync(join(root, f), 'utf8').matchAll(/(?:<PLUGIN_ROOT>|\$\{CLAUDE_PLUGIN_ROOT\})\/([\w./-]+\.mjs)/g)]
      .filter(([, path]) => !existsSync(join(root, path))).map(([, path]) => `${f}: ${path}`));
  assert.deepEqual(missing, []);
});
