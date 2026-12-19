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
