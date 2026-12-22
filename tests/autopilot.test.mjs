import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { buildQueue, jobStatuses, renderReport, riskReason, riskyPaths, validateAutopilotState }
  from '../plugins/blueprint/scripts/lib/autopilot.mjs';

const H = 'a'.repeat(40);
const g = (id, status, priority, title = 'Şifre sıfırlama', evidence = 'src/Login.tsx:31') =>
  ({ id, title, source: 'kod', evidence, priority, status, flows: [], skipped: [] });
const list = goals => ({ source: 'kod', doc: null, updated: '2026-12-22T10:00:00Z', file_hashes: { 'src/a.ts': H }, goals });
const job = (id, status, extra = {}) => ({ id, title: id, request: `/blueprint:feature ${id} slug=${id} mod=otomatik`, status, attempts: 0, ...extra });
const state = jobs => ({ run: 'autopilot-2026-12-22', root: '/p', base: 'main', night_branch: 'blueprint/autopilot-2026-12-22',
  worktree: '/p-autopilot', started_at: '2026-12-22T22:00:00Z', consecutive_failures: 0, limit_waits: [], jobs });
const readExample = () => JSON.parse(readFileSync(
  fileURLToPath(new URL('../plugins/blueprint/templates/autopilot-state.example.json', import.meta.url)), 'utf8'));

test('job statuses are exactly the eight', () => {
  assert.deepEqual(jobStatuses, ['queued', 'running', 'waiting_limit', 'done', 'needs_review', 'stopped', 'failed', 'held']);
});

test('missing goals become feature jobs in Goals order', () => {
  const { queue } = buildQueue(list([g('sifre-sifirlama', 'yok', 3), g('arama', 'yok', 1, 'Arama')]), {});
  assert.deepEqual(queue.map(j => j.id), ['sifre-sifirlama', 'arama']);
  assert.match(queue[0].request, /^\/blueprint:feature Şifre sıfırlama .* slug=sifre-sifirlama mod=otomatik$/);
  assert.equal(queue[0].status, 'queued');
  assert.equal(queue[0].attempts, 0);
});

test('half and broken goals carry their open Flow Review findings', () => {
  const { queue } = buildQueue(list([g('ogun', 'hatalı', 2)]), { ogun: ['flows/ogun/2026-12-22-0a1b2c3d.json'] });
  assert.match(queue[0].request, /flows\/ogun\/2026-12-22-0a1b2c3d\.json/);
  assert.match(queue[0].request, / slug=ogun mod=otomatik$/);
});

test('a half goal without findings is requested like a missing one', () => {
  const { queue } = buildQueue(list([g('ogun', 'yarım', 2, 'Öğün')]), {});
  assert.match(queue[0].request, /^\/blueprint:feature Öğün — kanıt: src\/Login\.tsx:31 slug=ogun mod=otomatik$/);
});

test('buildQueue uses the given command', () => {
  const { queue } = buildQueue(list([g('ogun', 'yok', 2, 'Öğün')]), {}, '$blueprint:feature');
  assert.equal(queue[0].request, '$blueprint:feature Öğün — kanıt: src/Login.tsx:31 slug=ogun mod=otomatik');
});

test('passed and present goals are not queued', () => {
  assert.equal(buildQueue(list([g('a', 'geçti', 3), g('b', 'var', 3)]), {}).queue.length, 0);
});

test('risky goals are held with a reason', () => {
  const { queue, held } = buildQueue(list([g('odeme-iadesi', 'yok', 3, 'Ödeme iadesi')]), {});
  assert.equal(queue.length, 0);
  assert.equal(held[0].status, 'held');
  assert.equal(held[0].reason, 'ödeme');
});

test('riskReason names the first matching category', () => {
  assert.equal(riskReason('Kullanıcı yetki ekranı'), 'yetki');
  assert.equal(riskReason('KVKK silme'), 'kişisel veri');
  assert.equal(riskReason('Send email on signup'), 'dış servis');
  assert.equal(riskReason('Arama kutusu'), null);
});

test('riskyPaths flags migrations, auth, payment and env files', () => {
  assert.deepEqual(riskyPaths(['db/migrations/001.sql', 'src/auth/login.ts', 'src/Checkout.tsx', '.env.local', 'src/List.tsx', 'docs/author.md']),
    ['db/migrations/001.sql', 'src/auth/login.ts', 'src/Checkout.tsx', '.env.local']);
});

test('keywords match at word starts only', () => {
  const held = (title, evidence = 'src/a.ts:1', f = {}) => buildQueue(list([g('x', 'yok', 1, title, evidence)]), f);
  assert.equal(held('Öğün listesi', 'src/controllers/meal.ts:3').queue.length, 1);
  assert.equal(held('Yazar (author) sayfası').queue.length, 1);
  assert.equal(held('Authorization header').held[0].reason, 'yetki');
  assert.equal(held('API authorize adımı').held[0].reason, 'yetki');
  assert.equal(held('Kullanıcı rolleri').held[0].reason, 'yetki');
  assert.equal(held('Kimlik doğrulama (authentication)').held[0].reason, 'yetki');
  assert.equal(buildQueue(list([g('x', 'yarım', 1, 'Öğün adımı')]), { x: ['flows/odeme-adimi/2026-12-22-0a1b2c3d.json'] }).held[0].reason, 'ödeme');
});

test('state validation rejects unknown statuses and a running job without a session', () => {
  assert.throws(() => validateAutopilotState(state([job('a', 'bitti')])));
  assert.throws(() => validateAutopilotState(state([job('a', 'running')])));
  assert.throws(() => validateAutopilotState(state([job('a', 'waiting_limit')])));
  assert.throws(() => validateAutopilotState(state([job('a', 'held')])));
  assert.throws(() => validateAutopilotState(state([job('Bad Id', 'queued')])));
  assert.throws(() => validateAutopilotState(state([job('a', 'done', { unverified: 'x' })])));
  assert.throws(() => validateAutopilotState(state([job('a', 'stopped', { failed: [1] })])));
  assert.throws(() => validateAutopilotState(state([job('a', 'queued', { limit_requeued: 'yes' })])));
  assert.doesNotThrow(() => validateAutopilotState(state([job('a', 'needs_review', { failed: ['x'], reason: 'r' })])));
  assert.throws(() => validateAutopilotState(state([job('a', 'done', { assumptions: -1 })])));
  assert.throws(() => validateAutopilotState(state([job('a', 'done', { model: 3 })])));
  assert.doesNotThrow(() => validateAutopilotState(state([job('a', 'running', { session_id: 's1' })])));
  assert.doesNotThrow(() => validateAutopilotState(readExample()));
});

test('report summarises counts, branches and what is left to the user', () => {
  const md = renderReport(readExample());
  assert.match(md, /^Biten \d+ · İnceleme \d+ · Duran \d+ · Bekleyen \d+ · Sana kaldı \d+ · Limit beklemesi \d+ kez/m);
  assert.match(md, /## Sana kaldı/);
  assert.match(md, /blueprint\/autopilot-\d{4}-\d{2}-\d{2}/);
});

test('report counts follow the state', () => {
  const md = renderReport(state([job('a', 'done'), job('b', 'queued'), job('c', 'running', { session_id: 's' }),
    job('d', 'held', { reason: 'ödeme' }), job('e', 'failed'), job('f', 'needs_review')]));
  assert.match(md, /^Biten 1 · İnceleme 1 · Duran 1 · Bekleyen 2 · Sana kaldı 3 · Limit beklemesi 0 kez/m);
  assert.match(md, /ödeme/);
});

test('report shows no branch for unstarted jobs, the total limit wait and the model reason', () => {
  const st = state([job('a', 'done', { branch: 'blueprint/a', model: 'sonnet', effort: 'medium',
    model_reason: 'Feature işi: tek uygulama, orta kapsam' }), job('b', 'queued')]);
  st.limit_waits = [{ at: 'x', until: 'y', minutes: 300 }, { at: 'x', until: 'y', minutes: 10 }];
  const md = renderReport(st);
  assert.match(md, /· Limit beklemesi 2 kez \(toplam 5 sa 10 dk\)$/m);
  assert.match(md, /^- \[bitti\] a — blueprint\/a · sonnet\/medium \(Feature işi: tek uygulama, orta kapsam\)$/m);
  assert.match(md, /^- \[sırada\] b — —$/m);
  assert.doesNotMatch(md, /blueprint\/b/);
  st.limit_waits = [{ at: 'x', until: 'y', minutes: 30 }];
  assert.match(renderReport(st), /Limit beklemesi 1 kez \(toplam 30 dk\)$/m);
  assert.throws(() => validateAutopilotState(state([job('a', 'done', { model_reason: 5 })])));
});

test('the example state uses the sibling worktree path', () => {
  const ex = readExample();
  assert.equal(ex.worktree, `${ex.root}-autopilot`);
  assert.ok(ex.jobs.some(j => j.model_reason));
});

test('usage and host are validated', () => {
  const ok = state([job('a', 'done', { usage: { input_tokens: 1000, output_tokens: 500 } }), job('b', 'done', { usage: null })]);
  ok.host = 'codex';
  assert.doesNotThrow(() => validateAutopilotState(ok));
  assert.throws(() => validateAutopilotState(state([job('a', 'done', { usage: { input_tokens: -1, output_tokens: 0 } })])));
  assert.throws(() => validateAutopilotState(state([job('a', 'done', { usage: { input_tokens: 1.5, output_tokens: 0 } })])));
  const bad = state([job('a', 'done')]);
  bad.host = 'x';
  assert.throws(() => validateAutopilotState(bad));
});

test('the codex report names the host and token use', () => {
  const st = state([job('a', 'done', { usage: { input_tokens: 1000, output_tokens: 500 } }), job('b', 'done', { usage: null })]);
  st.host = 'codex';
  const md = renderReport(st);
  assert.match(md, /^Çalıştıran: Codex$/m);
  assert.match(md, /· token: 1500$/m);
  assert.match(md, /· token: ölçülmedi$/m);
  delete st.host;
  const plain = renderReport(st);
  assert.match(plain, /^Çalıştıran: Claude Code$/m);
  assert.doesNotMatch(plain, /token:/);
});
