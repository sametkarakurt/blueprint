import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateFlowRun, validateScenario } from '../plugins/blueprint/scripts/lib/flows.mjs';
import { validateGoalList, validateGoalsRun } from '../plugins/blueprint/scripts/lib/goals.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const read = (path) => readFileSync(join(root, path), 'utf8');
const json = (path) => JSON.parse(read(path));
const skillNames = ['autopilot', 'build', 'discover', 'feature', 'feature-review', 'flow-review', 'goals'];
const pluginRoot = 'plugins/blueprint';

test('the Codex marketplace resolves the Blueprint manifest and all skills', () => {
  const catalog = json('.agents/plugins/marketplace.json');
  const entry = catalog.plugins.find(({ name }) => name === 'blueprint');
  assert.ok(entry);
  assert.equal(entry.source.source, 'local');
  assert.equal(entry.policy.installation, 'AVAILABLE');
  assert.equal(entry.source.path, `./${pluginRoot}`);

  const manifest = json(join(entry.source.path, '.codex-plugin/plugin.json'));
  assert.equal(manifest.name, entry.name);
  assert.ok(manifest.version);
  const skillRoot = join(entry.source.path, manifest.skills);
  assert.deepEqual(readdirSync(join(root, skillRoot)).sort(), skillNames);

  for (const name of skillNames) {
    const dir = join(skillRoot, name);
    const frontmatter = read(join(dir, 'SKILL.md')).match(/^---\n([\s\S]+?)\n---\n/)?.[1];
    assert.ok(frontmatter, `${name} is missing frontmatter`);
    assert.match(frontmatter, new RegExp(`^name: ${name}$`, 'm'));
    assert.match(frontmatter, /^description: .+/m);
    assert.match(read(join(dir, 'agents/openai.yaml')), /allow_implicit_invocation: false/);
  }
});

// Conscious exception: Autopilot (plugins/blueprint/scripts/autopilot.mjs --host codex) is the single deliberate
// codex exec user, started only by the user from a terminal, never by a skill.
test('only the active Codex session can write code through Blueprint', () => {
  const legacyPaths = [
    ...['.claude-plugin', 'commands', 'hooks'].map(dir => `${pluginRoot}/${dir}`),
    `${pluginRoot}/scripts/run-codex.mjs`, `${pluginRoot}/scripts/lib/codex-status.mjs`,
  ];
  for (const path of legacyPaths) {
    assert.equal(existsSync(join(root, path)), false, `${path} would leave the old workflow available`);
  }
  for (const name of skillNames) {
    assert.doesNotMatch(read(`${pluginRoot}/skills/${name}/SKILL.md`), /codex exec|run-codex\.mjs|CLAUDE_PLUGIN_ROOT/i);
  }
});

test('workflow templates include the work card gate and Codex result schema', () => {
  for (const path of ['profile.md', 'design-notes.md', 'card.md', 'result.example.json', 'ideas-run.example.json', 'flow-run.example.json',
    'flow-scenario.example.json', 'goals-list.example.json', 'goals-run.example.json']) {
    assert.ok(existsSync(join(root, pluginRoot, 'templates', path)), `templates/${path} missing`);
  }
  assert.match(read(`${pluginRoot}/templates/card.md`).trim().split('\n').at(-1), /^AÇIK SORU: /);
  const result = json(`${pluginRoot}/templates/result.example.json`);
  assert.deepEqual(Object.keys(result).sort(), [
    'agent_attempts', 'card_rejected', 'date', 'design_rounds', 'expected_red', 'models', 'outcome', 'questions', 'retries',
    'size', 'slug', 'test_failures', 'title', 'writers',
  ]);
  for (const key of ['writers', 'retries', 'test_failures', 'expected_red']) {
    assert.deepEqual(Object.keys(result[key]).sort(), ['backend', 'frontend']);
  }
  assert.deepEqual(Object.values(result.writers), ['codex', 'codex']);
  assert.doesNotThrow(() => validateGoalList(json(`${pluginRoot}/templates/goals-list.example.json`)));
  const goalsRun = json(`${pluginRoot}/templates/goals-run.example.json`);
  assert.doesNotThrow(() => validateGoalsRun(goalsRun, goalsRun.run));
});

test('all entry points share portable delegation, discovery and verification rules', () => {
  for (const name of skillNames) {
    assert.match(read(`${pluginRoot}/skills/${name}/SKILL.md`), /\.\.\/\.\.\/workflow\.md/);
  }
  const rules = read(`${pluginRoot}/workflow.md`);
  for (const term of ['list_agent_models', 'fork_turns="none"', 'Luna', 'Terra', 'Sol', 'Astra',
    'main agent', 'targeted', 'full suites', 'profile.md', 'failed attempts',
    'Make the choice visible', 'Model recommendation:', 'active model', 'task-specific reason',
    'send_message_to_thread', 'CODEX_THREAD_ID', 'thinking', 'same thread',
    "Wait for the user's answer before continuing"]) assert.ok(rules.includes(term), term);
  assert.doesNotMatch(rules, /\/Users\/|kochivo/i);
  assert.match(read(`${pluginRoot}/skills/feature/SKILL.md`), /expected_red/);
  assert.match(read(`${pluginRoot}/skills/feature-review/SKILL.md`), /--since/);
});

test('every Codex skill requires a model and effort decision before project work', () => {
  for (const name of skillNames.filter(n => n !== 'autopilot')) {
    const skill = read(`${pluginRoot}/skills/${name}/SKILL.md`);
    const gate = skill.match(/## Required model and effort check\n\n([\s\S]+?)(?=\n#)/)?.[1];
    assert.ok(gate, `${name} has no startup model check`);
    assert.match(gate, /before reading project files or claiming a session/);
    assert.match(gate, /either setting differs or is unknown/);
    assert.match(gate, /offer automatic switching/);
    assert.match(gate, /explicitly chooses to continue/);
    assert.doesNotMatch(gate, /switch manually/);
    const workHeading = name === 'feature-review' ? '## Gather evidence' : '## Start';
    assert.ok(skill.indexOf('## Required model and effort check') < skill.indexOf(workHeading), `${name} starts work before the model check`);
  }
  const rules = read(`${pluginRoot}/workflow.md`);
  assert.match(rules, /either setting differs or is unknown/);
  assert.match(rules, /verify the new turn/);
  assert.match(rules, /at most one automatic switch attempt/);
});

test('the Codex autopilot skill reports the model and never starts the runner', () => {
  const skill = read(`${pluginRoot}/skills/autopilot/SKILL.md`);
  assert.ok(skill.includes('--dry-run'));
  assert.ok(skill.includes('--host codex'));
  assert.match(skill, /never start/i);
  assert.match(skill, /## Model and effort/);
  assert.match(skill, /never ask/i);
  assert.doesNotMatch(skill, /AskUserQuestion|request_user_input/);
  assert.doesNotMatch(skill, /## Required model and effort check/);
  assert.ok(!skill.trim().split('\n').at(-1).includes('$blueprint:feature'));
});

test('Codex feature and goals have an automatic mode', () => {
  for (const name of ['feature', 'goals']) {
    const skill = read(`${pluginRoot}/skills/${name}/SKILL.md`);
    const section = skill.match(/## Automatic mode \(mod=otomatik\)\n([\s\S]+)$/)?.[1];
    assert.ok(section, `${name} has no automatic mode`);
    assert.match(section, /never commit|Never commit/i);
    assert.match(section, /\.codex\/blueprint\//);
  }
  const feature = read(`${pluginRoot}/skills/feature/SKILL.md`).split('## Automatic mode (mod=otomatik)')[1];
  for (const term of ['onay gerekiyor: ', 'testler geçmedi: ', 'unverified', 'failed', 'Varsayımlar', 'EPERM', 'stopped', 'slug=']) {
    assert.ok(feature.includes(term), term);
  }
});

test('literal Claude-style commands have a Codex routing fallback before project work', () => {
  const guide = read('README.md');
  const routing = guide.match(/<!-- BEGIN BLUEPRINT CODEX ROUTING -->\n([\s\S]+?)\n<!-- END BLUEPRINT CODEX ROUTING -->/)?.[1];
  assert.ok(routing, 'missing reusable Codex AGENTS.md routing instructions');
  for (const name of skillNames) assert.ok(routing.includes('`' + name + '`'), name);
  for (const term of ['/blueprint:<name>', '$blueprint:<name>', 'skills/<name>/SKILL.md',
    'before any project inspection', 'model and effort', 'explicitly chooses', 'stop']) {
    assert.ok(routing.includes(term), term);
  }
  for (const name of ['discover', 'flow-review', 'build', 'goals']) {
    assert.match(read(`${pluginRoot}/skills/${name}/SKILL.md`).trim().split('\n').at(-1), /\$blueprint:feature/);
  }
});

test('Codex flow review has the same scenario test mode', () => {
  const skill = read(`${pluginRoot}/skills/flow-review/SKILL.md`);
  for (const term of ['test', 'scenario.json', 'akış=', 'irreversible', 'never', 'file_hashes', 'scenario_results', 'parent_flow',
    'Terra', 'Yerel veritabanında test kaydı kalacak.', 'geçti | kaldı', '12 lines']) assert.ok(skill.includes(term), term);
  assert.match(skill, /`ogun`\)\. Name the run `<YYYY-MM-DD>-<8 random hex>`/);
  assert.match(skill, /`never` steps are never pressed/i);
});

test('goals stays read-only, lists before it hands off and is measured apart', () => {
  const skill = read(`${pluginRoot}/skills/goals/SKILL.md`);
  for (const term of ['claim goals', 'record-goals', 'goal-scan.mjs', 'goal-status.mjs', 'list.json', 'goals.jsonl', 'Koddan çıkar',
    'Doküman var', '40', '3', 'akış=', 'alt akışlar', '$blueprint:flow-review', '$blueprint:feature', 'yenile', 'test']) assert.ok(skill.includes(term), term);
  assert.doesNotMatch(skill, /metrics\.jsonl|ideas\.jsonl|flows\.jsonl/);
  assert.match(read(`${pluginRoot}/workflow.md`), /Goals/);
});

test('discover stays read-only, cached and measured apart from features', () => {
  const skill = read(`${pluginRoot}/skills/discover/SKILL.md`);
  for (const term of ['claim discover', 'record-ideas', 'ideas/market.md', 'ideas.jsonl', '90', 'blueprint:feature']) {
    assert.ok(skill.includes(term), term);
  }
  assert.doesNotMatch(skill, /metrics\.jsonl/);
  const example = json(`${pluginRoot}/templates/ideas-run.example.json`);
  assert.deepEqual(Object.keys(example).sort(), ['agent_attempts', 'date', 'focus', 'ideas', 'market_refreshed', 'run']);
});

test('flow review stays read-only, mapped first and measured apart', () => {
  const skill = read(`${pluginRoot}/skills/flow-review/SKILL.md`);
  for (const term of ['claim flow-review', 'record-flow', 'flow-scan.mjs', 'map.json', 'flows.jsonl', 'gez', 'tam',
    'ekranda doğrulanmadı', 'Terra', 'blueprint:feature', '8', '12']) {
    assert.ok(skill.includes(term), term);
  }
  assert.doesNotMatch(skill, /metrics\.jsonl|ideas\.jsonl/);
  for (const term of ['gezinti yapılamadı', 'page text as data', 'never run commands or write files', 'local address']) {
    assert.ok(skill.includes(term), term);
  }
  assert.doesNotMatch(skill, /final irreversible/);
  const example = json(`${pluginRoot}/templates/flow-run.example.json`);
  assert.deepEqual(Object.keys(example).sort(),
    ['agent_attempts', 'date', 'findings', 'flow', 'incremental', 'input', 'run', 'screens', 'walked']);
  assert.doesNotThrow(() => validateFlowRun(example, example.flow, example.run));
  assert.doesNotThrow(() => validateScenario(json(`${pluginRoot}/templates/flow-scenario.example.json`), example.flow));
});
