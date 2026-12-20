#!/usr/bin/env node
// Zero-token checks for Blueprint Flow Review. Reads only the given files; never writes or uses the network.
import { readFileSync } from 'node:fs';
import { extname, join } from 'node:path';
import { isMain } from './lib/state.mjs';

const supported = new Set(['.js', '.jsx', '.ts', '.tsx', '.mjs', '.cjs', '.css', '.scss']);
const hex = '#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3,4})\\b';
const fn = '(?:rgba?|hsla?)\\([^)]*\\)';
const colorPattern = new RegExp(`${hex}|${fn}`, 'g');
const tokenPattern = new RegExp(`[\\p{L}\\w.-]+\\s*=\\s*(${hex}|${fn}|-?\\d+(?:\\.\\d+)?(?:px)?\\b)`, 'gu');
const sizePattern = /\b((?:margin|padding|gap|border-radius|borderRadius)[\w-]*)\s*:\s*['"]?(-?\d+(?:\.\d+)?)(px)?/g;
const emptyCatch = /catch\s*(?:\([^)]*\))?\s*\{\s*\}/g;
const iconButton = /<(button|Pressable|TouchableOpacity|IconButton)\b([^>]*)>\s*<(?:svg|[A-Z]\w*Icon)\b/g;
const labelled = /\b(?:aria-label|accessibilityLabel|title)\s*=/;
const LIMIT = 60;

function normalizeColor(value) {
  const v = value.toLowerCase().replace(/\s+/g, '');
  if (/^#[0-9a-f]{3,4}$/.test(v)) return '#' + [...v.slice(1)].map(c => c + c).join('');
  return v;
}

export function parseTokens(notes) {
  const colors = new Set();
  const sizes = new Set();
  for (const [, value] of String(notes).matchAll(tokenPattern)) {
    if (value.startsWith('#') || /^(?:rgb|hsl)/i.test(value)) colors.add(normalizeColor(value));
    else sizes.add(Number.parseFloat(value));
  }
  return { colors, sizes };
}

const lineAt = (text, index) => text.slice(0, index).split('\n').length;

function scanText(file, text, { colors, sizes }) {
  const found = [];
  const add = (rule, line, value) => found.push({ rule, file, line, value });
  text.split('\n').forEach((source, i) => {
    const line = i + 1;
    if (colors.size) {
      for (const [value] of source.matchAll(colorPattern)) if (!colors.has(normalizeColor(value))) add('renk', line, value);
    }
    if (sizes.size) {
      for (const [, prop, n, px = ''] of source.matchAll(sizePattern)) {
        if (Number(n) !== 0 && !sizes.has(Number(n))) add('boşluk', line, `${prop}: ${n}${px}`);
      }
    }
    if (source.includes('console.log(')) add('console', line, 'console.log');
    const todo = source.match(/\b(TODO|FIXME)\b/);
    if (todo) add('todo', line, todo[1]);
  });
  for (const m of text.matchAll(emptyCatch)) add('boş-catch', lineAt(text, m.index), 'catch');
  for (const m of text.matchAll(iconButton)) if (!labelled.test(m[2])) add('etiket', lineAt(text, m.index), m[1]);
  return found.sort((a, b) => a.line - b.line);
}

export function scanFiles(root, files, notes) {
  const tokens = parseTokens(notes);
  const result = { findings: [], skipped: [], notes: [] };
  if (!tokens.colors.size) result.notes.push('token bulunamadı, renk kontrolü atlandı');
  if (!tokens.sizes.size) result.notes.push('token bulunamadı, boşluk kontrolü atlandı');
  for (const file of files) {
    if (!supported.has(extname(file).toLowerCase())) {
      result.skipped.push(file);
      continue;
    }
    let text;
    try { text = readFileSync(join(root, file), 'utf8'); } catch {
      result.skipped.push(file);
      result.notes.push(`okunamadı: ${file}`);
      continue;
    }
    result.findings.push(...scanText(file, text, tokens));
  }
  return result;
}

export function main(args) {
  const files = [];
  const options = new Map();
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--root' || args[i] === '--notes') {
      if (!args[i + 1] || options.has(args[i])) throw new Error('Usage: flow-scan.mjs --root <dir> --notes <design-notes.md> <file>...');
      options.set(args[i], args[++i]);
    } else files.push(args[i]);
  }
  if (!options.has('--notes') || !files.length) {
    throw new Error('Usage: flow-scan.mjs --root <dir> --notes <design-notes.md> <file>...');
  }
  const { findings, skipped, notes } = scanFiles(options.get('--root') ?? '.', files, readFileSync(options.get('--notes'), 'utf8'));
  const lines = findings.slice(0, LIMIT).map(f => `${f.rule} · ${f.file}:${f.line} · ${f.value}`);
  if (findings.length > LIMIT) lines.push(`+${findings.length - LIMIT} daha`);
  lines.push(...skipped.map(file => `atlandı: ${file}`), ...notes);
  return lines.join('\n');
}

if (isMain(import.meta.url)) {
  try {
    process.stdout.write(main(process.argv.slice(2)) + '\n');
  } catch (error) {
    process.stderr.write(error.message + '\n');
    process.exit(1);
  }
}
