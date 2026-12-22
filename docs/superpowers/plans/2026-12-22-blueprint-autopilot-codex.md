# Blueprint Autopilot — Codex desteği — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Aynı Autopilot çalıştırıcısının `--host codex` ile Codex projelerinde (`.codex/blueprint/`) çalışması: her iş `codex exec` ile güvenlik kutusunda yapılır, commit'i çalıştırıcı atar, Codex limiti beklenir ve `codex exec resume` ile sürülür; Codex'te `$blueprint:autopilot` skill'i ve Feature/Goals skill'lerinde otomatik mod.

**Architecture:** Çalıştırıcı (`autopilot.mjs` ve yardımcıları) Codex eklentisinin de kurduğu `plugins/blueprint/scripts/` altına taşınır. Claude'a özgü her şey (CLI argümanları, olay akışı, limit ayrıştırma, modeller, istek metni, durum klasörü, ölçüm betiği) yeni `lib/autopilot-host.mjs`'teki iki host nesnesinin arkasına alınır: `claude` ve `codex`. Döngü, kuyruk, gece dalı, risk ve birleştirme kuralları ortak kalır. Codex'te Feature commit atamadığı için çalıştırıcı, temiz biten işi kendisi commit'ler.

**Tech Stack:** Node.js ≥ 22, ESM (`.mjs`), `node:test` + `node:assert/strict`, bağımlılık yok. Git CLI. codex-cli 0.179.0. Testler: `npm test`.

**Spec:** `docs/superpowers/specs/2026-12-22-blueprint-autopilot-codex-design.md` (temel: `docs/superpowers/specs/2026-12-22-blueprint-autopilot-design.md`)

## Global Constraints

- Claude host'unun davranışı değişmez. Mevcut Claude Autopilot testlerinin hepsi (yalnızca dosya yolları güncellenerek) geçmeye devam eder. `--host` verilmezse host `claude`'dur.
- `--dangerously-bypass-approvals-and-sandbox`, `--approve-for-me`, `danger-full-access`, `--cloud`, `--remote`, `codex exec --worktree` hiçbir yerde kullanılmaz.
- Her `codex exec` çağrısı (yeni ve `resume`) kutuyu `-c 'sandbox_mode="workspace-write"'` ile, ağı `-c 'sandbox_workspace_write.network_access=false'` ile, yazılabilir kökü `-c 'sandbox_workspace_write.writable_roots=["<wt>/.codex/blueprint"]'` ile verir. (`codex exec resume` `-s` ve `-C` kabul etmez; bu yüzden ikisi de `-c` ve süreç `cwd`'si ile verilir.)
- Codex'e commit, push, merge veya ağ izni verilmez. Codex işi commit'lenecekse commit'i çalıştırıcı atar: mesaj `feat: <başlık>` + boş satır + `Blueprint Autopilot (Codex) · <slug>`, `--no-verify` ve `core.hooksPath=/dev/null` ile; proje kancaları Codex'in yazdığı kod üzerinde kutu dışında çalışmasın diye atlanır.
- Commit ve `wip:` kayıtlarından hariç tutulan durum klasörleri her iki host'ta da ikisi birden: `.claude/blueprint` ve `.codex/blueprint`.
- Codex modelleri: Feature `gpt-6.2-sol` / `medium` (gerekçe `Feature işi: uygulama ve test, orta kapsam`), Goals `gpt-6-luna` / `low`. Model reddedilirse (`model_not_found`, `model_not_in_accessible_catalog`, `not supported when using Codex`) aynı çağrı bir kez `-m` olmadan tekrarlanır, deneme hakkından düşmez; o gecenin geri kalanında `-m` verilmez ve iş kaydına model `Codex varsayılanı` yazılır.
- Codex istek metni `$blueprint:feature …` ile başlar ve hemen ardından şu satırı taşır: `Önce <plugin-root>/skills/feature/SKILL.md dosyasını oku ve ona göre çalış.` (Goals için `$blueprint:goals mod=otomatik` ve `skills/goals/SKILL.md`.) `<plugin-root>` mutlak yoldur.
- Limit: `codex-limit.mjs`'teki `detectLimit` yalnızca Codex'in kendi hata satırlarına bakar; araç çıktısındaki "rate limit" sayılmaz. Bekleme kuralları (okunan saat +2 dk, okunamayan 30/60/120 dk, geçmiş saat = okunamaz, 3 hızlı sonuçsuz hata = olası limit) temel tasarımdaki gibi ve ortak koddadır.
- Codex skill dosyalarında `codex exec`, `run-codex.mjs` ve `CLAUDE_PLUGIN_ROOT` metinleri geçmez (mevcut yapı testi).
- Durum dosyaları `stateDirectory` / `readState` / `appendMetric` ile okunur ve yazılır; `stateDirectory`'nin `host` parametresi `'claude'` ya da `'codex'` verilir.
- Kullanıcıya dönük metinler Türkçe, skill/komut gövdeleri mevcut dosyalar gibi İngilizce.
- Her commit mesajı şu satırla biter: `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`
- Gerçek `claude` veya `codex` hiçbir testte ve hiçbir görevde çalıştırılmaz; Task 8'in son adımı hariç, o da kullanıcı onayıyla.

**Bilinçli istisna:** `tests/structure.test.mjs`'teki `only the active Codex session can write code through Blueprint` testi, Codex eklentisinde Blueprint'in dışarıdan `codex exec` ile kod yazdırmamasını korur. Autopilot bu kuralın bilinçli ve tek istisnasıdır: kullanıcı açıkça istedi, yalnızca kullanıcının elle başlattığı terminal komutuyla çalışır ve hiçbir skill onu başlatmaz. Test korunur (skill metinlerinde `codex exec` geçmez); Task 7 bu istisnayı testin yanına bir yorum satırıyla yazar.

## Son incelemede değişen kararlar

Aşağıdaki kurallar, bu plandaki eski metinlerle çeliştiği yerde geçerlidir:

- Codex host'unda çalıştırıcının git işlemleri proje kancalarını çalıştırmaz. `commitJob` `'hook-failed'` yerine yalnızca başka commit hatalarında `'failed'` döner; iş `needs_review`, neden `commit atılamadı`.
- Diğer host'un çalıştırıcısı aynı projede canlıysa çalıştırıcı çıkış 2 ile durur.
- Her Codex çağrısı `-c mcp_servers={}` ve `-c approval_policy="never"` taşır. `{}` değerinin kullanıcı ayarını gerçekten temizlediği Task 8 Step 3'te doğrulanır.
- Çıkış 0 ve son hatadan sonra gelen `turn.completed`, çağrıyı başarılı sayar: limit ya da model reddi aranmaz.
- Model reddi model adına göre hatırlanır; Feature modelinin reddi Goals modelini etkilemez.

## Review Focus

- **Codex hesabı Sol modelini kabul etmez:** İlk çağrı model hatasıyla biter; aynı iş bir kez `-m` olmadan sürer, deneme hakkı 0 kalır, sonraki işler de `-m`'siz başlar, raporda `Codex varsayılanı` görünür. → Task 5 testi `a rejected codex model falls back to the account default once`.
- **Codex limit hatası `--json` akışında `turn.failed` olayı olarak gelir, stderr'de değil:** Limit yine tanınır, bekleme yapılır ve aynı `thread_id` ile `resume` edilir. → Task 3 testi `a limit inside a turn.failed event is detected` ve Task 5 testi `a codex limit waits and resumes the same thread`.
- **Codex işi `done` yazar ama projenin commit kancası başarısız olur:** İş `needs_review` olur, değişiklikler `wip:` commit'iyle saklanır, gece dalına girmez, sonraki iş temiz çalışma kopyasıyla başlar. → Task 4 testi `a failing commit hook leaves the job uncommitted for saveWip` ve Task 5 testi `a codex job whose commit hook fails needs review`.
- **Aynı projede hem `.claude/blueprint` hem `.codex/blueprint` varken Codex host'u çalışır:** Yalnızca `.codex/blueprint` okunur/yazılır; `.claude/blueprint` dokunulmadan kalır ve commit'lere girmez. → Task 5 testi `the codex host leaves .claude/blueprint untouched`.
- **Codex host'unun durum klasörü git'te izleniyor:** Çalıştırıcı hiçbir şey yapmadan çıkış 4 ile durur ve `.codex/blueprint`'i adıyla söyler. → Task 5 testi `a tracked .codex/blueprint stops the codex host`.

---

### Task 1: Çalıştırıcıyı `plugins/blueprint/scripts/` altına taşı

Davranış değişikliği yok; yalnızca dosya yerleri ve içe aktarmalar.

**Files:**
- Move (`git mv`): `scripts/autopilot.mjs` → `plugins/blueprint/scripts/autopilot.mjs`; `scripts/lib/autopilot-runner.mjs`, `scripts/lib/autopilot-workspace.mjs`, `scripts/lib/claude-limit.mjs` → `plugins/blueprint/scripts/lib/`
- Create: `plugins/blueprint/scripts/lib/codex-limit.mjs`
- Modify: `scripts/lib/codex-status.mjs`, `commands/autopilot.md`, `tests/autopilot-runner.test.mjs`, `tests/autopilot-workspace.test.mjs`, `tests/claude-limit.test.mjs`, `tests/claude-structure.test.mjs` (gerekirse), README/workflow içindeki yol geçişleri

**Interfaces:**
- Produces: `plugins/blueprint/scripts/autopilot.mjs` (aynı CLI). `codex-limit.mjs` exports: `LIMIT_RE`, `MODEL_REJECTED_RE` (`/model_not_found|model_not_in_accessible_catalog|not supported when using Codex/i`), `errorLines(output: string): string`, `detectLimit(output: string, now?: Date): { limited: boolean, resetAt: Date|null }`, `modelRejected(output: string): boolean` (errorLines üzerinde `MODEL_REJECTED_RE`).
- `scripts/lib/codex-status.mjs` `errorLines` ve `detectLimit`'i `../../plugins/blueprint/scripts/lib/codex-limit.mjs`'ten içe aktarıp yeniden dışa aktarır; `markLimited`, `isAvailable`, `readStatus`, `codexTimeoutMs` yerinde kalır.

- [ ] **Step 1:** `git mv` ile dört dosyayı taşı. İçe aktarmaları düzelt: `../plugins/blueprint/scripts/lib/…` → `./lib/…`, `../../plugins/blueprint/scripts/lib/…` → `./…`. `GOAL_STATUS` artık `join(dirname(<lib>), '..', 'goal-status.mjs')`.
- [ ] **Step 2:** `MEASURE` sabitine dikkat: taşınınca `dirname(SCRIPT)` Codex'in `measure.mjs`'ini gösterir. Claude ölçüm betiği `join(dirname(SCRIPT), '..', '..', '..', 'scripts', 'measure.mjs')` olur (Task 2'de host'a taşınacak).
- [ ] **Step 3:** `codex-limit.mjs`'i oluştur (yukarıdaki imzalar; gövdeler `codex-status.mjs`'teki mevcut koddan taşınır) ve `codex-status.mjs`'i yeniden dışa aktaracak şekilde düzelt. `tests/claude-codex-status.test.mjs` ve `tests/claude-run-codex.test.mjs` değişmeden geçmeli.
- [ ] **Step 4:** `commands/autopilot.md`'deki iki komut yolunu `<PLUGIN_ROOT>/plugins/blueprint/scripts/autopilot.mjs` yap. Testlerdeki `runner`, `fake` dışı yolları ve içe aktarmaları güncelle. Eski `scripts/autopilot.mjs` yolunda yönlendirme bırakma.
- [ ] **Step 5:** Yeni `tests/codex-limit.test.mjs`'e tek test ekle: `test('modelRejected reads only codex error lines')` — `modelRejected('ERROR: …"code":"model_not_found"…')` true; `modelRejected('FAIL model_not_found.test.ts')` false.
- [ ] **Step 6:** Çalıştır: `npm test`. Beklenen: 250 test, hepsi geçer (249 + 1).
- [ ] **Step 7:** Commit: `refactor: move the Autopilot runner into the plugin scripts`

### Task 2: Host katmanı — Claude host'unu ayır

Davranış değişikliği yok. Claude'a özgü her şey host nesnesine taşınır; döngü `ctx.host` kullanır.

**Files:**
- Create: `plugins/blueprint/scripts/lib/autopilot-host.mjs`, `tests/autopilot-host.test.mjs`
- Modify: `plugins/blueprint/scripts/autopilot.mjs`, `lib/autopilot-runner.mjs`, `lib/autopilot-workspace.mjs`, `lib/autopilot.mjs` (yalnızca `buildQueue` parametresi)

**Interfaces:**
- Produces, `autopilot-host.mjs`:
  - `hostFor(name: 'claude'|'codex', { pluginRoot: string }): Host`; bilinmeyen ad → `throw new Exit(4, 'Kullanım: … --host claude|codex')`. Bu görevde `codex` için `throw new Exit(4, 'Codex host henüz yok')` (Task 3 doldurur).
  - `Host` alanları:
    - `name: 'claude'|'codex'`, `label: 'Claude Code'|'Codex'`, `stateHost: 'claude'|'codex'` (`stateDirectory`'ye verilen), `stateDir: '.claude/blueprint'|'.codex/blueprint'`
    - `bin(): string` (claude: `BLUEPRINT_CLAUDE_BIN || 'claude'`)
    - `command: '/blueprint:feature'|'$blueprint:feature'`, `buildCommand: '/blueprint:build'|'$blueprint:build'`, `goalsCommand: '/blueprint:goals'|'$blueprint:goals'`
    - `feature: { model, effort, reason }`, `goals: { model, effort, deny? }` (claude: mevcut `FEATURE`, `GOALS_RUN`)
    - `featurePrompt(request: string): string`, `goalsPrompt(): string`, `limitPrompt: string`, `continuePrompt: string` (claude: istek aynen, `GOALS_PROMPT`, `LIMIT_PROMPT`, `CONTINUE_PROMPT`)
    - `args({ prompt, settings, resume, worktree, extraAllowed, defaultModel }): string[]` (claude: mevcut `claudeArgs` çıktısıyla birebir aynı; `defaultModel` yok sayılır)
    - `take(line: string): { session?: string, keep?: object, usage?: { input_tokens: number, output_tokens: number } }` (claude: mevcut `runClaude` içindeki `take` mantığı — `session_id`, `result` ve `assistant`+`error` olayları; `usage` yok)
    - `limit(kept: object[], stderr: string, now: Date): { limited, resetAt }` (claude: `detectClaudeLimit(kept)`)
    - `modelRejected(kept: object[], stderr: string): boolean` (claude: her zaman `false`)
    - `commitsItself: boolean` (claude `true`, codex `false`)
    - `measureScript: string` (claude: Task 1 Step 2'deki yol)
    - `prepare(worktree: string): void` (claude: no-op; codex: Task 3)
- `buildQueue(list, openFindings, command = '/blueprint:feature')`: istek metni `${command} ${g.title} — kanıt: …` olur.
- Workspace imzaları (host durum klasörü adı parametresi, varsayılan `'claude'`): `stateTracked(root, stateHost='claude')`, `jobTaken(root, slug, stateHost='claude')`, `syncIn(root, worktree, stateHost='claude')`, `syncOut(root, worktree, { slug, goals, stateHost='claude' })`. `NOT_STATE` her zaman iki klasörü de hariç tutar: `['--', '.', ':(exclude).claude/blueprint', ':(exclude).codex/blueprint']`. `saveWip`'in `check-ignore` hilesi iki yol için ayrı ayrı uygulanır: git'te yok sayılan bir yolun exclude'u eklenmez.
- `parseArgs` `--host claude|codex` kabul eder → `opts.host` (varsayılan `'claude'`). Kullanım satırı: `Kullanım: autopilot.mjs --root <proje> [--host claude|codex] [--base <dal>] [--dry-run]`.
- `preflight(rootArg, host)`, `goalStatuses(dir, log, host)`, `freshQueue(dir, log, host)`, `latestFlowRun(dir, flow, host)`, `openStore(root, host)`: sabit `'claude'` ve `'.claude/blueprint'` yerine host alanları. Hata metinleri host komutlarını ve klasörünü adıyla söyler (`önce ${host.buildCommand} çalıştır`, `${host.stateDir} git'te izleniyor`).
- `state.host` isteğe bağlı alan (`'claude'|'codex'`) — yeni koşuda yazılır; `validateAutopilotState` kabul eder, eksikse `claude` sayılır.

- [ ] **Step 1: Failing tests** (`tests/autopilot-host.test.mjs`):
  - `test('the claude host builds the same arguments as before')` — `hostFor('claude', …).args({ prompt: 'x', settings: host.feature, resume: null, worktree: '/w', extraAllowed: ['Bash(npm test:*)'] })` beklenen diziye eşit: `['-p','x','--output-format','stream-json','--verbose','--model','sonnet','--effort','medium','--permission-mode','auto','--permission-prompts','none','--allowedTools', ...ALLOWED, 'Bash(npm test:*)','--disallowedTools', ...DISALLOWED]`; `resume: 's1'` ile `'--resume','s1'` `-p x`'ten hemen sonra.
  - `test('an unknown host stops with exit 4')`.
  - `test('saveWip excludes both state folders')` (`tests/autopilot-workspace.test.mjs`): hem `.claude/blueprint/x` hem `.codex/blueprint/y` değişmişken `saveWip` yalnızca proje dosyasını commit'ler; ikisi gitignore'da olsa da olmasa da.
  - `test('buildQueue uses the given command')` (`tests/autopilot.test.mjs`): `command: '$blueprint:feature'` → istek `$blueprint:feature ` ile başlar.
- [ ] **Step 2:** Çalıştır `node --test tests/autopilot-host.test.mjs tests/autopilot-workspace.test.mjs tests/autopilot.test.mjs`; beklenen: yeni testler FAIL.
- [ ] **Step 3:** `autopilot-host.mjs`'i yaz; `autopilot-runner.mjs`'teki `FEATURE`, `GOALS_RUN`, `ALLOWED`, `DISALLOWED`, prompt sabitleri ve `claudeArgs` host dosyasına taşınır (runner'dan yeniden dışa aktarılmaz; testler host dosyasından içe aktarır). `autopilot.mjs`'te `runClaude` → `runAgent(ctx, args)` olur ve `ctx.host.take/limit/modelRejected` kullanır; `ctx.host` `main`'de `hostFor(opts.host, { pluginRoot })` ile kurulur (`pluginRoot = join(dirname(SCRIPT), '..')`). `readResult` yolu `ctx.host.stateDir`'den.
- [ ] **Step 4:** Çalıştır `npm test`; beklenen: tümü geçer, Claude çalıştırıcı testleri değişmeden.
- [ ] **Step 5:** Commit: `refactor: put Autopilot's Claude specifics behind a host`

### Task 3: Codex host'u

**Files:**
- Modify: `plugins/blueprint/scripts/lib/autopilot-host.mjs`, `tests/autopilot-host.test.mjs`
- Create: `tests/fixtures/codex-exec/` altında olay akışı örnekleri: `ok.jsonl`, `limit-turn-failed.jsonl`, `limit-error.jsonl`, `tool-output.jsonl`, `model-rejected.jsonl`

**Interfaces:**
- Consumes: Task 1 `codex-limit.mjs`, Task 2 `Host`.
- Codex `--json` olayları (codex-cli 0.179.0 varsayımı; Task 8'de gerçek çıktıyla doğrulanır): `{"type":"thread.started","thread_id":"<uuid>"}`, `{"type":"turn.completed","usage":{"input_tokens":n,"cached_input_tokens":n,"output_tokens":n}}`, `{"type":"turn.failed","error":{"message":"…"}}`, `{"type":"error","message":"…"}`, `{"type":"item.completed","item":{…}}` (araç çıktısı; limit için sayılmaz).
- Codex host:
  - `bin()`: `BLUEPRINT_CODEX_BIN || 'codex'`
  - `feature: { model: 'gpt-6.2-sol', effort: 'medium', reason: 'Feature işi: uygulama ve test, orta kapsam' }`, `goals: { model: 'gpt-6-luna', effort: 'low' }`
  - `featurePrompt(request)`: `${request}\n\nÖnce ${pluginRoot}/skills/feature/SKILL.md dosyasını oku ve ona göre çalış.`; `goalsPrompt()`: `$blueprint:goals mod=otomatik\n\nÖnce ${pluginRoot}/skills/goals/SKILL.md dosyasını oku ve ona göre çalış.`; `limitPrompt`/`continuePrompt` Claude'dakiyle aynı metinler.
  - `args({ prompt, settings, resume, worktree, defaultModel })`:
    - yeni: `['exec', '--json', '--skip-git-repo-check', ...SANDBOX(worktree), ...MODEL, '-c', `model_reasoning_effort=${effort}`, '-o', <wt>/.codex/blueprint/autopilot/last-message.txt, prompt]`
    - resume: `['exec', 'resume', resume, '--json', '--skip-git-repo-check', ...SANDBOX(worktree), ...MODEL, '-c', …effort, '-o', …, prompt]`
    - `SANDBOX(wt)` = `['-c', 'sandbox_mode="workspace-write"', '-c', 'sandbox_workspace_write.network_access=false', '-c', `sandbox_workspace_write.writable_roots=[${JSON.stringify(join(wt, '.codex', 'blueprint'))}]`]`
    - `MODEL` = `defaultModel ? [] : ['-m', settings.model]`
    - `-C` kullanılmaz; süreç `cwd`'si worktree'dir (Task 2'deki `runAgent` zaten `cwd: ctx.worktree` verir).
  - `take(line)`: `thread.started` → `{ session: thread_id }`; `turn.completed` → `{ usage: { input_tokens, output_tokens } }` (cached ayrı tutulmaz); `turn.failed` ve `error` → `{ keep: event }`; diğerleri → `{}`. JSON olmayan satır → `{}`.
  - `limit(kept, stderr, now)`: `detectLimit(text, now)`; `text` = `stderr` + her tutulan olay için bir satır `error: <message>` (`turn.failed` için `error.message`, `error` için `message`).
  - `modelRejected(kept, stderr)`: aynı `text` üzerinde `modelRejected`.
  - `commitsItself: false`; `measureScript`: `join(pluginRoot, 'scripts', 'measure.mjs')`.
  - `prepare(worktree)`: `<wt>/.codex/blueprint` ve `<wt>/.codex/blueprint/autopilot` klasörlerini (`stateDirectory(worktree, ['autopilot'], true, 'codex')`) oluşturur.

- [ ] **Step 1: Failing tests** (`tests/autopilot-host.test.mjs`):
  - `test('codex args sandbox the worktree and never bypass it')` — yeni ve resume argümanlarının her ikisinde: `sandbox_mode="workspace-write"`, `network_access=false`, yazılabilir kök tam olarak `<wt>/.codex/blueprint`; `-m gpt-6.2-sol`; `model_reasoning_effort=medium`; hiçbirinde `--dangerously-bypass-approvals-and-sandbox`, `--approve-for-me`, `danger-full-access`, `-C`, `--cloud`, `--worktree` yok; resume'da `exec resume <id>` sırası.
  - `test('codex args drop -m once the account default is in use')` — `defaultModel: true` → `-m` yok, effort var.
  - `test('the codex prompt points at the skill file')` — `featurePrompt('$blueprint:feature X slug=x mod=otomatik')` ilk satırı aynen, son satırı `Önce <pluginRoot>/skills/feature/SKILL.md dosyasını oku ve ona göre çalış.`
  - `test('thread.started gives the session and turn.completed the usage')` — `ok.jsonl` satırları `take`'ten geçince oturum `thread_id`'ye, toplam kullanım iki `turn.completed`'ın toplamına eşit.
  - `test('a limit inside a turn.failed event is detected')` — `limit-turn-failed.jsonl` (`"message":"You've hit your usage limit. Try again in 2 hours."`) → `limited: true`, `resetAt` = now + 120 dk.
  - `test('a limit error event with a clock time is detected')` — `limit-error.jsonl` (`try again at 11:30 PM`).
  - `test('rate limit text in tool output is not a limit')` — `tool-output.jsonl` (`item.completed` içinde `429 rate limit`) → `limited: false`.
  - `test('a rejected model is recognised')` — `model-rejected.jsonl` → `modelRejected` true, `limit` false.
- [ ] **Step 2:** Çalıştır `node --test tests/autopilot-host.test.mjs`; beklenen: FAIL.
- [ ] **Step 3:** Codex host'unu yaz.
- [ ] **Step 4:** Çalıştır `node --test tests/autopilot-host.test.mjs`; PASS. `npm test`; tümü geçer.
- [ ] **Step 5:** Commit: `feat: add a Codex host for Autopilot`

### Task 4: İşi çalıştırıcının commit'lemesi, kullanım alanı ve rapor

**Files:**
- Modify: `plugins/blueprint/scripts/lib/autopilot-workspace.mjs`, `plugins/blueprint/scripts/lib/autopilot.mjs`, `plugins/blueprint/templates/autopilot-state.example.json`, `tests/autopilot-workspace.test.mjs`, `tests/autopilot.test.mjs`

**Interfaces:**
- Produces: `commitJob(worktree: string, slug: string, title: string): 'committed' | 'nothing' | 'hook-failed'` — `NOT_STATE` ile `add -A` (Task 2'deki ignore kuralıyla), mesaj `feat: ${title}\n\nBlueprint Autopilot (Codex) · ${slug}`, `--no-verify` yok; commit başarısızsa index'i `git reset -q` ile geri alır ve `'hook-failed'` döner (değişiklikler çalışma kopyasında kalır, `saveWip` onları alır).
- `validateAutopilotState`: iş başına isteğe bağlı `usage: { input_tokens: int ≥ 0, output_tokens: int ≥ 0 } | null`; durum düzeyinde isteğe bağlı `host: 'claude'|'codex'`.
- `renderReport(state)`: başlık `# Autopilot raporu — ${state.run}` altında yeni satır `Çalıştıran: Claude Code` / `Çalıştıran: Codex` (host yoksa Claude Code). Yalnızca `state.host === 'codex'` iken her işin satırına `· token: <input+output toplamı>` ya da `· token: ölçülmedi` eklenir.

- [ ] **Step 1: Failing tests:**
  - `test('commitJob commits project changes with the autopilot message')` — `src/a.txt` ve `.codex/blueprint/features/x/result.json` değişmişken: dönüş `'committed'`, son commit konusu `feat: Arama`, gövdesi `Blueprint Autopilot (Codex) · arama`, commit'teki dosyalar yalnızca `src/a.txt`.
  - `test('commitJob reports nothing when only state changed')` → `'nothing'`, yeni commit yok.
  - `test('a failing commit hook leaves the job uncommitted for saveWip')` — `pre-commit` kancası `exit 1`: dönüş `'hook-failed'`, `git diff --cached` boş, ardından `saveWip` `true` döner ve `wip: autopilot <slug>` commit'i oluşur.
  - `test('usage and host are validated')` — geçerli `usage` ve `host: 'codex'` kabul; `usage: { input_tokens: -1 }` ve `host: 'x'` reddedilir.
  - `test('the codex report names the host and token use')` — `host: 'codex'`, bir işte `usage` dolu bir işte `null`: `Çalıştıran: Codex`, `token: 1500`, `token: ölçülmedi`. `host` yokken `Çalıştıran: Claude Code` ve hiç `token:` yok.
- [ ] **Step 2:** Çalıştır ilgili iki test dosyası; FAIL.
- [ ] **Step 3:** Uygula; örnek state dosyasına `"host": "claude"` ekle.
- [ ] **Step 4:** `npm test`; tümü geçer.
- [ ] **Step 5:** Commit: `feat: let the Autopilot runner commit a finished Codex job`

### Task 5: Çalıştırıcıyı Codex'e bağla ve uçtan uca testler

**Files:**
- Modify: `plugins/blueprint/scripts/autopilot.mjs`
- Create: `tests/fixtures/fake-codex-exec.mjs` (çalıştırılabilir, shebang + `chmod +x`), `tests/autopilot-codex.test.mjs`

**Interfaces:**
- Consumes: Task 2–4.
- Çalıştırıcı değişiklikleri:
  - Her ajan çağrısından önce `ctx.host.prepare(ctx.worktree)`.
  - `finish`: `result.outcome === 'done'`, `failed` ve `unverified` boşken ve `!ctx.host.commitsItself` ise `saveWip`'ten önce `commitJob(worktree, job.id, job.title)`; `'hook-failed'` → `needs_review`, neden `commit kancası başarısız`. Sonra mevcut akış (saveWip → risk → merge) aynen.
  - Model reddi: çağrı `ctx.host.modelRejected(...)` ile bitince ve `ctx.defaultModel` henüz `false` iken: `ctx.defaultModel = true`, `store.log(slug, 'model reddedildi, Codex varsayılanı kullanılıyor')`, aynı çağrı aynı oturum durumuyla bir kez tekrarlanır; `attempts` artmaz. İş kaydına `model: 'Codex varsayılanı'`, `model_reason` korunur. Goals çağrısı da aynı bayrağı kullanır. Bu bayrak `state`'e yazılmaz (yeniden başlatınca bir kez daha denenir).
  - `usage`: çağrı boyunca `take`'ten gelen `usage` değerleri toplanır ve işin `usage` alanına eklenerek yazılır (birden çok çağrı/resume toplanır). Hiç gelmediyse alan `null`.
  - `state.host = ctx.host.name` yeni koşuda yazılır (yalnızca bilgi; iki host'un durum klasörleri ayrı olduğu için çakışma kontrolü gerekmez).
  - `measure()` `ctx.host.measureScript`'i çağırır; argümanlar aynı (`record-autopilot --root <root> --run autopilot/state.json --unmeasured`).
- `fake-codex-exec.mjs`: `fake-claude.mjs` ile aynı sözleşme (FAKE_MODE virgüllü liste, FAKE_MARKER'a her çağrının argümanları bir satır, `.n` sayaç, `.sessions` eşlemesi). Argümanlardan `exec`/`exec resume <id>`, son argüman prompt, `slug=` prompt'tan. Olayları `--json` biçiminde stdout'a yazar. Modlar: `ok` (src/<slug>.txt yazar, `.codex/blueprint/features/<slug>/result.json` `outcome: done` yazar, commit atmaz, `turn.completed` usage 1000/500), `unverified`, `stopped`, `risky` (migrations/ altına dosya), `limit` (`turn.failed` "You've hit your usage limit. Try again in 2 hours."), `model-rejected` (`error` olayı `model_not_found`), `crash`, `hang`, `goals` (`.codex/blueprint/goals/list.json`'u yeniden yazar, yeni hedef eklemez). Hiçbir mod `git add`/`git commit` çağırmaz (kutuda git yazma işlemleri engelli). Her çağrıda argümanlarda yazılabilir kökün `<cwd>/.codex/blueprint` olduğunu ve `<cwd>/.codex/blueprint` klasörünün var olduğunu doğrular; değilse çıkış 9 ve stderr `fake codex: sandbox root missing`.
- Testler `tests/autopilot-runner.test.mjs`'teki kurulumu örnek alır (`setup` `.codex/blueprint` ile, `.gitignore` `.codex/`), `--host codex`, `BLUEPRINT_CODEX_BIN` = fake.

- [ ] **Step 1: Failing tests** (`tests/autopilot-codex.test.mjs`):
  - `test('two codex jobs are committed by the runner and merged')` — `ok,ok,goals`: çıkış 0; iki `--no-ff` birleştirme; her iş dalının son commit'i `feat: <başlık>` ve gövdesinde `Blueprint Autopilot (Codex) · <slug>`; gece dalında `.codex/` yok; kullanıcının checkout'u `main` ve temiz; `report.md` `Çalıştıran: Codex` ve `token: 1500` içerir.
  - `test('a codex limit waits and resumes the same thread')` — `limit,ok,ok,goals`: ikinci çağrı `exec resume <ilk thread_id>`; `limit_waits` 1 kayıt, 120 dk; iş `done`.
  - `test('a rejected codex model falls back to the account default once')` — `model-rejected,ok,ok,goals`: ilk çağrıda `-m gpt-6.2-sol`, sonraki tüm çağrılarda `-m` yok; ilk işin `attempts` 0; `state.json`'da model `Codex varsayılanı`.
  - `test('a codex job whose commit hook fails needs review')` — worktree için `core.hooksPath` ile `pre-commit` `exit 1` (kullanıcı deposunda kanca yapılandır; worktree paylaşır): iş `needs_review`, neden `commit kancası başarısız`, iş dalında `wip: autopilot <slug>`, gece dalında birleştirme yok, sonraki iş başlar.
  - `test('a done codex job with unverified criteria is not committed as feat')` — `unverified,ok,goals`: ilk iş `needs_review`, iş dalında `feat:` commit'i yok, `wip:` var.
  - `test('the codex host leaves .claude/blueprint untouched')` — kurulumda `.claude/blueprint/profile.md` ve `goals/list.json` de var: koşu sonrası `.claude/blueprint` altında `autopilot/` oluşmaz, dosyalar bayt bayt aynı; `.codex/blueprint/autopilot/state.json` var.
  - `test('a tracked .codex/blueprint stops the codex host')` — `.codex/blueprint/profile.md` `git add -f` ile izlenir: çıkış 4, mesaj `.codex/blueprint`'i içerir, fake hiç çağrılmaz.
  - `test('every codex call keeps the sandbox')` — tüm çağrılar (yeni, resume, goals) FAKE_MARKER'da `sandbox_mode="workspace-write"` ve `network_access=false` taşır, hiçbiri bypass bayrağı taşımaz.
- [ ] **Step 2:** Çalıştır `node --test tests/autopilot-codex.test.mjs`; FAIL.
- [ ] **Step 3:** Fake'i ve çalıştırıcı değişikliklerini yaz.
- [ ] **Step 4:** `node --test tests/autopilot-codex.test.mjs` PASS; `npm test` tümü geçer (Claude testleri değişmeden).
- [ ] **Step 5:** Commit: `feat: run Autopilot jobs with codex exec`

### Task 6: Codex ölçümü — `record-autopilot`

**Files:**
- Modify: `plugins/blueprint/scripts/measure.mjs`, `tests/measure.test.mjs`

**Interfaces:**
- `node plugins/blueprint/scripts/measure.mjs record-autopilot --root <root> --run autopilot/state.json --unmeasured` → `.codex/blueprint/autopilot.jsonl`'a bir satır: Claude'dakiyle aynı alanlar (`run`, `night_branch`, `jobs_total`, `counts`, `limit_waits`, `limit_wait_minutes`, `recorded_at`, `plugin_sha`) + `runtime: 'codex'` + `tokens: <işlerin usage toplamı> | null`. Mevcut Codex `main(args, root)` argüman biçimine uy; `--root` bu komut için kabul edilir (Task 5'in çağrısı onu verir). Mutlak `--run` yolu `autopilot/state.json`'a çözülmeli, başka yol hata.

- [ ] **Step 1: Failing tests:** `test('codex record-autopilot appends one row with counts and tokens')`; `test('codex record-autopilot rejects another run path')`.
- [ ] **Step 2:** `node --test tests/measure.test.mjs`; FAIL.
- [ ] **Step 3:** Uygula.
- [ ] **Step 4:** `npm test`; tümü geçer. Task 5'in uçtan uca testine `autopilot.jsonl` satırının `runtime: 'codex'` olduğunu doğrulayan bir assert ekle.
- [ ] **Step 5:** Commit: `feat: record Codex Autopilot runs`

### Task 7: Codex skill'leri ve belgeler

**Files:**
- Create: `plugins/blueprint/skills/autopilot/SKILL.md`, `plugins/blueprint/skills/autopilot/agents/openai.yaml`
- Modify: `plugins/blueprint/skills/feature/SKILL.md`, `plugins/blueprint/skills/goals/SKILL.md`, `plugins/blueprint/workflow.md`, `README.md` (Codex routing bloğu + Autopilot bölümü), `tests/structure.test.mjs`

**Interfaces / içerik kuralları:**
- `skills/autopilot/SKILL.md`: frontmatter `name: autopilot`, `description:` (Goals eksiklerinden gözetimsiz çalıştırıcının kuyruğunu gösterir ve başlatacak tek terminal komutunu verir; çalıştırıcıyı asla kendisi başlatmaz). Gövde Claude'daki `commands/autopilot.md`'nin karşılığı: `node "<plugin-root>/scripts/autopilot.mjs" --host codex --root "<project-root>" --dry-run` çalıştırır, kuyruğu ve tutulanları gösterir, çıkış 4'te mesajı gösterip durur, başlatma komutunu (`--dry-run`'sız) tek satır verir; rapor `.codex/blueprint/autopilot/report.md`; Ctrl-C ve yeniden çalıştırma; limitte bekleyip sürdüğü; hiçbir şeyin push/merge edilmediği. Dosya yazmaz, model sormaz: `## Model and effort` bölümünde etkin ayarı tek satır bildirir ve devam eder. Son satırı `$blueprint:feature`'a yönlendirmez (yapı testi bu skill'i o listeye almaz). `codex exec` metni geçmez.
- `openai.yaml`: `display_name: "Blueprint Autopilot"`, Türkçe `short_description`, `default_prompt: '$blueprint:autopilot ile gece kuyruğunu göster.'`, `allow_implicit_invocation: false`.
- Feature ve Goals SKILL.md: en sona `## Automatic mode (mod=otomatik)` bölümü — Claude'daki `commands/feature.md` / `commands/goals.md` bölümlerinin içeriği Codex terimleriyle (`.codex/blueprint/`), artı Codex'e özgü üç kural: commit atma (çalıştırıcı atar; yalnızca `result.json`'u yaz); git'i yalnızca okuma için kullan (`status`, `diff`, `log`); kutu yüzünden çalışmayan bir kontrolü (`EPERM`, ağ) `failed` değil `unverified` yaz ve nedenini ekle. Feature'da slug'a hex eki eklenmez (çalıştırıcının verdiği slug aynen). Mevcut model kontrolü bölümü olduğu gibi kalır; otomatik mod bölümü onu "yalnızca etkin ayarı raporla" diye geçersiz kılar.
- `tests/structure.test.mjs`: `skillNames`'e `autopilot` eklenir; model-kontrolü testi `autopilot`'u hariç tutar ve onun yerine `test('the Codex autopilot skill reports the model and never starts the runner')` — skill `--dry-run` içerir, `--host codex` içerir, `never start`/`Never start` benzeri bir yasak cümlesi içerir, `AskUserQuestion`/soru beklemez. Feature ve Goals için `test('Codex feature and goals have an automatic mode')` — `## Automatic mode (mod=otomatik)`, `onay gerekiyor: `, `unverified`, `failed`, `Varsayımlar`, commit yasağı.
- README Codex routing bloğuna `autopilot` eklenir; Autopilot bölümüne Codex kullanımı (skill adı, komut, rapor yolu) eklenir. `workflow.md`'deki Autopilot paragrafına Codex satırı: modeller Sol/medium ve Luna/low, commit'i çalıştırıcı atar.

- [ ] **Step 1:** Yapı testlerini yaz/güncelle; `node --test tests/structure.test.mjs` FAIL.
- [ ] **Step 2:** Skill'leri ve belgeleri yaz.
- [ ] **Step 3:** `npm test`; tümü geçer.
- [ ] **Step 4:** Commit: `feat: add Codex Autopilot skill and automatic modes`

### Task 8: Uçtan uca doğrulama

- [ ] **Step 1:** `npm test` — tümü geçer; sayıyı kaydet.
- [ ] **Step 2: Sahte codex ile örnek uygulama:** `examples/` altındaki örnek uygulamanın bir kopyasını scratchpad'e al, `.codex/blueprint/` içine profil, notlar ve 4 hedefli `goals/list.json` (biri ödeme → tutulur, biri migration'a dokunur) koy, `.gitignore`'a `.codex/` ekle, commit'le. `BLUEPRINT_CODEX_BIN=<fake-codex-exec> FAKE_MODE=ok,limit,ok,risky,goals node plugins/blueprint/scripts/autopilot.mjs --host codex --root <kopya>` (NO_SLEEP ve NO_CAFFEINATE ile). Beklenen: çıkış 0; iki iş runner commit'iyle gece dalında; limit sonrası `exec resume`; migration işi `needs_review`; ödeme `held`; kullanıcı checkout'u `main` ve temiz; `.codex/blueprint/autopilot/report.md` ve `autopilot.jsonl` satırı doğru.
- [ ] **Step 3: Gerçek `codex` ile tek iş (kullanıcı onayıyla, Codex kullanımı harcar):** aynı kopyada tek hedefli liste ile `--host codex`. Doğrula ve kaydet: skill (ya da SKILL.md yedeği) çalıştı mı; `thread.started` / `turn.completed` / hata olaylarının gerçek biçimi; `exec resume` aynı thread'i sürdürüyor mu (kendiliğinden limit olmayacağı için, ilk çağrıyı kesip `--host codex` ile yeniden başlatarak `continue` yolundan sına); yazılabilir kök `exec` içinde çalışıyor mu (`result.json` yazıldı mı); `gpt-6.2-sol` kabul edildi mi. Gerçek biçim sahte codex'ten farklıysa `take`/`limit` ve fixture'lar düzeltilir (tasarım değişmez). Yazılabilir kök `exec` içinde hiç çalışmıyorsa dur ve kullanıcıya sor.
