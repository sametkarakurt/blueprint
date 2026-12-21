# Blueprint Goals ve Flow Review test modu — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Projenin hedef listesini tutan yeni `/blueprint:goals` komutunu ve Flow Review'a senaryoyla uçtan uca test yapan `test` seçeneğini eklemek.

**Architecture:** Deterministik işler (envanter, durum hesaplama, doğrulama, ölçüm) sıfır model token'ı harcayan Node betiklerinde: `goal-scan.mjs`, `goal-status.mjs`, `lib/goals.mjs`, `lib/flows.mjs` uzantısı ve iki `measure.mjs` / `session-lock.mjs` kopyası. Davranış Claude komut dosyalarında (`commands/*.md`, `agents/flow-walker.md`) ve Codex skill dosyalarında (`plugins/blueprint/skills/*/SKILL.md`) yazılı talimat olarak durur. Goals proje müdürüdür ve derin kontrolü ayrı sohbetlerdeki Flow Review'a devreder. Durumları Flow Review kayıtlarından okur.

**Tech Stack:** Node.js ≥ 22, ESM (`.mjs`), `node:test` + `node:assert/strict`, bağımlılık yok. Testler: `npm test` (`node --test tests/*.test.mjs`).

**Spec:** `docs/superpowers/specs/2026-12-22-blueprint-goals-design.md`

## Global Constraints

- Ürün koduna dokunulmaz. Goals yalnızca `.claude/blueprint/goals/` ve `.claude/blueprint/goals.jsonl` altına yazar (Codex'te `.codex/blueprint/` altında aynısı). Flow Review yalnızca `flows/` ve `flows.jsonl` altına yazar.
- Betikler ürün kodunu değiştirmez ve ağ kullanmaz. Durum dosyaları `stateDirectory` / `readState` ile okunur (symlink reddi korunur).
- Durum değerleri tam olarak şunlar: `yok`, `yarım`, `var`, `hatalı`, `geçti`. Hedef kaynağı: `doküman`, `kod`, `kullanıcı`. Senaryo adım türü: `normal`, `irreversible`, `never`. Senaryo sonucu: `geçti`, `kaldı`, `atlandı`.
- Sınırlar: liste ≤ 40 hedef, çalıştırma başına varsayılan 3 seçim, walker senaryo çıktısı ≤ 12 satır, düz `gez` çıktısı ≤ 10 satır (değişmez), akış ≤ 8 ekran (değişmez).
- Modeller: `commands/goals.md` frontmatter'ı `model: sonnet`, `effort: low`. Goals güncelleme modunda Haiku / low önerilir. Flow Review `test` için Sonnet / low önerilir, `test` yoksa mevcut Haiku / low geçerli.
- Ajan sınırı: Goals tek ajan (`agent_attempts: 0`). Flow Review `test`: ana + `flow-walker`.
- Atlanan adımlar geçişi engellemez. Hedef `geçti (N adım atlandı: <adım adları>)` olarak işaretli gösterilir.
- Kullanıcıya dönük metinler Türkçe, komut/skill gövdeleri mevcut dosyalar gibi İngilizce yazılır.
- Her commit mesajı şu satırla biter: `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`

## Review Focus

- **Flow Review çalıştırması olmayan veya bozuk JSON içeren akış klasörü:** `goal-status` çökmez. O akış için hedefin kayıtlı durumunu kullanır ve satıra `okunamadı: <dosya>` notunu ekler. → Task 3 testi `a broken run file falls back to the stored status`.
- **`flows/<slug>/` içindeki `map.json` ve `scenario.json`:** çalıştırma sanılmaz. → Task 3 testi `map and scenario files are not taken for runs`.
- **Geçen akışın haritasındaki bir dosya silinmiş:** "değişti" sayılır ve durum `var`a düşer. → Task 3 testi `a deleted file counts as changed`.
- **`goals/list.json` çalıştırma kaydı gibi ölçülmeye çalışılır:** `record-goals` reddeder. → Task 4 testi `record-goals rejects list.json`.
- **Next.js `[id]` veya React Router `:id` gibi dinamik segmentli route'a giden link** (`/meals/42`): kırık link sayılmaz. → Task 2 testi `dynamic segments match concrete links`.

---

## File Structure

| Dosya | Sorumluluk |
| --- | --- |
| `plugins/blueprint/scripts/lib/goals.mjs` (yeni) | Hedef listesi ve çalıştırma şeması doğrulama, akış/hedef durumu hesaplama (saf fonksiyonlar) |
| `plugins/blueprint/scripts/lib/flows.mjs` | Flow run şemasına `tested`, `scenario_results`, `file_hashes`, `parent_flow`. Senaryo doğrulaması |
| `plugins/blueprint/scripts/goal-scan.mjs` (yeni) | Envanter: route'lar, kırık linkler, boş işleyiciler, TODO, ön/arka yüz uç eşleme |
| `plugins/blueprint/scripts/goal-status.mjs` (yeni) | `list.json` + `flows/*/*.json` + `git hash-object` → hedef başına durum satırı |
| `scripts/measure.mjs`, `plugins/blueprint/scripts/measure.mjs` | `record-goals` → `goals.jsonl` |
| `scripts/session-lock.mjs`, `plugins/blueprint/scripts/session-lock.mjs` | `goals` komutu |
| `plugins/blueprint/templates/goals-list.example.json`, `goals-run.example.json`, `flow-scenario.example.json` (yeni) | Şablonlar |
| `commands/goals.md` (yeni), `commands/flow-review.md`, `agents/flow-walker.md` | Claude davranışı |
| `plugins/blueprint/skills/goals/SKILL.md` + `agents/openai.yaml` (yeni), `plugins/blueprint/skills/flow-review/SKILL.md` | Codex davranışı |
| `plugins/blueprint/workflow.md`, `README.md`, üç manifest | Ortak kural, belge, sürüm `0.5.0` |

---

### Task 1: Flow run uzantısı ve senaryo doğrulaması

**Files:**
- Modify: `plugins/blueprint/scripts/lib/flows.mjs`
- Create: `plugins/blueprint/templates/flow-scenario.example.json`
- Test: `tests/flows.test.mjs`

**Interfaces:**
- Produces:
  - `validateFlowRun(run, flow, slug)`: aynı imza, yeni isteğe bağlı alanları da doğrular.
  - `export const scenarioFormat: RegExp`: `^flows/(<slug>)/scenario\.json$`
  - `export function validateScenario(scenario, flow): void`: geçersizse fırlatır.
  - `export const flowRunFile: RegExp`: `^\d{4}-\d{2}-\d{2}-[0-9a-f]{8}\.json$`. Klasör içinde çalıştırma dosyasını `map.json` / `scenario.json`'dan ayırır.

- [ ] **Step 1: Write the failing tests** (`tests/flows.test.mjs` sonuna)

```js
const hashes = { 'web/app.js': 'a'.repeat(40) };
const results = [{ step: 'Liste', result: 'geçti', observed: '' }, { step: 'Kaydet', result: 'atlandı', observed: 'izin yok' }];

test('older runs without test fields stay valid', () => {
  assert.doesNotThrow(() => validateFlowRun(run(), 'beslenme', 'r1'));
});

test('a tested run needs a walk, results and file hashes', () => {
  assert.doesNotThrow(() => validateFlowRun(run({ walked: true, tested: true, scenario_results: results, file_hashes: hashes }), 'beslenme', 'r1'));
  for (const extra of [
    { tested: true, walked: false, scenario_results: results, file_hashes: hashes },
    { tested: true, walked: true, scenario_results: [], file_hashes: hashes },
    { tested: true, walked: true, scenario_results: results, file_hashes: {} },
    { tested: true, walked: true, scenario_results: results, file_hashes: { 'a.js': 'xyz' } },
    { tested: true, walked: true, scenario_results: [{ step: 'Kaydet', result: 'kaldı', observed: '' }], file_hashes: hashes },
    { tested: true, walked: true, scenario_results: [{ step: 'Kaydet', result: 'olmadı', observed: 'x' }], file_hashes: hashes },
    { tested: 'yes' },
    { parent_flow: 'Büyük' },
  ]) assert.throws(() => validateFlowRun(run(extra), 'beslenme', 'r1'), undefined, JSON.stringify(extra));
});

test('a scenario lists typed steps with expectations', () => {
  const step = (extra = {}) => ({ step: 'Kaydet', action: 'Kaydet butonuna bas', input: 'seed: meals[0]',
    expected: 'Kayıt listede görünür', kind: 'irreversible', approved: true, ...extra });
  const scenario = (extra = {}) => ({ flow: 'beslenme', approved_at: '2026-12-22T10:00:00Z', data_source: 'server/seed.mjs', steps: [step()], ...extra });
  assert.doesNotThrow(() => validateScenario(scenario(), 'beslenme'));
  assert.doesNotThrow(() => validateScenario(scenario({ approved_at: null, steps: [step({ approved: false })] }), 'beslenme'));
  for (const bad of [scenario({ flow: 'odeme' }), scenario({ steps: [] }), scenario({ data_source: '' }),
    scenario({ steps: Array.from({ length: 31 }, () => step()) }),
    ...[{ kind: 'maybe' }, { expected: '' }, { action: ' ' }, { approved: 'yes' }].map(e => scenario({ steps: [step(e)] }))]) {
    assert.throws(() => validateScenario(bad, 'beslenme'), undefined, JSON.stringify(bad));
  }
  assert.ok(flowRunFile.test('2026-12-22-a1b2c3d4.json'));
  for (const name of ['map.json', 'scenario.json', 'r1.json']) assert.equal(flowRunFile.test(name), false, name);
});
```

Import satırına `validateScenario, flowRunFile` ekle. Ayrıca `tests/structure.test.mjs` içindeki şablon listesine `'flow-scenario.example.json'` ekle ve şu satırı yaz: `assert.doesNotThrow(() => validateScenario(json(\`${pluginRoot}/templates/flow-scenario.example.json\`), 'beslenme-programi-olusturma'))`.

- [ ] **Step 2: Run to verify failure**

Run: `node --test tests/flows.test.mjs tests/structure.test.mjs`
Expected: FAIL, `validateScenario` / `flowRunFile` dışa aktarılmamış.

- [ ] **Step 3: Implement in `lib/flows.mjs`**

Kurallar:
- `tested` varsa boolean olmalı.
- `tested === true` ise `walked === true`, `scenario_results` boş olmayan bir dizi ve `file_hashes` boş olmayan bir nesne olmalı. `file_hashes` değerleri `/^[0-9a-f]{40}(?:[0-9a-f]{24})?$/` ile eşleşmeli.
- Her `scenario_results` öğesinde `step` metin olmalı, `result` şu üçünden biri olmalı: `geçti`, `kaldı`, `atlandı`. `kaldı` ve `atlandı` için `observed` boş olmayan metin olmalı.
- `parent_flow` varsa `slugPattern` ile eşleşmeli.
- Senaryoda en fazla 30 adım olur. `approved_at` ISO metin ya da `null` olabilir. Her adımda `step`, `action`, `input` (boş olabilir) ve `expected` metin olmalı, `kind` üç türden biri olmalı, `approved` boolean olmalı.

`templates/flow-scenario.example.json` dosyasını, `flow-run.example.json`'daki beslenme akışına uygun 4 adımlı bir örnekle yaz: bir `normal`, bir `irreversible`, bir `never` adımı ve bir adım daha. `flow-run.example.json` değişmez, çünkü yapı testi anahtarlarını sabitliyor.

- [ ] **Step 4: Run to verify pass**

Run: `node --test tests/flows.test.mjs tests/structure.test.mjs`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add plugins/blueprint/scripts/lib/flows.mjs plugins/blueprint/templates/flow-scenario.example.json tests/flows.test.mjs tests/structure.test.mjs
git commit -m "feat: validate Flow Review test runs and scenarios"
```

---

### Task 2: `goal-scan.mjs` envanteri

**Files:**
- Create: `plugins/blueprint/scripts/goal-scan.mjs`
- Create: `tests/fixtures/goal-scan/` (React Router dosyaları, Next.js `app/` ağacı, Express sunucu)
- Test: `tests/goal-scan.test.mjs`

**Interfaces:**
- Produces:
  - `export function scanProject(root: string, files: string[], options?: { server?: string[] }): { items: Array<{ kind, file, line, value }>, skipped: string[], notes: string[] }`
  - `kind` değerleri: `route`, `kırık-link`, `boş-işleyici`, `todo`, `eksik-uç`, `kullanılmayan-uç`.
  - CLI: `goal-scan.mjs --root <dir> [--server <file>]... <file>...`. Satır biçimi `kind · file:line · value`, en fazla 80 satır, sonra `+N daha`, ardından `atlandı: <file>` satırları ve notlar.

Route kaynakları:
- React Router: `<Route path="…">`, `{ path: '…' }`.
- Dosya tabanlı: `app/**/page.(t|j)sx?` ve `pages/**/*.(t|j)sx?`. Dosya yolundan route çıkarılır, `index` → `/`.

Link kaynakları:
- `<Link to="…">`, `href="/…"`, `navigate('/…')`, `router.push('/…')`, `location.href = '/…'`.
- Yalnızca `/` ile başlayan iç yollar sayılır. Sorgu dizesi (`?…`) ve hash (`#…`) atılır.

Dinamik segmentler: `:id`, `[id]` ve `[...slug]` tek veya çok segmentle eşleşir.

Boş işleyici:
- `on[A-Z]\w*=\{\s*\(\)\s*=>\s*\{\s*\}\s*\}`
- `addEventListener\(\s*['"]\w+['"]\s*,\s*\(\)\s*=>\s*\{\s*\}\s*\)`

Uç eşleme yalnızca `--server` verildiğinde yapılır:
- Ön yüz: `fetch('/api…')`, `axios.<method>('/api…')`.
- Arka yüz: `(app|router)\.(get|post|put|patch|delete)\(['"]…`, `req.url === '/api…'`.
- `--server` yoksa nota `arka yüz verilmedi, uç eşleme atlandı` yazılır. Sunucuda hiç uç bulunamazsa `arka yüz uçları bulunamadı, uç eşleme atlandı` yazılır.

Desteklenen uzantılar: `.js .jsx .ts .tsx .mjs .cjs`.

- [ ] **Step 1: Write the failing tests**

```js
test('routes from React Router and file-based apps are listed', () => {
  const { items } = scanProject(fx, ['src/routes.tsx', 'app/meals/page.tsx', 'app/meals/[id]/page.tsx']);
  assert.deepEqual(items.filter(i => i.kind === 'route').map(i => i.value).sort(), ['/', '/meals', '/meals/:id', '/meals/[id]', '/settings']);
});
test('links to undefined routes are reported, query and hash ignored', () => {
  const { items } = scanProject(fx, ['src/routes.tsx', 'src/Home.tsx']);
  assert.deepEqual(items.filter(i => i.kind === 'kırık-link').map(i => `${i.file}:${i.line}:${i.value}`), ['src/Home.tsx:7:/reset-password']);
});
test('dynamic segments match concrete links', () => {
  const { items } = scanProject(fx, ['src/routes.tsx', 'src/Detail.tsx']);   // Detail.tsx links to /meals/42?x=1#top
  assert.equal(items.some(i => i.kind === 'kırık-link'), false);
});
test('empty handlers and TODOs are reported with their lines', () => { /* Home.tsx: onClick={() => {}} line 9, TODO line 3 */ });
test('endpoint matching needs a server and reports both directions', () => {
  const noServer = scanProject(fx, ['src/api.ts']);
  assert.ok(noServer.notes.includes('arka yüz verilmedi, uç eşleme atlandı'));
  const { items } = scanProject(fx, ['src/api.ts'], { server: ['server/app.mjs'] });
  assert.deepEqual(items.filter(i => i.kind === 'eksik-uç').map(i => i.value), ['POST /api/meals']);
  assert.deepEqual(items.filter(i => i.kind === 'kullanılmayan-uç').map(i => i.value), ['DELETE /api/meals/:id']);
});
test('unsupported files are skipped and the CLI caps output at 80 lines', () => { /* .swift skipped; 90 TODO lines → 80 + "+10 daha"; missing files arg → exit 1 */ });
```

Fixture'ları testlerdeki satır numaralarıyla tutarlı yaz. `examples/sample-app` ile bir uçtan uca kontrol daha ekle: `scanProject('examples/sample-app', ['web/app.js'], { server: ['server/server.mjs'] })` sonucunda `eksik-uç` ve `kullanılmayan-uç` olmamalı (`GET /api/meals` iki tarafta da var).

- [ ] **Step 2: Run to verify failure**

Run: `node --test tests/goal-scan.test.mjs`
Expected: FAIL, modül bulunamadı.

- [ ] **Step 3: Implement `goal-scan.mjs`**

`flow-scan.mjs` iskeletini izle: aynı `isMain` / `main(args)` / stderr + `exit 1` deseni, ayrıca `lineAt` ve satır bazlı tarama. Ön yüz isteğinin yöntemi `fetch` seçeneklerindeki `method: 'POST'` gibi bir değerden okunur, yoksa `GET` kabul edilir. Uçlar `METHOD /path` biçiminde karşılaştırılır ve dinamik segmentler `:param` olarak normalleştirilir. Sunucu dosyalarında da aynı dinamik eşleme kullanılır. `req.url === '…'` deseninde yöntem aynı satırdaki `req.method === 'X'` ifadesinden okunur. Satırda böyle bir ifade yoksa yöntem `ANY` sayılır ve her yöntemle eşleşir.

- [ ] **Step 4: Run to verify pass**

Run: `node --test tests/goal-scan.test.mjs`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add plugins/blueprint/scripts/goal-scan.mjs tests/goal-scan.test.mjs tests/fixtures/goal-scan
git commit -m "feat: add zero-token goal inventory scanner"
```

---

### Task 3: Hedef şeması, durum hesaplama ve `goal-status.mjs`

**Files:**
- Create: `plugins/blueprint/scripts/lib/goals.mjs`
- Create: `plugins/blueprint/scripts/goal-status.mjs`
- Create: `plugins/blueprint/templates/goals-list.example.json`, `plugins/blueprint/templates/goals-run.example.json`
- Test: `tests/goals.test.mjs`, `tests/structure.test.mjs`

**Interfaces:**
- Consumes: `validateFlowRun`, `flowRunFile` (Task 1).
- Produces (`lib/goals.mjs`):
  - `export const statuses = ['hatalı', 'yarım', 'yok', 'var', 'geçti']`: kötüden iyiye sıralı. Listeleme sırası da budur.
  - `export const goalsRunFormat: RegExp`: `^goals/(\d{4}-\d{2}-\d{2}-[0-9a-f]{8})\.json$`
  - `export function validateGoalList(list): void`. Şema: `{ source: 'kod'|'doküman', doc: { path, hash }|null, updated, file_hashes: {path: hash}, goals: [{ id, title, source: 'doküman'|'kod'|'kullanıcı', evidence, priority: 1-3, status, flows: slug[], skipped: string[], note?: string }] }`. En fazla 40 hedef olur. `id` değerleri `slugPattern` ile eşleşir ve tekildir. `source === 'doküman'` ise `doc` dolu olmalıdır.
  - `export function validateGoalsRun(run, slug): void`. Şema: `{ run, date, mode: 'ilk'|'güncelleme'|'yenile', source, goals_total, counts: {<her durum>: n}, picked: [{ id, request }], agent_attempts: 0 }`. `counts` toplamı `goals_total`'a eşit olmalı, `picked` en fazla `goals_total` olabilir, `request` `/blueprint:` veya `$blueprint:` ile başlamalı.
  - `export function flowStatus(runs: FlowRun[], currentHashes: Record<string, string|null>): { status: 'hatalı'|'yarım'|'var'|'geçti'|null, skipped: string[], stale: boolean }`. `runs` tarih sırasına göre gelir. Kural spec §5'te:
    - Son çalıştırmada `kaldı` adımı ya da açık `hata` bulgusu varsa → `hatalı`.
    - Açık `eksik` bulgusu varsa → `yarım`.
    - Son çalıştırma `tested` ise → `geçti`. `skipped` = `atlandı` adımlar. `file_hashes` ile `currentHashes` farklıysa (eksik ya da `null` hash dahil) `{ status: 'var', stale: true }` döner.
    - Hiçbiri değilse → `null`.
  - `export function goalStatus(goal, flowResults: Array<ReturnType<typeof flowStatus>|null>): { status, skipped, stale }`. `null` sonuçlar `goal.status` ile doldurulur ve `statuses` sırasına göre en kötüsü seçilir. `skipped` alanları birleştirilir. Herhangi biri `stale` ise sonuç da `stale` olur. `flows` boşsa sonuç `goal.status` olur.
- Produces (`goal-status.mjs`): CLI `goal-status.mjs --root <project> --state <.claude/blueprint|.codex/blueprint>`.
  - `goals/list.json`'u okur. Her akış için `flows/<slug>/` içindeki `flowRunFile` dosyalarını okur ve doğrular. Son geçen çalıştırmanın `file_hashes` anahtarlarını `git hash-object` ile yeniden hesaplar.
  - Hedef başına bir satır basar: `<id> · <durum>[ (<N> adım atlandı: a, b)][ · değişti, yeniden test edilmeli][ · okunamadı: <dosya>]`. Son satır: `Tamamlanma: <geçti>/<toplam> geçti`.
  - Hiçbir şey yazmaz. `list.json` yoksa `exit 1`.

- [ ] **Step 1: Write the failing tests** (`tests/goals.test.mjs`)

Saf fonksiyon testleri:
- `failed step beats everything` → `hatalı`.
- `open eksik gives yarım`.
- `tested with skipped steps passes and lists them` → `{ status: 'geçti', skipped: ['Ödeme'] }`.
- `changed hash after a pass drops to var` → `{ status: 'var', stale: true }`.
- `a deleted file counts as changed`: `currentHashes` değeri `null`.
- `untested clean run gives null`.
- `worst sub-flow wins`: `[geçti, hatalı]` → `hatalı`. Skipped birleşir.
- `no runs falls back to the stored status`.

Şema testleri (bkz. Interfaces):
- 41 hedef reddedilir.
- Tekrarlı `id` reddedilir.
- `doküman` kaynağı `doc` olmadan reddedilir.
- `counts` toplamı `goals_total`'dan farklıysa reddedilir.
- `goalsRunFormat` `goals/list.json`'u kabul etmez.

CLI testleri (geçici git deposunda `git init` + dosya):
- `map and scenario files are not taken for runs`.
- `a broken run file falls back to the stored status`: `{` içerikli dosya → satırda `okunamadı:`.
- Çıktının son satırı `Tamamlanma: 1/2 geçti`.

`tests/structure.test.mjs`: iki yeni şablonu listeye ekle ve `validateGoalList` / `validateGoalsRun` ile doğrula.

- [ ] **Step 2: Run to verify failure**

Run: `node --test tests/goals.test.mjs tests/structure.test.mjs`
Expected: FAIL, modül bulunamadı.

- [ ] **Step 3: Implement `lib/goals.mjs`, `goal-status.mjs` ve iki şablonu**

Hash hesabı: `spawnSync('git', ['-C', root, 'hash-object', '--', path])`. Hata dönerse ya da dosya yoksa `null`. Şablonlar beslenme örneğiyle tutarlı olmalı: 3 hedef, biri `geçti` ve `skipped` dolu, biri `yok`, biri `var`.

- [ ] **Step 4: Run to verify pass**

Run: `node --test tests/goals.test.mjs tests/structure.test.mjs`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add plugins/blueprint/scripts/lib/goals.mjs plugins/blueprint/scripts/goal-status.mjs plugins/blueprint/templates/goals-*.example.json tests/goals.test.mjs tests/structure.test.mjs
git commit -m "feat: compute goal statuses from Flow Review runs"
```

---

### Task 4: Oturum kilidi ve ölçüm (iki host)

**Files:**
- Modify: `scripts/session-lock.mjs`, `plugins/blueprint/scripts/session-lock.mjs`, `scripts/measure.mjs`, `plugins/blueprint/scripts/measure.mjs`
- Test: `tests/claude-session-lock.test.mjs`, `tests/session-lock.test.mjs`, `tests/claude-measure.test.mjs`, `tests/measure.test.mjs`

**Interfaces:**
- Consumes: `goalsRunFormat`, `validateGoalsRun` (Task 3).
- Produces:
  - Claude: `parseCommand('/blueprint:goals docs/prd.md')` → `{ command: 'goals', args: 'docs/prd.md' }`.
  - `currentSession` marker listesine `goals` eklenir.
  - `measure.mjs record-goals --run goals/<run>.json` → satırı `goals.jsonl`'a ekler. Dönüş biçimi `recordIdeas` ile aynıdır.
  - Codex: `session-lock.mjs claim goals <run>` ve `measure.mjs record-goals --run goals/<run>.json` (sahiplik: `claim.command === 'goals' && claim.slug === slug`).
  - Kullanım (usage) metinlerine `claim goals <run>` / `record-goals --run goals/<run>.json` eklenir.

- [ ] **Step 1: Write the failing tests**

Mevcut `discover` / `flow-review` testlerini örnek alarak:
- `goals is a Blueprint command that shares the one-command-per-chat rule`: Claude kilidi. `/blueprint:goals-x` eşleşmez.
- `goals claims its own run and blocks other work in the thread`: Codex kilidi.
- `record-goals journals a measured goals run apart from other journals`: Claude. `goals.jsonl`'da bir satır olmalı, `ideas.jsonl` ve `flows.jsonl` oluşmamalı.
- `record-goals never borrows another command session`: Claude ve Codex.
- `record-goals rejects list.json`: `--run goals/list.json` → `status 1`.

- [ ] **Step 2: Run to verify failure**

Run: `node --test tests/claude-session-lock.test.mjs tests/session-lock.test.mjs tests/claude-measure.test.mjs tests/measure.test.mjs`
Expected: yeni testler FAIL, eskiler PASS.

- [ ] **Step 3: Implement**

`recordFlow`'u izleyerek iki dosyaya `recordGoals` ekle. Regex ve izin listelerine `goals` gir. `scripts/session-lock.mjs` başlık yorumunu güncelle.

- [ ] **Step 4: Run to verify pass**

Run: `npm test`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add scripts/session-lock.mjs scripts/measure.mjs plugins/blueprint/scripts/session-lock.mjs plugins/blueprint/scripts/measure.mjs tests/*session-lock.test.mjs tests/*measure.test.mjs
git commit -m "feat: lock and measure Blueprint Goals runs"
```

---

### Task 5: Flow Review `test` modu ve walker senaryosu (iki host)

**Files:**
- Modify: `commands/flow-review.md`, `agents/flow-walker.md`, `plugins/blueprint/skills/flow-review/SKILL.md`
- Test: `tests/claude-structure.test.mjs`, `tests/structure.test.mjs`

**Interfaces:**
- Consumes: senaryo şeması ve run alanları (Task 1).
- Produces:
  - Argüman ipucu: `"<akış adı | başlangıç ekranı | URL | ekran görüntüsü> [akış=<slug>] [gez] [test] [tam]"`.
  - `akış=<slug>` verilirse slug yeniden seçilmez.
  - Alt akışa bölünen çalıştırmalarda `parent_flow` yazılır.

- [ ] **Step 1: Write the failing structure tests**

`claude-structure.test.mjs`:
- `commands/flow-review.md` şu terimleri içermeli: `test`, `scenario.json`, `akış=`, `irreversible`, `never`, `file_hashes`, `scenario_results`, `parent_flow`, `Sonnet`.
- `agents/flow-walker.md` şunları içermeli: `geçti | kaldı | atlandı`, `12 lines`, eski `uyumlu | farklı` ve `10 lines`. Ayrıca `/never` steps are never pressed/i ile eşleşmeli.
- Mevcut `doesNotMatch(/final irreversible/)` ve frontmatter kontrolleri aynen kalır.

`structure.test.mjs`: Codex `flow-review` SKILL.md için de aynı terim listesi geçerli. Mevcut `'8', '12'` vb. korunur.

- [ ] **Step 2: Run to verify failure**

Run: `node --test tests/claude-structure.test.mjs tests/structure.test.mjs`
Expected: FAIL

- [ ] **Step 3: Write the instructions**

Spec'in "/blueprint:flow-review … test" bölümünü ve "İnceleme sonrası netleşenler"deki harita/senaryo/hash/walker kararlarını iki dosyaya yeni bir `## Test mode (\`test\`)` bölümü olarak yaz. Bölüm mevcut "Walking the running app" bölümünden sonra gelir. Bölümün içeriği:
- `test`, `gez`'i kapsar.
- Senaryo yoksa yazılır, varsa adım adıyla eşlenir. Onay yalnızca onaysız adımlar için istenir.
- Gezintiden önce `irreversible` adımlar tek bir AskUserQuestion ile sorulur. Uyarı metni: `Yerel veritabanında test kaydı kalacak.`
- `never` adımlar atlanır.
- Kalan adım şu bulguya dönüşür: `type: "hata"`, `on_screen: "doğrulandı"`, `evidence: "ekranda: …"`.
- Artımlı test kuralı uygulanır.
- `file_hashes`, arka yüz işleyici dosyalarını da kapsar.
- Model önerisi: `test` varsa Sonnet / low.
- Frontmatter'daki `model: haiku` aynen kalır (per-turn varsayılan). Başlangıçtaki model kontrolü `test` gördüğünde Sonnet / low önerir.

`flow-walker.md` içine bir `## Scenario mode` bölümü ekle:
- Girdi olarak senaryo verildiğinde her adımda beklenen sonuç karşılaştırılır.
- Yalnızca ana ajanın izinli olarak verdiği `irreversible` adımlara basılır. `never` adımlara hiçbir zaman basılmaz.
- Çıktı ≤ 12 satır, `<Adım>: geçti | kaldı: … | atlandı: …` ve `Konsol:` satırı.
- Senaryo verilmezse mevcut çıktı biçimi değişmez.

- [ ] **Step 4: Run to verify pass**

Run: `npm test`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add commands/flow-review.md agents/flow-walker.md plugins/blueprint/skills/flow-review/SKILL.md tests/claude-structure.test.mjs tests/structure.test.mjs
git commit -m "feat: add scenario test mode to Flow Review"
```

---

### Task 6: `/blueprint:goals` komutu (iki host), ortak kural, belge ve sürüm

**Files:**
- Create: `commands/goals.md`, `plugins/blueprint/skills/goals/SKILL.md`, `plugins/blueprint/skills/goals/agents/openai.yaml`
- Modify: `plugins/blueprint/workflow.md`, `README.md`, `.claude-plugin/plugin.json`, `.claude-plugin/marketplace.json`, `plugins/blueprint/.codex-plugin/plugin.json`
- Test: `tests/claude-structure.test.mjs`, `tests/structure.test.mjs`

**Interfaces:**
- Consumes: `goal-scan.mjs` (Task 2), `goal-status.mjs` ve şablonlar (Task 3), `record-goals` / `claim goals` (Task 4), Flow Review `akış=` ve `test` (Task 5).

- [ ] **Step 1: Write the failing structure tests**

`structure.test.mjs`:
- `skillNames` listesine `'goals'` ekle. Sıralı liste: `['build', 'discover', 'feature', 'feature-review', 'flow-review', 'goals']`.
- Yeni test `goals stays read-only, lists before it hands off and is measured apart`. SKILL.md şu terimleri içermeli: `claim goals`, `record-goals`, `goal-scan.mjs`, `goal-status.mjs`, `list.json`, `goals.jsonl`, `Koddan çıkar`, `Doküman var`, `40`, `3`, `akış=`, `$blueprint:flow-review`, `$blueprint:feature`, `yenile`. SKILL.md `metrics.jsonl|ideas.jsonl|flows.jsonl` ile eşleşmemeli.
- `README` routing ve "son satır `$blueprint:feature`" testindeki listeye `goals` ekle.

`claude-structure.test.mjs`:
- `defaults` nesnesine `goals: ['sonnet', 'low']` ekle.
- `commands/goals.md` şunları içermeli: `record-goals`, `goal-scan.mjs`, `goal-status.mjs`, `mcp__ccd_session__start_session`, `akış=`, `/blueprint:flow-review`, `test`, `/blueprint:feature`, `Evet, yeni sohbetlerde başlat`.
- `workflow.md` içinde `Goals` geçmeli.

- [ ] **Step 2: Run to verify failure**

Run: `node --test tests/claude-structure.test.mjs tests/structure.test.mjs`
Expected: FAIL

- [ ] **Step 3: Write the command and skill**

Discover'ın dosya iskeletini izle: frontmatter, "Required model and effort check" bölümü (test kalıp cümleleriyle), numaralı bölümler. İçerik spec'in "/blueprint:goals" §1–§6 bölümlerinden gelir:
- Kaynak sorusu iki seçenekle sorulur.
- Envanter `goal-scan.mjs` ile çıkarılır, sunucu dosyaları profildeki arka yüz yolundan `--server` ile verilir.
- Liste satır biçimi, öncelik ölçeği ve sıralama spec'teki gibi. Liste ≤ 40 hedef, fazlası alanlara bölünür. Onay alınır ve `list.json` yazılır.
- Güncelleme modunda adımlar şöyle işler:
  - Önce `list.json.file_hashes` ile karşılaştırılarak yalnızca değişen dosyalar `goal-scan.mjs` ile yeniden taranır.
  - Route'u artık envanterde görünen `yok` hedef `var`a geçer.
  - Doküman kaynağında `doc.hash` değiştiyse yalnızca değişen kısım okunur, yeni ya da çıkan hedefler onaya sunulur.
  - Sonra `goal-status.mjs` çalıştırılır ve durumları `list.json`'a yazılır.
  - `yenile` kaynak sorusunu tekrar sormaz. Argümanda yeni bir doküman yolu ya da `kod` verilirse kaynak değişir.
- Varsayılan 3 seçim yapılır. Hazır istekler `akış=<slug>` içerir.
- Kapanış: Claude'da AskUserQuestion (`Evet, yeni sohbetlerde başlat` / `Hayır, şimdilik değil`) ve istek başına bir `start_session`. Codex'te `$blueprint:…` istekleri ve yeni sohbet hatırlatması. Codex SKILL.md'nin son satırı `$blueprint:feature` içermeli.
- `agent_attempts: 0`, ardından `record-goals`.
- `openai.yaml` dosyasını `flow-review` örneğiyle yaz. `allow_implicit_invocation: false`.

`workflow.md` dosyasında:
- Giriş cümlesine `Goals` ekle.
- Model bölümüne şu cümleyi ekle: Goals'un ilk çalıştırması ya da doküman kaynağı için Sonnet / low, yalnızca durum güncellemesi için Haiku / low (Codex: Terra / low, Luna / low). Flow Review `test` için tablodaki tarayıcı satırı geçerli.
- `Automatic switching in Claude Code` paragrafındaki per-turn varsayılanları listesine Goals için Sonnet/low ekle.

`README.md` dosyasında: Codex komut tablosuna `$blueprint:goals [doküman yolu | kod] [yenile]` satırını, flow-review satırına `[test]` ekini, Claude komut listesine `/blueprint:goals` adını ve routing bloğundaki ad listesine `goals` ekle.

Üç manifestte sürümü `0.5.0` yap ve açıklamalara hedef listesini ekle.

- [ ] **Step 4: Run full suite**

Run: `npm test`
Expected: PASS (tüm dosyalar)

- [ ] **Step 5: Commit**

```bash
git add commands/goals.md plugins/blueprint/skills/goals plugins/blueprint/workflow.md README.md .claude-plugin plugins/blueprint/.codex-plugin/plugin.json tests/claude-structure.test.mjs tests/structure.test.mjs
git commit -m "feat: add /blueprint:goals project goal list"
```

---

### Task 7: Uçtan uca doğrulama

- [ ] **Step 1:** `npm test` → tüm testler PASS.
- [ ] **Step 2:** `node plugins/blueprint/scripts/goal-scan.mjs --root examples/sample-app --server server/server.mjs web/app.js` → `route` satırı yok (sample-app'te router yok), `eksik-uç` / `kullanılmayan-uç` yok, çıkış kodu 0.
- [ ] **Step 3:** Geçici bir kopyada `.claude/blueprint/goals/list.json` olarak `goals-list.example.json` ve karşılık gelen `flows/` çalıştırmalarını yerleştir. `goal-status.mjs` son satırının `Tamamlanma: 1/3 geçti` olduğunu doğrula.
- [ ] **Step 4:** Sonuçları ve atlanan kontrolleri (canlı Claude/Codex oturumunda komutun elle denenmesi bu planın kapsamı dışında) kullanıcıya raporla.
