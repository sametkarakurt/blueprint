#!/usr/bin/env node
// Fake `claude -p` for Autopilot tests. Appends its arguments to FAKE_MARKER (one line per call).
// FAKE_MODE is a comma list, one mode per call:
//   ok | unverified | failing | stopped | risky | limit | limit-past | crash | dirty | goals | goals-dirty | hang.
// unverified and failing finish done with an unverified or failed criterion.
// limit-past reports a reset time an hour ago; goals-dirty also adds goal yeni-is and leaves an
// uncommitted src/goals-artigi.txt behind.
// The call counter lives in FAKE_MARKER.n; FAKE_MARKER.sessions maps session ids to slugs so a
// resumed call (whose prompt carries no slug) still knows its job.
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { spawnSync } from 'node:child_process';

const args = process.argv.slice(2);
const marker = process.env.FAKE_MARKER;
if (marker) appendFileSync(marker, args.join(' ') + '\n');
const counter = marker ? `${marker}.n` : null;
const n = counter && existsSync(counter) ? Number(readFileSync(counter, 'utf8')) : 0;
if (counter) writeFileSync(counter, String(n + 1));
const mode = (process.env.FAKE_MODE ?? '').split(',')[n] ?? 'none';

const after = flag => (args.includes(flag) ? args[args.indexOf(flag) + 1] : null);
const prompt = after('-p') ?? '';
const resume = after('--resume');
const sessionsFile = marker ? `${marker}.sessions` : null;
const sessions = sessionsFile && existsSync(sessionsFile) ? JSON.parse(readFileSync(sessionsFile, 'utf8')) : {};
const session = resume ?? `sess-${process.pid}-${n + 1}`;
const slug = prompt.match(/slug=([a-z0-9-]+)/)?.[1] ?? sessions[session] ?? null;
if (sessionsFile && slug) writeFileSync(sessionsFile, JSON.stringify({ ...sessions, [session]: slug }));

if (['ok', 'unverified', 'failing', 'risky', 'stopped', 'dirty'].includes(mode) && !slug) {
  process.stderr.write(`fake claude: ${mode} needs a slug= in the prompt or a known --resume session\n`);
  process.exit(1);
}
const cwd = process.cwd();
const emit = e => process.stdout.write(JSON.stringify(e) + '\n');
const init = () => emit({ type: 'system', subtype: 'init', session_id: session, cwd });
const finish = (text, isError = false) =>
  emit({ type: 'result', subtype: isError ? 'error_during_execution' : 'success', is_error: isError, result: text, session_id: session });
const write = (path, text) => { mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, text); };
const git = (...a) => {
  const r = spawnSync('git', a, { cwd, encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`git ${a.join(' ')}: ${r.stderr}`);
};
const result = extra => write(join(cwd, '.claude', 'blueprint', 'features', slug, 'result.json'), JSON.stringify({
  slug, title: slug, outcome: 'done', mode: 'otomatik', assumptions: 2, date: new Date().toISOString().slice(0, 10), ...extra,
}, null, 2));
const commit = file => {
  write(join(cwd, file), `${slug}\n`);
  git('add', '--', file);
  git('commit', '-q', '-m', `feat: ${slug}`);
};

switch (mode) {
  case 'ok':
  case 'unverified':
  case 'failing':
  case 'risky':
    init();
    // Tool output may mention a rate limit; it must not count as one.
    emit({ type: 'user', message: { content: [{ type: 'tool_result', content: 'FAIL rate limit middleware returns 429' }] } });
    commit(mode === 'risky' ? `db/migrations/${slug}.sql` : `src/${slug}.txt`);
    result(mode === 'unverified' ? { unverified: ['silme onayı ekranı'] } : mode === 'failing' ? { failed: ['boş liste mesajı'] } : {});
    finish('tamam');
    process.exit(0);
  case 'stopped':
    init();
    result({ outcome: 'stopped', stop_reason: 'onay gerekiyor: ödeme' });
    finish('durdu');
    process.exit(0);
  case 'limit':
  case 'limit-past':
    init();
    finish(`Claude AI usage limit reached|${Math.floor(Date.now() / 1000) + (mode === 'limit' ? 1 : -3600)}`, true);
    process.exit(1);
  case 'dirty':
    init();
    write(join(cwd, 'src', `${slug}-yarim.txt`), 'yarım\n');
    process.exit(1);
  case 'goals':
  case 'goals-dirty': {
    init();
    const path = join(cwd, '.claude', 'blueprint', 'goals', 'list.json');
    const list = JSON.parse(readFileSync(path, 'utf8'));
    const goal = list.goals.find(g => g.status === 'yok');
    if (goal) goal.status = 'var';
    if (mode === 'goals-dirty') {
      if (!list.goals.some(g => g.id === 'yeni-is')) {
        list.goals.push({ id: 'yeni-is', title: 'Yeni iş', source: 'kod', evidence: 'src/yeni-is.tsx:1', priority: 2,
          status: 'yok', flows: [], skipped: [] });
      }
      write(join(cwd, 'src', 'goals-artigi.txt'), 'artık\n');
    }
    writeFileSync(path, JSON.stringify(list, null, 2));
    finish('güncellendi');
    process.exit(0);
  }
  case 'hang':
    init();
    if (marker) writeFileSync(`${marker}.pid`, String(process.pid));
    await new Promise(r => setTimeout(r, Number(process.env.FAKE_HANG_MS ?? 30000)));
    process.exit(0);
  case 'crash':
    process.exit(1);
  default:
    process.stderr.write(`fake claude: no mode for call ${n + 1}\n`);
    process.exit(1);
}
