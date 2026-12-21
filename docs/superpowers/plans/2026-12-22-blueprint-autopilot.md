# Blueprint Autopilot — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Goals listesindeki eksikleri gözetimsiz olarak tek tek `/blueprint:feature mod=otomatik`'e veren, limit dolunca bekleyip yenilenince kaldığı yerden süren, biten işleri tek bir gece dalında toplayan terminal çalıştırıcısı ve `/blueprint:autopilot` komutu.

**Architecture:** Kararsız (deterministik) her şey sıfır model token'ı harcayan Node kodunda durur: kuyruk ve risk filtresi ile rapor `plugins/blueprint/scripts/lib/autopilot.mjs`'te (saf fonksiyonlar), limit tespiti `scripts/lib/claude-limit.mjs`'te, git çalışma kopyası, dal ve durum eşitleme işleri `scripts/lib/autopilot-workspace.mjs`'te, döngü ise `scripts/autopilot.mjs`'te. Çalıştırıcı her iş için `claude -p` sürecini başlatır, stream-json çıktısını okur ve durumu `.claude/blueprint/autopilot/state.json`'a yazar. Davranış kuralları Feature ve Goals komut dosyalarında `mod=otomatik` bölümü olarak yer alır.

**Tech Stack:** Node.js ≥ 22, ESM (`.mjs`), `node:test` + `node:assert/strict`, bağımlılık yok. Git CLI. Testler: `npm test`.

**Spec:** `docs/superpowers/specs/2026-12-22-blueprint-autopilot-design.md`

**Ön koşul:** `docs/superpowers/plans/2026-12-22-blueprint-goals.md` tamamlanmış olmalı. Özellikle `commands/goals.md`, `scripts/goal-status.mjs` ve `lib/goals.mjs` gerekli. Task 6 ve Task 7 bunlara dayanır.

## Global Constraints

- Yalnızca Claude Code. Codex skill dosyalarına dokunulmaz.
- Çalıştırıcı main'e, temel dala ve kullanıcının çalışma kopyasına dokunmaz. Push, PR, `rebase` yapmaz. Tek birleştirme, işin dalının gece dalına `git merge --no-ff` ile alınmasıdır ve bu yalnızca çalıştırıcının kendi çalışma kopyasında yapılır.
- Dal adları: gece dalı `blueprint/autopilot-<YYYY-AA-GG>`, iş dalı `blueprint/<slug>` (slug = Goals hedefinin `id`'si).
- İş durumları tam olarak şunlar: `queued`, `running`, `waiting_limit`, `done`, `needs_review`, `stopped`, `failed`, `held`.
- `--dangerously-skip-permissions` hiçbir yerde kullanılmaz. Her `claude -p` çağrısı `--permission-mode auto` ile yapılır ve `AskUserQuestion` her zaman `--disallowedTools` içindedir.
- Modeller: Feature işi `--model sonnet --effort medium`, Goals güncellemesi `--model haiku --effort low`. `commands/autopilot.md` frontmatter'ı `model: haiku`, `effort: low`.
- Yeniden deneme: iş başına 1 kez. Limit beklemeleri hata sayılmaz. Okunamayan limit zamanında bekleme 30 → 60 → 120 dakika, en fazla 120 dakika. Okunan yenilenme zamanına 2 dakika pay eklenir. Üst üste 3 `stopped` veya `failed` işten sonra çalıştırıcı durur.
- Platform: macOS ve Linux. `process.platform === 'win32'` ise çalıştırıcı başlamaz. Uyku engelleme için `caffeinate` yalnızca macOS'ta kullanılır.
- Durum dosyaları `stateDirectory` / `readState` / `appendMetric` ile okunur ve yazılır (symlink reddi korunur).
- Kullanıcıya dönük metinler Türkçe, komut gövdeleri mevcut dosyalar gibi İngilizce yazılır.
- Her commit mesajı şu satırla biter: `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`

**Tasarımdan sapma (benim kararım):** Tasarım, kullanıcının `.claude/blueprint/` dizininin çalışma kopyasına sembolik link olarak bağlanmasını söylüyor. Ancak `stateDirectory` sembolik linkleri reddediyor (`plugins/blueprint/scripts/lib/state.mjs:19`) ve bu güvenlik kuralı korunmalı. Bu yüzden çalıştırıcı durumu dosya kopyalayarak eşitler:
- İş başlamadan önce `profile.md`, `design-notes.md`, `goals/` ve `flows/` çalışma kopyasına kopyalanır.
- İş bitince `features/<slug>/`, Goals güncellemesinden sonra da `goals/`, kullanıcının kopyasına geri kopyalanır.
- `metrics.jsonl` ve `goals.jsonl`'daki yeni satırlar kullanıcının dosyasına eklenir.

Kullanıcı için sonuç tasarımdakiyle aynıdır: her şey tek yerde, kullanıcının kopyasında görünür.

## Review Focus

- **Çalıştırıcı bir iş ortasında öldürülür (Ctrl-C, kapanan terminal) ve yeniden başlatılır:** Çalışan iş, kayıtlı `session_id` ile `--resume` edilerek sürdürülür. Kuyruk baştan başlamaz ve iş iki kez çalıştırılmaz. → Task 5 testi `a restart resumes the running job with its session id`.
- **Kuyrukta iş varken aynı proje için ikinci bir çalıştırıcı başlatılır:** İkincisi "zaten çalışıyor (pid N)" diyerek çıkar. Ölü bir pid'in kilidi devralınır. → Task 5 testleri `a second runner exits while the first is alive` ve `a dead runner's lock is taken over`.
- **Feature iş biter gibi görünür ama `result.json` yazmaz ya da önceki bir çalıştırmadan kalan eski `result.json` vardır:** İş `done` sayılmaz, bir kez yeniden denenir, sonra `failed` olur. → Task 5 testi `a stale result.json does not count as done`.
- **Model aracın çıktısında "rate limit" metni geçer (ör. test çıktısı):** Bu limit sayılmaz. Yalnızca `result` ve hata olayları değerlendirilir. → Task 2 testi `tool output mentioning a rate limit is not a limit`.
- **Kullanıcının kopyasında commit'lenmemiş değişiklikler var:** Çalıştırıcı uyarır, onlara dokunmaz ve gece dalını son commit'ten açar. → Task 3 testi `uncommitted user changes stay untouched and are reported`.

---

### Task 1: Kuyruk, risk filtresi, durum doğrulaması ve rapor (`lib/autopilot.mjs`)

**Files:**
- Create: `plugins/blueprint/scripts/lib/autopilot.mjs`
- Create: `plugins/blueprint/templates/autopilot-state.example.json`
- Test: `tests/autopilot.test.mjs`

**Interfaces:**
- Consumes: `validateGoalList`, `statuses` (`lib/goals.mjs`). `slugPattern` (`lib/state.mjs`).
- Produces:
  - `jobStatuses: string[]`: Global Constraints'teki 8 durum.
  - `riskReason(text: string): string | null`: İlk eşleşen kategoriyi döndürür (`'ödeme'`, `'migration'`, `'yetki'`, `'kişisel veri'`, `'kırıcı değişiklik'`, `'dış servis'`).
  - `riskyPaths(paths: string[]): string[]`: Risk yollarına uyan dosyaları döndürür.
  - `buildQueue(list, openFindings: Record<goalId, string[]>): { queue: Job[], held: Job[] }`
  - `Job = { id, title, request, status, reason?: string, session_id?: string, attempts: number, model?: string, effort?: string, branch?: string, started_at?: string, finished_at?: string, assumptions?: number, unverified?: string[] }`
  - `validateAutopilotState(state): void`: Bozuk durumda hata fırlatır.
  - `renderReport(state): string`: `report.md` içeriğini üretir.

Risk kategorileri ve anahtar kelimeler, büyük/küçük harf duyarsız. Kurucu listeyi genişletebilir:
- ödeme: `ödeme|payment|checkout|stripe|iyzico|billing|fatura|abonelik|subscription`
- migration: `migration|migrat|drop table|veri sil|delete data`
- yetki: `yetki|izin|permission|role|rol |admin|auth`
- kişisel veri: `kişisel veri|kvkk|gdpr|pii|tc kimlik`
- kırıcı değişiklik: `breaking|kırıcı`
- dış servis: `sms|e-posta gönder|send email|webhook`

Risk yolları: `/migrat/i`, `/(^|\/)(auth|permissions?|roles?|acl)[/.\-_]/i`, `/(pay|billing|stripe|checkout)/i`, `/(^|\/)\.env/`.

- [ ] **Step 1: Write the failing tests**

```js
test('missing goals become feature jobs in Goals order', () => {
  const { queue } = buildQueue(list([g('sifre-sifirlama', 'yok', 3), g('arama', 'yok', 1)]), {});
  assert.deepEqual(queue.map(j => j.id), ['sifre-sifirlama', 'arama']);
  assert.match(queue[0].request, /^\/blueprint:feature Şifre sıfırlama .* slug=sifre-sifirlama mod=otomatik$/);
  assert.equal(queue[0].status, 'queued');
  assert.equal(queue[0].attempts, 0);
});
test('half and broken goals carry their open Flow Review findings', () => {
  const { queue } = buildQueue(list([g('ogun', 'hatalı', 2)]), { ogun: ['flows/ogun/2026-12-22-0a1b2c3d.json'] });
  assert.match(queue[0].request, /flows\/ogun\/2026-12-22-0a1b2c3d\.json/);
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
test('riskyPaths flags migrations, auth, payment and env files', () => {
  assert.deepEqual(riskyPaths(['db/migrations/001.sql', 'src/auth/login.ts', 'src/Checkout.tsx', '.env.local', 'src/List.tsx', 'docs/author.md']),
    ['db/migrations/001.sql', 'src/auth/login.ts', 'src/Checkout.tsx', '.env.local']);
});
test('state validation rejects unknown statuses and a running job without a session', () => {
  assert.throws(() => validateAutopilotState(state([job('a', 'bitti')])));
  assert.throws(() => validateAutopilotState(state([job('a', 'running')])));
  assert.doesNotThrow(() => validateAutopilotState(readExample()));
});
test('report summarises counts, branches and what is left to the user', () => {
  const md = renderReport(readExample());
  assert.match(md, /^Biten \d+ · İnceleme \d+ · Duran \d+ · Bekleyen \d+ · Sana kaldı \d+ · Limit beklemesi \d+ kez/m);
  assert.match(md, /## Sana kaldı/);
  assert.match(md, /blueprint\/autopilot-\d{4}-\d{2}-\d{2}/);
});
```

`g`, `list`, `job` ve `state` küçük test yardımcılarıdır. `readExample()` örnek şablonu okur.

- [ ] **Step 2: Run to verify failure.** Run: `node --test tests/autopilot.test.mjs`. Expected: FAIL (modül yok).

- [ ] **Step 3: Implement the module and example template.** `state.json` şeması:

```
{ run, root, base, night_branch, worktree, started_at, consecutive_failures, limit_waits: [{ at, until, minutes }], jobs: Job[] }
```

Doğrulama kuralları:
- `running` veya `waiting_limit` durumundaki iş `session_id` taşımalı.
- `held` durumundaki iş `reason` taşımalı.
- `id` değeri `slugPattern`'e uymalı.

Rapor biçimi:
- Özet satırı. "Sana kaldı" = `held` + `stopped` + `failed` + `needs_review`.
- İş başına tek satır: `- [durum] başlık — dal · model/efor · varsayım N · doğrulanmayan: …`.
- `## Sana kaldı` bölümü, nedenleriyle.

- [ ] **Step 4: Run to verify pass.** Run: `node --test tests/autopilot.test.mjs`. Expected: PASS.

- [ ] **Step 5: Commit.** `git add plugins/blueprint/scripts/lib/autopilot.mjs plugins/blueprint/templates/autopilot-state.example.json tests/autopilot.test.mjs && git commit -m "feat: build the Autopilot queue, risk filter and report"`

---

### Task 2: Claude limit tespiti (`scripts/lib/claude-limit.mjs`)

**Files:**
- Create: `scripts/lib/claude-limit.mjs`
- Create: `tests/fixtures/claude-limit/epoch.jsonl`, `resets-pm.jsonl`, `resets-hhmm.jsonl`, `unknown.jsonl`, `tool-output.jsonl`, `ok.jsonl`
- Test: `tests/claude-limit.test.mjs`

**Interfaces:**
- Produces:
  - `parseEvents(text: string): object[]`: stream-json satırlarını okur. Bozuk satırları atlar.
  - `detectClaudeLimit(events: object[], now: Date): { limited: boolean, resetAt: Date | null }`
  - `backoffMinutes(attempt: number): number`: 0→30, 1→60, 2 ve sonrası→120.
  - `sessionIdOf(events): string | null`: `session_id` alanı olan ilk olayınki.

Yalnızca iki tür olaya bakılır: `type === 'result' && is_error === true` (metin `result` alanında) ve `error` alanı olan `assistant` olayları (metin, mesaj içeriğindeki text bloklarında). Limit metni, `codex-status.mjs`'teki `LIMIT_RE`'nin genişletilmiş haliyle eşleşir: `usage limit|limit reached|hit your limit|rate_limit|rate limit`.

Zaman biçimleri:
- `|<10 haneli epoch>`, örneğin `Claude AI usage limit reached|1766412000`.
- `resets 3pm` veya `resets 3:30pm`, isteğe bağlı `(Europe/Istanbul)` ile. Saat yerel saat olarak okunur. `now`'dan sonraki ilk o saattir.
- `resets 15:00`.

Biçimlerin hiçbiri okunamazsa `resetAt: null` döner.

- [ ] **Step 1: Capture a real limit event if possible.** Limit doluysa, ya da yakın zamanda dolmuşsa, `claude -p "merhaba" --output-format stream-json --verbose` çıktısındaki son olayı `tests/fixtures/claude-limit/real.jsonl`'a kaydet ve aşağıdaki testlere ekle. Ulaşılamıyorsa listedeki fixture'larla devam et ve teslim raporunda "gerçek limit çıktısıyla doğrulanmadı" yaz.

- [ ] **Step 2: Write the failing tests**

```js
const now = new Date('2026-12-22T10:00:00');
test('epoch reset time is read', () => {
  assert.equal(detectClaudeLimit(fx('epoch'), now).resetAt.getTime(), 1766412000 * 1000);
});
test('a 3pm reset is today at 15:00 local time', () => {
  assert.equal(detectClaudeLimit(fx('resets-pm'), now).resetAt.getHours(), 15);
});
test('a reset hour already past is tomorrow', () => {
  const r = detectClaudeLimit(fx('resets-hhmm'), new Date('2026-12-22T16:00:00')).resetAt;
  assert.equal(r.getDate(), 23);
});
test('an unreadable limit message is still a limit', () => {
  assert.deepEqual(detectClaudeLimit(fx('unknown'), now), { limited: true, resetAt: null });
});
test('tool output mentioning a rate limit is not a limit', () => {
  assert.equal(detectClaudeLimit(fx('tool-output'), now).limited, false);
});
test('backoff doubles from 30 minutes up to 120', () => {
  assert.deepEqual([0, 1, 2, 5].map(backoffMinutes), [30, 60, 120, 120]);
});
test('session id comes from the first event that has one', () => {
  assert.equal(sessionIdOf(fx('ok')), 'sess-ok-1');
});
```

`fx(name)` fixture'ı okur ve `parseEvents` ile çözer.

- [ ] **Step 3: Run to verify failure.** Run: `node --test tests/claude-limit.test.mjs`. Expected: FAIL.
- [ ] **Step 4: Implement.**
- [ ] **Step 5: Run to verify pass.** Expected: PASS.
- [ ] **Step 6: Commit.** `git commit -m "feat: detect Claude usage limits and reset times"` (yalnızca bu task'ın dosyaları).

---

### Task 3: Çalışma kopyası, dallar ve durum eşitleme (`scripts/lib/autopilot-workspace.mjs`)

**Files:**
- Create: `scripts/lib/autopilot-workspace.mjs`
- Test: `tests/autopilot-workspace.test.mjs`

**Interfaces:**
- Consumes: `stateDirectory`, `readState` (`plugins/blueprint/scripts/lib/state.mjs`), `riskyPaths` (Task 1).
- Produces:
  - `stateTracked(root): boolean`: `.claude/blueprint/` altında git'in izlediği dosya var mı.
  - `uncommitted(root): string[]`: `git status --porcelain` satırları.
  - `ensureWorktree(root, base, date): { worktree: string, night: string }`
    - Çalışma kopyasının konumu: `<root>/../<repo-adı>-autopilot`.
    - Gece dalı `blueprint/autopilot-<date>` yoksa `base`'den açılır, varsa yeniden kullanılır.
    - Çalışma kopyası varsa yeniden kullanılır ve gece dalına geçilir.
  - `startJob(worktree, night, slug): string`: Gece dalının ucundan `blueprint/<slug>` açar ya da var olana geçer. Dal adını döndürür.
  - `isDirty(worktree): boolean`
  - `saveWip(worktree, slug): boolean`: Kalan değişiklikleri `wip: autopilot <slug>` commit'i olarak kaydeder. Değişiklik yoksa false döner.
  - `changedPaths(worktree, night, branch): string[]`: `git diff --name-only night...branch`.
  - `mergeJob(worktree, night, branch): 'merged' | 'conflict'`: Gece dalına `--no-ff` ile birleştirir. Çakışmada `git merge --abort` yapar.
  - `syncIn(root, worktree): void` ve `syncOut(root, worktree, { slug?: string, goals?: boolean }): void`: Global Constraints'teki sapma notunda anlatılan dosya listesiyle çalışır. jsonl dosyalarına yalnızca yeni satırlar eklenir: çalışma kopyasındaki satır sayısı ile son eşitlemede kaydedilen sayı karşılaştırılır. Sayaç `autopilot/sync.json`'da tutulur.

- [ ] **Step 1: Write the failing tests.** Her test, `mkdtempSync` içinde iki commit'li geçici bir git deposu kurar. `.gitignore` dosyasında `.claude/` bulunur.

```js
test('the worktree and night branch are created from the base tip and reused', () => { /* iki kez çağır; aynı yol, aynı dal, base'in HEAD'i */ });
test('uncommitted user changes stay untouched and are reported', () => { /* root'ta değişiklik; uncommitted() onu döndürür; worktree'de görünmez; root'taki dosya aynen durur */ });
test('a tracked blueprint state is detected', () => { /* .claude/blueprint/profile.md'yi git add -f; stateTracked → true */ });
test('a job branch starts at the night tip and is merged with --no-ff', () => { /* startJob, commit, mergeJob → 'merged'; gece dalında merge commit'i, iki ebeveyn */ });
test('a conflicting merge is aborted and leaves the night branch unchanged', () => { /* iki iş aynı satırı değiştirir; ikincisi 'conflict'; gece dalının HEAD'i değişmez, worktree temiz */ });
test('leftover changes are saved as a wip commit on the job branch', () => { /* saveWip → true, son commit mesajı 'wip: autopilot <slug>', isDirty → false */ });
test('changedPaths lists only the job branch changes', () => {});
test('syncIn copies profile, notes, goals and flows; syncOut brings back the feature and only new metric lines', () => {
  /* metrics.jsonl kopyada 1 → 3 satır; syncOut sonrası root'ta tam 2 yeni satır; ikinci syncOut satır eklemez */
});
```

Not: Gövdeler test adıyla birlikte yorumdaki koşulları doğrular. Kurucu, mevcut testlerdeki gibi `spawnSync('git', …)` kullanır.

- [ ] **Step 2: Run to verify failure.** Run: `node --test tests/autopilot-workspace.test.mjs`. Expected: FAIL.
- [ ] **Step 3: Implement.** Bütün git çağrıları `spawnSync('git', ['-C', dir, …])` ile yapılır, kabuk kullanılmaz. Başarısız git çağrısı, komutu ve stderr'in ilk satırını içeren bir `Error` fırlatır.
- [ ] **Step 4: Run to verify pass.** Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "feat: manage the Autopilot worktree, night branch and state sync"`

---

### Task 4: Sahte `claude` ikilisi

**Files:**
- Create: `tests/fixtures/fake-claude.mjs`

**Interfaces:**
- Produces: Çalıştırıcının `BLUEPRINT_CLAUDE_BIN` ile çağırdığı ve `claude -p` gibi davranan bir betik. Aldığı argümanları `FAKE_MARKER` dosyasına satır satır ekler.

`FAKE_MODE` ortam değişkeni davranışı belirler. Birden fazla çağrı için virgülle ayrılır, her çağrı sıradakini tüketir. Sayaç `FAKE_MARKER + '.n'` dosyasında tutulur.

| Mod | Davranış |
| --- | --- |
| `ok` | `session_id` taşıyan init olayı. İstemdeki `slug=` değeriyle `.claude/blueprint/features/<slug>/result.json` (`outcome: "done"`, `mode: "otomatik"`, `assumptions: 2`). İş dalına `src/<slug>.txt` commit'i. Sonuç olayı. Çıkış 0. |
| `stopped` | `ok` gibi, ama `outcome: "stopped"`, `stop_reason: "onay gerekiyor: ödeme"` ve commit yok. |
| `risky` | `ok` gibi, ama commit `db/migrations/<slug>.sql`. |
| `limit` | `is_error` sonuç olayı, `Claude AI usage limit reached\|<şimdi+1 sn epoch>`. Çıkış 1. |
| `crash` | Hiçbir şey yazmadan çıkış 1. |
| `dirty` | Dosya değiştirir, commit etmez, sonuç yazmaz. Çıkış 1. |
| `goals` | Kopyadaki `goals/list.json`'da ilk `yok` hedefi `var` yapar. Çıkış 0. |
| `hang` | `FAKE_HANG_MS` boyunca bekler (Ctrl-C testi için). |

- [ ] **Step 1: Write the fixture.** Bu task'ın kendi testi yoktur. Task 5'in testleri onu kullanır. Commit Task 5'le birlikte yapılır.

---

### Task 5: Çalıştırıcı (`scripts/autopilot.mjs`)

**Files:**
- Create: `scripts/autopilot.mjs`
- Test: `tests/autopilot-runner.test.mjs`

**Interfaces:**
- Consumes: Task 1, 2 ve 3'ün tamamı. `scripts/goal-status.mjs` (Goals planı).
- Produces:
  - CLI: `node scripts/autopilot.mjs --root <proje> [--base <dal>] [--dry-run]`.
  - Çıkış kodları: `0` kuyruk bitti; `2` zaten çalışıyor; `3` üst üste 3 hata; `4` başlatılamadı (Windows, `.claude/blueprint` izleniyor, profil veya Goals listesi yok); `130` Ctrl-C.
  - `--dry-run`: Kuyruğu ve tutulanları kısa liste olarak yazar, `state.json`'u oluşturmaz, başka hiçbir şey yapmaz. Task 6 bunu kullanır.
  - Ortam değişkenleri (testler için): `BLUEPRINT_CLAUDE_BIN`, `BLUEPRINT_AUTOPILOT_NO_SLEEP=1` (beklemeler 0 ms), `BLUEPRINT_AUTOPILOT_NO_CAFFEINATE=1`.

Döngü:
1. Başlangıç kontrolleri (çıkış 4 durumları).
2. Kilidi al.
3. macOS'ta `caffeinate -i` altında kendini yeniden çalıştır. Yeniden çalışan süreç `BLUEPRINT_AUTOPILOT_CAFFEINATED=1` taşır, böylece döngüye girmez.
4. `ensureWorktree`, sonra `state.json`'u oku ya da oluştur. Yoksa kuyruk `goal-status.mjs` ile güncellenmiş `list.json`'dan ve `buildQueue`'dan kurulur.
5. Sıradaki iş seçilir: önce `running` veya `waiting_limit` olan, yoksa ilk `queued` olan.
6. `syncIn`, ardından `startJob` (yeni işte) ya da sürdürme (`--resume <session_id>`).
7. `claude` çalıştırılır. İlk `session_id` hemen duruma yazılır.
8. Sonuç değerlendirilir:
   - **Limit:** `waiting_limit` ve `limit_waits` kaydı. `resetAt` + 2 dakika ya da `backoffMinutes` kadar beklenir, sonra 6. adıma dönülür.
   - **`result.json` işin başlangıcından yeni ve `done`:** `changedPaths` → `riskyPaths` doluysa `needs_review`. Değilse `mergeJob`: `merged` ise `done`, `conflict` ise `needs_review`.
   - **`result.json` `stopped`:** `stopped`.
   - **Sonuç yok veya çöküş:** `attempts < 1` ise yeniden dene. `--resume` "session not found" benzeri bir hatayla düşerse yeni oturumla dene. Aksi halde `failed`.
   - **Her durumda:** `isDirty` ise `saveWip`. Ardından gece dalına geç, `syncOut`, `consecutive_failures` güncelle, `report.md` yaz.
9. Kuyruk boşsa: `claude -p "/blueprint:goals mod=otomatik"` (Haiku/low), `syncOut({ goals: true })`, `buildQueue`. Yeni iş yoksa `measure.mjs record-autopilot` çalıştırılır ve çıkılır.

`claude` argümanları (dizi, kabuk yok):

```
-p <istem> --output-format stream-json --verbose --model <m> --effort <e> --permission-mode auto
--allowedTools Read Edit Write Glob Grep Agent "Bash(git status:*)" "Bash(git diff:*)" "Bash(git add:*)" "Bash(git commit:*)" "Bash(git log:*)" "Bash(node:*)" "Bash(npm:*)" "Bash(npx:*)" "Bash(pnpm:*)" "Bash(yarn:*)" …config.allowedTools
--disallowedTools AskUserQuestion "Bash(git push:*)" "Bash(git merge:*)" "Bash(git rebase:*)" "Bash(git checkout:*)" "Bash(git switch:*)" "Bash(gh:*)"
```

`config.allowedTools`, isteğe bağlı `.claude/blueprint/autopilot/config.json` dosyasından okunan bir dizi. Projeye özgü test komutları içindir (benim kararım: profildeki komutları ayrıştırmak yerine açık bir liste). Sürdürmede `--resume <id>` eklenir ve istem şudur: `Limit yenilendi. Aynı Blueprint işine kaldığın yerden, otomatik modda devam et.`

`runner.log`'a yalnızca olay satırları yazılır: `<ISO> <slug> <olay>`.

- [ ] **Step 1: Write the failing tests.** Her test geçici bir proje deposu kurar: `.claude/blueprint/` altında profil, notlar ve iki `yok` hedefli `goals/list.json` bulunur, `.gitignore`'da `.claude/` vardır. Çalıştırıcı `BLUEPRINT_AUTOPILOT_NO_SLEEP=1 BLUEPRINT_AUTOPILOT_NO_CAFFEINATE=1` ile çalıştırılır.

```js
test('two finished jobs are merged into the night branch and reported', () => {
  const r = run('ok,ok,goals');           // iki iş, sonra Goals güncellemesi; yeni iş yok
  assert.equal(r.status, 0);
  assert.deepEqual(jobs().map(j => j.status), ['done', 'done']);
  assert.equal(mergesOnNight(), 2);
  assert.match(report(), /^Biten 2 /m);
  assert.ok(existsSync(join(userState, 'features', 'sifre-sifirlama', 'result.json')));
});
test('a limit waits and resumes the same session', () => {
  run('limit,ok,ok,goals');
  assert.match(calls()[1], /--resume sess-/);
  assert.equal(state().limit_waits.length, 1);
  assert.equal(jobs()[0].status, 'done');
});
test('a crash is retried once in the same session, then marked failed', () => {
  run('crash,crash,ok,goals');
  assert.equal(jobs()[0].status, 'failed');
  assert.equal(jobs()[1].status, 'done');
});
test('a stale result.json does not count as done', () => { /* eski tarihli result.json önceden yazılı; 'crash,crash' → failed */ });
test('a risky diff is kept off the night branch as needs_review', () => {
  run('risky,ok,goals');
  assert.equal(jobs()[0].status, 'needs_review');
  assert.equal(mergesOnNight(), 1);
});
test('leftover changes from a failed job become a wip commit and the run goes on', () => {
  run('dirty,dirty,ok,goals');
  assert.match(lastCommitOn('blueprint/sifre-sifirlama'), /^wip: autopilot sifre-sifirlama/);
});
test('three failures in a row stop the runner', () => { /* üç yok hedef; 'stopped,stopped,stopped' → çıkış 3 */ });
test('limit waits do not count as failures', () => { /* 'limit,limit,limit,ok,...' → çıkış 0, consecutive_failures 0 */ });
test('a restart resumes the running job with its session id', () => {
  /* 'hang' ile başlat, init olayından sonra SIGINT gönder → çıkış 130, durum running + session_id;
     yeniden 'ok,ok,goals' → ilk çağrıda --resume <aynı id> */
});
test('a second runner exits while the first is alive', () => { /* hang + ikinci çalıştırıcı → çıkış 2 */ });
test("a dead runner's lock is taken over", () => { /* var olmayan pid'li kilit dosyası → normal çalışır */ });
test('every claude call is in auto mode and cannot ask or push', () => {
  run('ok,ok,goals');
  for (const c of calls()) {
    assert.match(c, /--permission-mode auto/);
    assert.match(c, /--disallowedTools.*AskUserQuestion.*Bash\(git push:\*\)/);
    assert.doesNotMatch(c, /dangerously/);
  }
  assert.match(calls()[0], /--model sonnet --effort medium/);
  assert.match(calls().at(-1), /--model haiku --effort low/);
});
test('a tracked blueprint state stops before anything runs', () => { /* çıkış 4, marker yok */ });
test('--dry-run prints the queue and writes nothing', () => { /* çıkış 0, state.json yok, marker yok, çıktıda iki hedef */ });
```

- [ ] **Step 2: Run to verify failure.** Run: `node --test tests/autopilot-runner.test.mjs`. Expected: FAIL.
- [ ] **Step 3: Implement `scripts/autopilot.mjs`.** `claude` sürecini `spawn` ile başlat ve stdout'u satır satır oku, böylece `session_id` iş bitmeden yazılabilir. SIGINT'te alt süreci sonlandır, durumu yaz, kilidi bırak ve 130 ile çık. Beklemeler kesilebilir `setTimeout` ile yapılır. Uzun beklemede, uyandıktan sonra hedef zamana bakılır, gecikme olabilir.
- [ ] **Step 4: Run to verify pass.** Expected: PASS. Ardından `npm test`: tamamı PASS.
- [ ] **Step 5: Commit.** `git add scripts/autopilot.mjs tests/autopilot-runner.test.mjs tests/fixtures/fake-claude.mjs && git commit -m "feat: run Blueprint Autopilot jobs unattended across usage limits"`

---

### Task 6: Komutlar — `/blueprint:autopilot`, Feature ve Goals otomatik modu

**Files:**
- Create: `commands/autopilot.md`
- Modify: `commands/feature.md`, `commands/goals.md`, `templates/card.md`, `templates/result.example.json`, `scripts/session-lock.mjs`
- Test: `tests/claude-structure.test.mjs`, `tests/claude-session-lock.test.mjs`

**Interfaces:**
- Consumes: Task 5'in CLI'ı (`--dry-run`) ve çıkış kodları.
- Produces: `mod=otomatik` sözleşmesi:
  - Feature, istemdeki `slug=<slug>` değerini kullanır.
  - Çalıştırıcının açtığı dalda kalır.
  - `features/<slug>/result.json`'a `mode: "otomatik"`, `assumptions: <n>` ve gerekirse `stop_reason` yazar.

`commands/autopilot.md`:
- Frontmatter: `model: haiku`, `effort: low`, `allowed-tools: Read, Bash`.
- Gövde:
  - Profil veya Goals listesi yoksa `/blueprint:build` ya da `/blueprint:goals` önerip durur.
  - `node "<PLUGIN_ROOT>/scripts/autopilot.mjs" --root "<PROJECT_ROOT>" --dry-run` komutunu çalıştırıp kuyruğu ve tutulanları gösterir.
  - `kuru` argümanında burada durur.
  - Aksi halde kullanıcının terminalde çalıştıracağı tek satırlık komutu verir. Komutu kendisi başlatmaz.
  - Kullanıcıya şunları kısaca söyler: rapor yolu, gece dalı, Ctrl-C ile durdurma ve yeniden başlatınca sürdürme.

`commands/feature.md`'ye `## Automatic mode (mod=otomatik)` bölümü eklenir. Tasarımın 3. bölümündeki kurallar, İngilizce ve madde madde:
- Model kontrolü yoktur, yalnızca raporlanır.
- Soru sorulmaz. Önerilen cevap seçilir. Öneri yoksa en dar ve geri alınabilir seçenek seçilir. Seçimler kartın `Varsayımlar` bölümüne yazılır.
- `mock.html` hazırlanır, önerilen seçenek seçilir, önizleme açılmaz.
- Kart otomatik onaylanır.
- Risk kategorisi, cross-stack veya large kapsam çıkarsa iş uygulanmadan `stopped` olur ve `stop_reason` yazılır.
- Mevcut dal değiştirilmez. Yalnızca işin dosyaları commit'lenir. Push, merge ve PR yapılmaz. Harici Codex işi başlatılmaz.
- `measure.mjs record` aynen çalıştırılır.
- Cevapsız kalan karar işi `stopped` yapar.

Ayrıca mevcut "Ask once about committing" satırına şu ek gelir: "except in automatic mode".

`commands/goals.md`'ye `## Automatic mode` bölümü eklenir: yalnızca güncelleme modu, soru yok, devir ve `start_session` yok, `list.json` ve çalıştırma kaydı yazılır, `record-goals` çalıştırılır.

`templates/card.md`'de `AÇIK SORU` satırının üstüne `## Varsayımlar` bölümü eklenir: `- <soru> → <seçilen> (diğerleri: …; neden: …)`.

`templates/result.example.json`'a `"mode": "etkileşimli"` alanı eklenir.

`session-lock.mjs`'te `parseCommand` regex'ine `autopilot` eklenir. `goals` zaten Goals planıyla eklenmiştir, değilse o da eklenir.

- [ ] **Step 1: Write the failing tests.**

```js
// claude-structure.test.mjs
test('autopilot command runs the dry run and never starts the runner itself', () => {
  const c = read('commands/autopilot.md');
  assert.equal(field(frontmatter(c), 'model'), 'haiku');
  assert.equal(field(frontmatter(c), 'effort'), 'low');
  assert.match(c, /autopilot\.mjs.*--dry-run/);
});
test('feature and goals define an automatic mode without questions or pushes', () => {
  const f = read('commands/feature.md');
  assert.match(f, /## Automatic mode \(mod=otomatik\)/);
  assert.match(f, /Varsayımlar/);
  assert.match(f, /stop_reason/);
  assert.match(f, /never push|no push/i);
  assert.match(read('commands/goals.md'), /## Automatic mode/);
  assert.match(read('templates/card.md'), /## Varsayımlar/);
});
// claude-session-lock.test.mjs
test('parseCommand recognises autopilot', () => {
  assert.deepEqual(parseCommand('/blueprint:autopilot kuru'), { command: 'autopilot', args: 'kuru' });
});
```

Mevcut `both hosts share one policy …` testindeki komut/model tablosuna `autopilot: haiku/low` eklenir. Bu test yalnızca Claude komutları için kontrol yapıyorsa: Codex karşılığı olmadığı için `autopilot` o testin Codex kısmından hariç tutulur.

- [ ] **Step 2: Run to verify failure.** Run: `node --test tests/claude-structure.test.mjs tests/claude-session-lock.test.mjs`. Expected: FAIL.
- [ ] **Step 3: Write the command and doc changes.**
- [ ] **Step 4: Run to verify pass.** Ardından `npm test`: tamamı PASS.
- [ ] **Step 5: Commit.** `git commit -m "feat: add /blueprint:autopilot and automatic Feature and Goals modes"`

---

### Task 7: Ölçüm, ortak kural ve belgeler

**Files:**
- Modify: `scripts/measure.mjs`, `plugins/blueprint/scripts/review-stats.mjs`, `plugins/blueprint/workflow.md`, `README.md`
- Test: `tests/claude-measure.test.mjs`, `tests/review-stats.test.mjs`

**Interfaces:**
- Consumes: `validateAutopilotState` (Task 1).
- Produces: `measure.mjs record-autopilot --root <proje> --run autopilot/state.json --unmeasured`. Doğrulanmış durumdan şu satırı `autopilot.jsonl`'a ekler: `{ run, night_branch, jobs_total, counts: {durum: n}, limit_waits, limit_wait_minutes, recorded_at, plugin_sha }`. Diğer jsonl dosyalarına yazmaz.
- Produces: `reviewStats(lines, since)` çıktısına `byMode: { etkileşimli: bySize(...), otomatik: bySize(...) }` eklenir. `mode` alanı olmayan satır `etkileşimli` sayılır. `comparison` da aynı şekilde moda göre ayrılır: `comparison.byMode.<mod>.before/after`. Mevcut alanlar değişmez.

- [ ] **Step 1: Write the failing tests.**

```js
test('record-autopilot appends one summary row to autopilot.jsonl only', () => {
  /* örnek state; çağrı sonrası autopilot.jsonl 1 satır, counts.done ve limit_wait_minutes doğru; metrics.jsonl yok */
});
test('record-autopilot rejects an invalid state', () => { /* status: 'bitti' → hata */ });
// review-stats.test.mjs
test('automatic and interactive features are compared separately', () => {
  const r = reviewStats([row({ size: 'small' }), row({ size: 'small', mode: 'otomatik' })]);
  assert.equal(r.byMode.etkileşimli.small.count, 1);
  assert.equal(r.byMode.otomatik.small.count, 1);
});
```

- [ ] **Step 2: Run to verify failure.** Expected: FAIL.
- [ ] **Step 3: Implement.** `measure.mjs`'te `record-autopilot` dalı eklenir. Kullanım mesajı da güncellenir. `review-stats.mjs`'te `byMode` eklenir. `commands/feature-review.md` metnine şu cümle eklenir: "Compare automatic and interactive runs separately (`byMode`)."
- [ ] **Step 4: Update docs.**
  - `workflow.md` giriş cümlesine Autopilot eklenir. "Model selection" bölümüne tek bir cümle eklenir: Autopilot otomatik modda model onayı istemez, Feature işleri Sonnet/medium, Goals güncellemesi Haiku/low çalışır ve seçim raporda gösterilir.
  - README tablosuna `/blueprint:autopilot` satırı eklenir.
  - README'ye kısa bir "Autopilot" bölümü eklenir:
    - Önce `/blueprint:goals` çalıştırılmalı.
    - Terminal komutu.
    - Gece dalı ve "main'e dokunmaz" kuralı.
    - Riskli işler kuyruğa alınmaz.
    - Rapor yolu.
    - Ctrl-C ve sürdürme.
    - Windows desteklenmez.
- [ ] **Step 5: Run.** Run: `npm test`. Expected: tamamı PASS.
- [ ] **Step 6: Commit.** `git commit -m "feat: measure Autopilot runs and document Autopilot"`

---

### Task 8: Uçtan uca doğrulama

- [ ] **Step 1:** `npm test`. Expected: tamamı PASS.
- [ ] **Step 2:** `examples/sample-app` kopyası üzerinde, gerçek `claude` yerine sahte ikiliyle tam bir gece akışı çalıştırılır: `BLUEPRINT_CLAUDE_BIN=tests/fixtures/fake-claude.mjs FAKE_MODE=ok,limit,ok,risky,goals`. Sonra şunlar kontrol edilir: rapor, gece dalı (`git log --graph`), kullanıcının kopyasının dokunulmadan kaldığı (`git status`) ve `autopilot.jsonl` satırı.
- [ ] **Step 3:** Kullanıcı onay verirse gerçek `claude` ile tek işlik bir deneme yapılır. Örnek projede, Goals listesinde tek bir küçük `yok` hedef bulunur. `--permission-mode auto` ile izin reddi olup olmadığı, `session_id` yakalanması ve `result.json` yazılması doğrulanır. Gerçek limit çıktısı Task 2'de yakalanamadıysa bu da raporda açıkça belirtilir.
- [ ] **Step 4:** Teslim raporunda doğrulananlar ve doğrulanamayanlar ayrı listelenir.
