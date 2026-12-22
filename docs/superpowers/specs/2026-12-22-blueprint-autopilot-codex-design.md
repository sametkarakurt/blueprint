# Blueprint Autopilot — Codex desteği (tasarım)

Temel tasarım: `docs/superpowers/specs/2026-12-22-blueprint-autopilot-design.md` (Claude sürümü, uygulandı ve `main`'de). Bu belge yalnızca Codex için değişenleri anlatır. Burada söylenmeyen her kural (kuyruk, risk filtresi, gece dalı, birleştirme koşulları, limit beklemesi, yeniden deneme bütçesi, üst üste 3 hata, rapor biçimi) temel tasarımdaki gibi kalır.

## Amaç

Codex kullanan biri Autopilot'u baştan sona Codex içinde çalıştırabilsin: Goals'ın çıkardığı eksikler gece boyunca Codex ile tek tek yapılsın, limit dolunca beklensin, yenilenince devam edilsin. Claude'dan Codex'e geçiş (bir aracın limiti dolunca ötekine devretmek) bu işin konusu değildir.

## Kullanıcının kararları

- Autopilot doğrudan Codex içinde çalışır; Claude'dan Codex'e devir değil.
- Temel tasarımdaki kararlar Codex için de geçerli: kararlar otomatik (Feature önerdiği seçeneği uygular, karar kutusu yok), model seçimi Claude'a (yani bu tasarıma) bırakıldı, terminal çalıştırıcısı, tek gece dalı.
- Bu belgedeki tasarım özeti onaylandı ("Belgeyi hazırla").

## Hedefler

- Codex projesinde (`.codex/blueprint/`) Goals → Feature gece akışı, Claude sürümüyle aynı güvenlik kurallarıyla.
- Tek çalıştırıcı: Claude ve Codex aynı kodu kullanır; fark yalnızca "host" katmanında (hangi CLI, hangi durum klasörü, hangi limit ayrıştırıcısı).
- Claude sürümünün davranışı ve testleri değişmez.

## Kapsam dışı / anti-hedefler

- Claude ↔ Codex arasında iş devri veya limit dolunca araç değiştirme.
- Codex Cloud (`--cloud`), `codex exec --worktree` (Codex'in kendi yönettiği worktree'ler) ve uzak uygulama sunucusu (`--remote`).
- `--dangerously-bypass-approvals-and-sandbox`, `--approve-for-me` ve `danger-full-access` kutusu asla kullanılmaz.
- Codex'e commit, push, merge veya ağ izni verilmez.
- Windows. (Temel tasarımdaki gibi yalnızca macOS ve Linux.)
- Flow Review test koşuları (temel tasarımdaki gibi kapsam dışı).

## Bulgular (2026-12-22, codex-cli 0.179.0, model çağrılmadan `codex sandbox` ile denendi)

- `workspace-write` kutusunda çalışma klasörüne yazılabiliyor, ama çalışma klasörü içindeki `.codex/` korumalı: `mkdir .codex` → "Operation not permitted".
- Önceden oluşturulmuş `<wt>/.codex/blueprint` klasörü `sandbox_workspace_write.writable_roots` içine açıkça yazılınca kutunun içinden yazılabiliyor.
- Ayrı bir git worktree'de commit kutu içinden yapılamıyor: git'in kayıtları ana deponun `.git/worktrees/<ad>/` klasöründe, kutunun dışında (`index.lock` oluşturulamıyor). `.git` yolunu yazılabilir köke eklemek denendi, sonuç vermedi.
- Kutuda ağ kapalı (`curl` → "Could not resolve host").
- `codex exec` şunları sunuyor: `-C <dir>`, `-s <mode>`, `-m <model>`, `--json`, `-o <son-mesaj-dosyası>`, `--skip-git-repo-check`, `--ephemeral`, `-c key=value`, ve `codex exec resume <SESSION_ID> [PROMPT]`.

## Yaklaşımlar

1. **Tek çalıştırıcı, host katmanı (seçilen).** Mevcut `scripts/autopilot.mjs` ve yardımcıları `plugins/blueprint/scripts/` altına taşınır (Codex eklentisi yalnızca `plugins/blueprint/` klasörünü kurar). CLI çağrısı, durum klasörü, limit ayrıştırıcısı, izin ayarları ve commit adımı bir `host` nesnesinin arkasına alınır: `claude` ve `codex`. Kazanç: her düzeltme iki tarafa birden gelir; mevcut 249 test korunur.
2. **Ayrı Codex çalıştırıcısı.** Kodu kopyalayıp `codex exec`'e uyarlamak. Hızlı başlar, ama son incelemede bulunan güvenlik düzeltmelerinin her birini iki yerde tutmak gerekir. Reddedildi.
3. **İzinleri Codex'in otomatik incelemesine bırakmak (`--approve-for-me`).** Kutu dışı istekleri (`.codex/` yazımı, commit) Codex'in kendi incelemesi onaylar. Ne yapacağı önceden kestirilemez ve her istek ek token harcar; güvenliği kod tarafında değil, bir modelin kararında tutar. Reddedildi.

## Tasarım

### Başlatma: `$blueprint:autopilot` skill'i

`plugins/blueprint/skills/autopilot/SKILL.md` (+ `agents/openai.yaml`, `allow_implicit_invocation: false`). Claude'daki `/blueprint:autopilot` ile aynı iş: çalıştırıcıyı `--dry-run` ile çalıştırır, kuyruğu ve tutulan hedefleri gösterir, terminalde çalıştırılacak tek komutu verir: `node "<plugin-root>/scripts/autopilot.mjs" --host codex --root "<project-root>"`. Çalıştırıcıyı kendisi başlatmaz, model sormaz (yalnızca etkin modeli bildirir), dosya yazmaz.

### Çalıştırıcı: `--host codex`

- `--host claude|codex`. Varsayılan `claude` (mevcut komut değişmeden çalışır). Codex skill'i her zaman `--host codex` verir.
- Durum klasörü host'a göre: `.claude/blueprint/` veya `.codex/blueprint/`. Kilit, `state.json`, `report.md`, Goals listesi, `features/<slug>/`, `sync.json` hepsi seçilen klasörde. İki host aynı projede aynı anda çalışamaz: ikisi de aynı kardeş worktree'yi (`<root>/../<repo>-autopilot`) kullanır ve kayıtlı-worktree koruması ikinciyi durdurmaz (yalnızca worktree'yi gece dalına geçirir). Bu yüzden çalıştırıcı kendi kilidini aldıktan sonra, git'e dokunmadan önce diğer host'un `runner.lock`'una salt okunur bakar (aynı canlılık kuralı; klasör ya da dosya yoksa serbest). Canlı bir pid varsa çıkış 2: `<Claude Code|Codex> Autopilot bu projede zaten çalışıyor (pid N); ikisi aynı anda çalışamaz.`
- `.codex/blueprint` git'te izleniyorsa çalıştırıcı başlamaz (Claude'daki `.claude/blueprint` kuralının karşılığı).
- Worktree, gece dalı, `blueprint/<slug>` iş dalları, risk kontrolü, birleştirme, `held`/`needs_review` kuralları değişmez.

### Her iş: `codex exec`

Yeni oturum:

```
codex exec --json -C <wt> -s workspace-write --skip-git-repo-check \
  -c 'sandbox_workspace_write.writable_roots=["<wt>/.codex/blueprint"]' \
  -c 'sandbox_workspace_write.network_access=false' \
  -m <model> -c model_reasoning_effort=<effort> \
  -o <wt>/.codex/blueprint/autopilot/last-message.txt \
  "$blueprint:feature <başlık> — kanıt: … [— açık bulgular: …] slug=<slug> mod=otomatik"
```

- Çalıştırıcı her işten önce `<wt>/.codex/blueprint` klasörünün var olduğundan emin olur (yazılabilir kök yalnızca var olan klasörde işe yarıyor).
- Oturum kimliği `--json` olay akışından okunur (oturumun başladığını bildiren olay). Sürdürme: `codex exec resume <id> --json … "<devam mesajı>"` — temel tasarımdaki "Limit yenilendi" ve "önceki deneme yarıda kaldı" metinleri aynen.
- Her çağrı `-c mcp_servers={}` ve `-c approval_policy="never"` taşır: MCP sunucuları kutunun dışında çalışır. `{}` değerinin kullanıcı ayarını gerçekten temizlediği gerçek denemede doğrulanır.
- stdin kapalı (`ignore`), 90 dakikalık sessizlik bekçisi ve Ctrl-C davranışı Claude'daki gibi.
- Codex kutusunda onay istenecek bir şey olursa kimse yanıtlamaz; komut reddedilir. İşi bitiremeyen ret iş `stopped` olur.
- **Skill çağrılmazsa yedek (benim kararım):** İstek metninin başında `$blueprint:feature` durur, ama hemen ardından açık bir yönerge gelir: "Önce `<plugin-root>/skills/feature/SKILL.md` dosyasını oku ve ona göre çalış." Böylece skill mekanizması `exec` içinde tetiklenmese de Codex aynı talimatları dosyadan okur. Goals çağrısı için aynısı `skills/goals/SKILL.md` ile. İlk gerçek denemede skill tetiklenirse bu satır zararsızdır.

### Kutu içinde ne çalışır (denendi)

- Çalışır: worktree'de `git status` / `git diff` (okuma), `$TMPDIR` ve `/tmp`'ye yazma, `127.0.0.1` üzerinde port açma (yerel test sunucuları), `<wt>/.codex/blueprint/` altında her şey (Feature'ın kartı ve `result.json`'u, Goals'ın `goals/` klasörü ve `goals.jsonl`'u).
- Çalışmaz: dış ağ (paket kurulumu dahil), `.codex/blueprint` dışındaki `.codex/`, git yazma işlemleri (`add`, `commit`, `switch`), worktree dışına yazma.
- **Testler kutu içinde Codex tarafından çalıştırılır (benim kararım).** Kutu yüzünden çalışmayan bir kontrol (ağ gerektiren test, `EPERM`) `failed` değil `unverified` olarak, nedeniyle yazılır. Temel tasarım kuralı gereği `unverified` dolu olan iş gece dalına girmez, `needs_review` olur. Çalıştırıcı proje komutlarını kutu dışında kendisi çalıştırmaz: bu, kutunun sağladığı korumayı delerdi.
- Worktree'de `node_modules` gibi kurulumlar yoksa durum Claude tarafındakiyle aynıdır; ek bir şey yapılmaz.

### Commit'i çalıştırıcı yapar

Codex kutu içinden commit atamadığı için Feature otomatik modda commit atmaz. Oturum bittikten sonra çalıştırıcı:

1. `result.json`'u okur (`.codex/blueprint/features/<slug>/result.json`).
2. `outcome: done` ve `failed`/`unverified` boşsa, iş dalındaki değişiklikleri tek bir commit'le kaydeder. Hariç tutulanlar mevcut `NOT_STATE` kuralının iki host'a genişletilmiş hâli: `.claude/blueprint/` ve `.codex/blueprint/` (ikisi de, hangi host çalışıyor olursa olsun). Mesaj: `feat: <başlık>` + boş satır + `Blueprint Autopilot (Codex) · <slug>`. Proje kuralı algılanmaz; gece dalı zaten insan incelemesinden geçecek. Commit `--no-verify` ve `core.hooksPath=/dev/null` ile atılır; Codex host'unda çalıştırıcının diğer git işlemleri de proje kancalarını çalıştırmaz. Neden: Codex kanca dosyalarını değiştirebilir ve çalıştırıcı kutunun dışındadır (son incelemede değişen karar). Commit başka bir nedenle atılamazsa iş `needs_review` olur (`commit atılamadı`) ve değişiklikler mevcut `saveWip` ile `wip:` commit'i olarak saklanır. `saveWip` her şeyi commit'lediği için worktree temiz kalır ve sonraki işin dal açması engellenmez.
3. Sonra temel tasarımdaki risk-yolu kontrolü ve gece dalına `--no-ff` birleştirme gelir.
4. Diğer sonuçlarda (stopped, failed, needs_review) değişiklikler bugünkü gibi `wip:` commit'iyle saklanır ve gece dalına girmez.

Claude host'unda davranış değişmez: Feature kendi commit'ini atar, çalıştırıcı yalnızca kalanları `wip:` olarak saklar.

### Limit

- `scripts/lib/codex-status.mjs` içindeki `detectLimit` / `errorLines` kullanılır (araç çıktısındaki "rate limit" metinleri sayılmaz kuralı korunur). `--json` olay akışındaki hata olayları da aynı ayrıştırıcıdan geçer. Çıkış 0 ile biten ve son olayı `turn.completed` olan çağrıda limit aranmaz.
- Yenilenme saati okunursa +2 dk; okunamazsa veya geçmişteyse 30/60/120 dk geri çekilme; "3 hızlı sonuçsuz hata = olası limit" güvenlik ağı aynen.
- `codex-status.mjs` bugün Claude tarafının (Claude Feature'ın Codex'e iş devretmesi) yardımcısı; `markLimited`/`isAvailable` durumu `~/.claude/blueprint` altında tutar. Codex host'u yalnızca ayrıştırıcıları (`detectLimit`, `errorLines`) kullanır; o durum dosyasına yazmaz ve okumaz. Limit bekleme durumu temel tasarımdaki gibi `state.json`'da tutulur.

### Model seçimi (benim kararım)

Çalıştırıcı Codex thread'i dışında çalıştığı için `model-status.mjs` kullanılamaz (yalnızca etkin thread'in ayarını okur). Bunun yerine `workflow.md`'deki tablo sabit olarak uygulanır, Claude tarafındaki Sonnet/medium sabitinin karşılığı:

- Feature işleri: Sol (`gpt-6.2-sol`) / `medium`. Gerekçe satırı: "Feature işi: uygulama ve test, orta kapsam".
- Goals güncellemesi (liste zaten var, yalnızca durumlar yenileniyor): Luna (`gpt-6-luna`) / `low`.
- Hesap modeli kabul etmezse (`model_not_found`, `model_not_in_accessible_catalog` gibi, `run-codex.mjs`'teki `UNAVAILABLE_RE`) aynı çağrı bir kez `-m` olmadan, effort korunarak tekrarlanır. Bu tekrar işin deneme hakkından düşmez. Reddedilen model o gecenin geri kalanı için model adına göre "Codex varsayılanı" olarak hatırlanır (Feature modelinin reddi Goals'ı etkilemez) ve raporda öyle yazılır.
- Her iş için seçilen model ve gerekçe `state.json`'daki `model_reason`'a ve rapora yazılır.

### Feature ve Goals skill'lerine otomatik mod

`plugins/blueprint/skills/feature/SKILL.md` ve `goals/SKILL.md`'ye Claude'daki "Automatic mode (mod=otomatik)" bölümünün karşılığı eklenir:

- Model ve effort kontrolü atlanır; etkin ayarlar yalnızca raporlanır.
- Hiç soru sorulmaz; her karar noktasında (soru, mock seçimi, kart onayı) önerilen seçenek uygulanır ve kartın `## Varsayımlar` bölümüne yazılır.
- Riskli bir şey çıkarsa (temel tasarımdaki liste) iş `outcome: stopped`, `stop_reason: "onay gerekiyor: …"`.
- Başarısız kriter → `outcome: stopped`, `stop_reason: "testler geçmedi: …"`, `failed` listesi; doğrulanamayan → `unverified`.
- Dal açılmaz, commit atılmaz, push/merge/PR yapılmaz; çalıştırıcının hazırladığı dalda çalışılır. `git` komutları `-C` olmadan, bulunulan klasörde çalıştırılır.
- `design-notes.md` düzenlenmez; önerilen kararlar Varsayımlar'a yazılır.
- Session-lock: thread kimliği yoksa skill'in mevcut "chat history" yedeği geçerli; çalıştırıcı her işi ayrı oturumda başlattığı için çakışma olmaz.
- `result.json`'a `mode: "otomatik"`, `assumptions`, `unverified`, `failed` alanları.

### Rapor ve ölçüm

- Rapor `.codex/blueprint/autopilot/report.md`, biçim aynı; başlıkta host ("Codex") yazar.
- `plugins/blueprint/scripts/measure.mjs`'e `record-autopilot` eklenir (Claude tarafındakinin karşılığı) → `.codex/blueprint/autopilot.jsonl`.
- Codex oturumlarının token kullanımı `--json` akışındaki kullanım olaylarından toplanır. `validateAutopilotState`'e iş başına isteğe bağlı yeni bir alan eklenir: `usage: { input_tokens, output_tokens } | null`. `null` ya da alan yoksa raporda "ölçülmedi" yazar. Claude host'u bu alanı doldurmaz (bugünkü davranış).

## Dokunulacak yerler

- **Taşıma (benim kararım):** `scripts/autopilot.mjs`, `scripts/lib/autopilot-runner.mjs`, `scripts/lib/autopilot-workspace.mjs`, `scripts/lib/claude-limit.mjs` → `plugins/blueprint/scripts/` (ve `lib/`). Claude eklentisinin kökü deponun kökü olduğu için `plugins/blueprint/scripts/` Claude kurulumunda da vardır; `commands/autopilot.md` yeni yolu `<PLUGIN_ROOT>/plugins/blueprint/scripts/autopilot.mjs` olarak kullanır. Eski `scripts/autopilot.mjs` yolunda yönlendirme bırakılmaz (henüz yayımlanmadı, kullanıcısı yok).
- `codex-status.mjs` içindeki saf ayrıştırıcılar (`detectLimit`, `errorLines`, `LIMIT_RE`) yeni `plugins/blueprint/scripts/lib/codex-limit.mjs`'e taşınır; `scripts/lib/codex-status.mjs` onları oradan içe aktarır ve `~/.claude` durum yardımcıları (`markLimited`, `isAvailable`, `readStatus`) yerinde kalır. Mevcut `codex-status` testleri değişmeden geçmeli.
- Yeni: Codex host katmanı, `skills/autopilot/` (+ `agents/openai.yaml`), mevcut `tests/fixtures/fake-codex.mjs`'in `exec --json` ve `exec resume` destekleyecek şekilde genişletilmesi ve testleri.
- Değişecek: Codex `feature` ve `goals` SKILL.md'leri, `plugins/blueprint/scripts/measure.mjs`, `plugins/blueprint/workflow.md`, README'nin Autopilot bölümü, yapı testleri.

## Doğrulama

- Sahte `codex` ile uçtan uca test: örnek uygulamanın kopyasında iki iş birleşir, biri limitten sonra `resume` ile sürer, riskli olan tutulur, Codex `.codex/` dışına yazamaz (sahte codex bunu taklit eder), commit'i çalıştırıcı atar.
- Gerçek `codex` ile tek işlik deneme kullanıcı onayı ister; uygulamanın sonunda, birleştirmeden önce yapılır. Doğrulanacaklar: skill'in (ya da SKILL.md yedeğinin) çalıştığı, `--json` akışında oturum kimliğinin ve kullanım bilgisinin hangi olayda geldiği, `resume`'un aynı oturumu sürdürdüğü, yazılabilir kök ayarının `exec` içinde de `sandbox` komutundaki gibi çalıştığı, sabit model kimliklerinin hesapta kabul edildiği.
- Gerçek deneme sahte codex'in varsayımlarından birini yanlışlarsa, ayrıştırıcı ve sahte codex o denemeye göre düzeltilir; tasarım değişmez. Tasarımı değiştirecek bir sonuç çıkarsa (örneğin yazılabilir kök `exec` içinde hiç çalışmıyorsa) uygulama durur ve kullanıcıya sorulur.

## Kurucuya bırakılanlar

- Host katmanının iç biçimi (nesne, modül, fonksiyon tablosu).
- `--json` olaylarının tam ayrıştırılması (gerçek denemeyle netleşir; sahte codex'in olay biçimi denemeye göre güncellenir).
- Taşıma sırasında eski `scripts/` yollarının ince bir yönlendirme olarak kalıp kalmaması.
