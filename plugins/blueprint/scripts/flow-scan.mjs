#!/usr/bin/env node
// Zero-token checks for Blueprint Flow Review. Reads only the given files; never writes or uses the network.
import { readFileSync } from 'node:fs';
import { extname, join } from 'node:path';
import { isMain } from './lib/state.mjs';

const supported = new Set(['.js', '.jsx', '.ts', '.tsx', '.mjs', '.cjs', '.css', '.scss']);
const hex = '#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3,4})';
const fn = '(?:rgba?|hsla?)\\([^)]*\\)';
// A colour only where a value starts (after a quote, "(", ":" or ","), never in links, ids, selectors or private fields.
const colorPattern = new RegExp(`(?<=['"\`(]|[:,]\\s*)(?<!(?:href|to|id)=["'])(?:${hex}(?![\\w-])|${fn})`, 'g');
const tokenPattern = new RegExp(`[\\p{L}\\w.-]+\\s*=\\s*(${hex}\\b|${fn}|-?\\d+(?:\\.\\d+)?(?:px|rem|em)?(?![\\w%]))`, 'gu');
// Only spacing and radius lines of design-notes define the spacing scale.
const spacingLine = /boşluk|köşe|kenar|spacing|space|radius|gap/i;
const sizePattern = /\b((?:margin|padding|gap|border-radius|borderRadius)[\w-]*)\s*:\s*['"]?(-?\d+(?:\.\d+)?)(px|rem|em)?(?![\w%.])/g;
const comment = /^\s*(?:\/\/|\/\*|\*)/;
const emptyCatch = /catch\s*(?:\([^)]*\))?\s*\{\s*\}/g;
const iconButton = /<(button|Pressable|TouchableOpacity|IconButton)\b([^>]*)>\s*<(?:svg|[A-Z]\w*Icon)\b/g;
const labelled = /\b(?:aria-label|accessibilityLabel|title)\s*=/;
const LIMIT = 60;

function normalizeColor(value) {
  const v = value.toLowerCase().replace(/\s+/g, ' ').trim();
  if (/^#[0-9a-f]{3,4}$/.test(v)) return '#' + [...v.slice(1)].map(c => c + c).join('');
  const rgb = v.match(/^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)\s*(?:[,/]\s*(1|1\.0+|100%))?\s*\)$/);
  if (rgb && rgb.slice(1, 4).every(n => Number(n) <= 255)) {
    return '#' + rgb.slice(1, 4).map(n => Number(n).toString(16).padStart(2, '0')).join('');
  }
  return v.replace(/\s+/g, '');
}

// Sizes keep their unit; px and unitless are the same.
const sizeKey = (n, unit = '') => `${Number(n)}${unit === 'px' ? '' : unit}`;
const unitOf = key => key.replace(/^-?[\d.]+/, '');

export function parseTokens(notes) {
  const colors = new Set();
  const sizes = new Set();
  for (const line of String(notes).split('\n')) {
    for (const [, value] of line.matchAll(tokenPattern)) {
      if (value.startsWith('#') || /^(?:rgb|hsl)/i.test(value)) colors.add(normalizeColor(value));
      else if (spacingLine.test(line)) {
        const [, n, unit] = value.match(/^(-?[\d.]+)(px|rem|em)?$/);
        sizes.add(sizeKey(n, unit));
      }
    }
  }
  return { colors, sizes };
}

const lineAt = (text, index) => text.slice(0, index).split('\n').length;

function scanText(file, text, { colors, sizes }) {
  const found = [];
  const add = (rule, line, value) => found.push({ rule, file, line, value });
  const units = new Set([...sizes].map(unitOf));
  text.split('\n').forEach((source, i) => {
    const line = i + 1;
    const code = !comment.test(source);
    if (code && colors.size) {
      for (const [value] of source.matchAll(colorPattern)) {
        if (!/var\(|\$\{/.test(value) && !colors.has(normalizeColor(value))) add('renk', line, value);
      }
    }
    // Only units the design system defines are judged; others (em, %, vh) are left alone.
    for (const [, prop, n, unit = ''] of code ? source.matchAll(sizePattern) : []) {
      const key = sizeKey(n, unit);
      if (Number(n) !== 0 && units.has(unitOf(key)) && !sizes.has(key)) add('boşluk', line, `${prop}: ${n}${unit}`);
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
