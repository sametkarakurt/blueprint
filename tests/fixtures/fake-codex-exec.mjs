#!/usr/bin/env node
// Fake `codex exec --json` / `codex exec resume <id> --json` for Autopilot tests. Appends its arguments to
// FAKE_MARKER (one line per call, newlines inside an argument written as \n).
// FAKE_MODE is a comma list, one mode per call:
//   ok | unverified | stopped | risky | limit | model-rejected | crash | hang | goals.
// No mode runs git add or git commit: the box blocks git writes, the runner commits.
// The call counter lives in FAKE_MARKER.n; FAKE_MARKER.sessions maps thread ids to slugs so a
// resumed call (whose prompt carries no slug) still knows its job.
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

const args = process.argv.slice(2);
const marker = process.env.FAKE_MARKER;
if (marker) appendFileSync(marker, args.map(a => a.replace(/\n/g, '\\n')).join(' ') + '\n');
const counter = marker ? `${marker}.n` : null;
const n = counter && existsSync(counter) ? Number(readFileSync(counter, 'utf8')) : 0;
if (counter) writeFileSync(counter, String(n + 1));
const mode = (process.env.FAKE_MODE ?? '').split(',')[n] ?? 'none';

const cwd = process.cwd();
const box = join(cwd, '.codex', 'blueprint');
const roots = args.find(a => a.startsWith('sandbox_workspace_write.writable_roots='));
let writable = null;
try { writable = JSON.parse(roots.slice(roots.indexOf('=') + 1)); } catch { /* checked below */ }
if (args[0] !== 'exec' || !Array.isArray(writable) || writable.length !== 1 || writable[0] !== box || !existsSync(box)) {
  process.stderr.write('fake codex: sandbox root missing\n');
  process.exit(9);
}

const resume = args[1] === 'resume' ? args[2] : null;
const prompt = args.at(-1);
const after = flag => (args.includes(flag) ? args[args.indexOf(flag) + 1] : null);
const sessionsFile = marker ? `${marker}.sessions` : null;
const sessions = sessionsFile && existsSync(sessionsFile) ? JSON.parse(readFileSync(sessionsFile, 'utf8')) : {};
const thread = resume ?? `thread-${process.pid}-${n + 1}`;
const slug = prompt.match(/slug=([a-z0-9-]+)/)?.[1] ?? sessions[thread] ?? null;
if (sessionsFile && slug) writeFileSync(sessionsFile, JSON.stringify({ ...sessions, [thread]: slug }));

if (['ok', 'unverified', 'risky', 'stopped'].includes(mode) && !slug) {
  process.stderr.write(`fake codex: ${mode} needs a slug= in the prompt or a known resume thread\n`);
  process.exit(1);
}
const emit = e => process.stdout.write(JSON.stringify(e) + '\n');
const started = () => {
  emit({ type: 'thread.started', thread_id: thread });
  emit({ type: 'turn.started' });
};
const completed = text => {
  // Tool output may mention a rate limit; it must not count as one.
  emit({ type: 'item.completed', item: { id: 'item_0', type: 'command_execution', aggregated_output: 'FAIL rate limit middleware returns 429' } });
  emit({ type: 'item.completed', item: { id: 'item_1', type: 'agent_message', text } });
  emit({ type: 'turn.completed', usage: { input_tokens: 1000, cached_input_tokens: 0, output_tokens: 500 } });
  const last = after('-o');
  if (last) writeFileSync(last, text);
};
const write = (path, text) => { mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, text); };
const result = extra => write(join(box, 'features', slug, 'result.json'), JSON.stringify({
  slug, title: slug, outcome: 'done', mode: 'otomatik', assumptions: 2, date: new Date().toISOString().slice(0, 10), ...extra,
}, null, 2));

switch (mode) {
  case 'ok':
  case 'unverified':
  case 'risky':
    started();
    write(join(cwd, mode === 'risky' ? `db/migrations/${slug}.sql` : `src/${slug}.txt`), `${slug}\n`);
    result(mode === 'unverified' ? { unverified: ['silme onayı ekranı'] } : {});
    completed('tamam');
    process.exit(0);
  case 'stopped':
    started();
    result({ outcome: 'stopped', stop_reason: 'onay gerekiyor: ödeme' });
    completed('durdu');
    process.exit(0);
  case 'limit':
    started();
    emit({ type: 'turn.failed', error: { message: "You've hit your usage limit. Try again in 2 hours." } });
    process.exit(1);
  case 'model-rejected':
    started();
    emit({ type: 'error', message: "model_not_found: The 'gpt-6.2-sol' model does not exist or you do not have access to it." });
    process.exit(1);
  case 'goals': {
    started();
    const path = join(box, 'goals', 'list.json');
    const list = JSON.parse(readFileSync(path, 'utf8'));
    const goal = list.goals.find(g => g.status === 'yok');
    if (goal) goal.status = 'var';
    writeFileSync(path, JSON.stringify(list, null, 2));
    completed('güncellendi');
    process.exit(0);
  }
  case 'hang':
    started();
    if (marker) writeFileSync(`${marker}.pid`, String(process.pid));
    await new Promise(r => setTimeout(r, Number(process.env.FAKE_HANG_MS ?? 30000)));
    process.exit(0);
  case 'crash':
    process.exit(1);
  default:
    process.stderr.write(`fake codex: no mode for call ${n + 1}\n`);
    process.exit(1);
}
