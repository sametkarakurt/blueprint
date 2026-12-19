import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const read = (path) => readFileSync(join(root, path), 'utf8');
const json = (path) => JSON.parse(read(path));
const skillNames = ['build', 'feature', 'feature-review'];
const pluginRoot = 'plugins/blueprint';

test('the Codex marketplace resolves the Blueprint manifest and all three skills', () => {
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

test('only the active Codex session can write code through Blueprint', () => {
  const legacyPaths = [
    '.claude-plugin', 'commands', 'hooks',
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
  for (const path of ['profile.md', 'design-notes.md', 'card.md', 'result.example.json']) {
    assert.ok(existsSync(join(root, pluginRoot, 'templates', path)), `templates/${path} missing`);
  }
  assert.match(read(`${pluginRoot}/templates/card.md`).trim().split('\n').at(-1), /^AÇIK SORU: /);
  const result = json(`${pluginRoot}/templates/result.example.json`);
  assert.deepEqual(Object.keys(result).sort(), [
    'card_rejected', 'date', 'design_rounds', 'models', 'outcome', 'questions', 'retries',
    'size', 'slug', 'test_failures', 'title', 'writers',
  ]);
  for (const key of ['writers', 'retries', 'test_failures']) {
    assert.deepEqual(Object.keys(result[key]).sort(), ['backend', 'frontend']);
  }
  assert.deepEqual(Object.values(result.writers), ['codex', 'codex']);
});
