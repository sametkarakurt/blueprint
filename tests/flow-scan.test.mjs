import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parseTokens, scanFiles } from '../plugins/blueprint/scripts/flow-scan.mjs';

const fx = fileURLToPath(new URL('./fixtures/flow-scan/', import.meta.url));
const script = fileURLToPath(new URL('../plugins/blueprint/scripts/flow-scan.mjs', import.meta.url));
const notes = name => readFileSync(join(fx, name), 'utf8');

test('design tokens are read from name = value pairs and normalised', () => {
  const { colors, sizes } = parseTokens(notes('notes-tokens.md'));
  assert.ok(colors.has('#2e7d32'));
  assert.ok(colors.has('#ffffff'));
  assert.deepEqual([...sizes].sort(), ['16', '4', '8']);
});

test('each rule reports its line and token values never hit', () => {
  const { findings, skipped } = scanFiles(fx, ['Screen.tsx'], notes('notes-tokens.md'));
  assert.deepEqual(skipped, []);
  const lines = Object.fromEntries(findings.map(f => [f.rule, f.line]));
  assert.deepEqual(lines, { 'boş-catch': 4, console: 5, todo: 6, renk: 8, 'boşluk': 9, etiket: 11 });
  assert.equal(findings.length, 6);
  assert.equal(findings.find(f => f.rule === 'renk').value, '#ff0000');
  assert.equal(findings.find(f => f.rule === 'boşluk').value, 'marginTop: 13');
  assert.ok(findings.every(f => f.file === 'Screen.tsx'));
});

test('free-text design notes skip the token rules instead of guessing', () => {
  const result = scanFiles(fx, ['Screen.tsx'], notes('notes-free.md'));
  assert.equal(result.findings.some(f => f.rule === 'renk' || f.rule === 'boşluk'), false);
  assert.ok(result.notes.includes('token bulunamadı, renk kontrolü atlandı'));
  assert.ok(result.notes.includes('token bulunamadı, boşluk kontrolü atlandı'));
});

test('unsupported files are skipped, not scanned', () => {
  const result = scanFiles(fx, ['Screen.swift', 'Screen.tsx'], notes('notes-tokens.md'));
  assert.deepEqual(result.skipped, ['Screen.swift']);
  assert.equal(result.findings.length, 6);
});

test('the CLI caps findings at 60 lines and rejects missing notes', () => {
  const dir = mkdtempSync(join(tmpdir(), 'flow-scan-'));
  writeFileSync(join(dir, 'Big.ts'), Array.from({ length: 70 }, () => "console.log('x');").join('\n'));
  const run = (...args) => spawnSync(process.execPath, [script, ...args], { encoding: 'utf8' });
  const ok = run('--root', dir, '--notes', join(fx, 'notes-free.md'), 'Big.ts');
  assert.equal(ok.status, 0);
  const out = ok.stdout.trim().split('\n');
  assert.equal(out.filter(line => line.startsWith('console · ')).length, 60);
  assert.ok(out.includes('+10 daha'));
  assert.equal(run('--root', dir, 'Big.ts').status, 1);
});

test('only spacing and radius lines give size tokens, with their units', () => {
  const { sizes } = parseTokens(notes('notes-mixed.md'));
  assert.deepEqual([...sizes].sort(), ['12', '1rem', '4', '8']);
});

test('realistic code without wrong values gives no colour or spacing hits', () => {
  const { findings } = scanFiles(fx, ['Realistic.tsx', 'styles.css'], notes('notes-mixed.md'));
  const hits = findings.filter(f => f.rule === 'renk' || f.rule === 'boşluk').map(f => `${f.rule}:${f.line}:${f.value}`);
  assert.deepEqual(hits.sort(), ['boşluk:6:margin: 24', 'renk:6:#ABCDEF']);
});
