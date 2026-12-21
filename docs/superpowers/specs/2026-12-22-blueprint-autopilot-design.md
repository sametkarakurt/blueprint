# Blueprint Autopilot — tasarım

## Amaç
Kullanıcı başında olmadan da proje ilerlesin. Proje müdürü (`/blueprint:goals`) projenin eksiklerini çıkarır. Autopilot bunlardan sıradakini `/blueprint:feature`'a verir, iş bitince sonrakine geçer. Kullanım limiti dolarsa bekler, limit yenilenince kaldığı yerden devam eder. Amaç, limitin kullanıcı yokken, örneğin gece, boşa gitmemesi.

## Kullanıcının kararları
- **Kararlar otomatik:** Feature normalde kullanıcıya sunacağı önerisini kendisi uygular. Bu açık sorular, taslak seçimi ve iş kartı için geçerli. Karar kutusu veya bekleyen onay yoktur.
- **Model ve efor Claude'a bırakıldı:** Açılışta model onayı sorulmaz. Çalıştırıcı seçer ve gerekçesini raporlar.
- **Çalıştırıcı:** Terminalde çalışan yerel bir Node betiği. Masaüstü zamanlanmış görevi ve bulut zamanlayıcı seçilmedi (bkz. Yaklaşımlar).
- **Dallar:** Tek gece dalı. Her iş `blueprint/autopilot-<tarih>` dalının ucundan kendi dalını açar. Başarıyla biten iş gece dalına birleştirilir, sonraki iş öncekilerin üstüne kurulur. Her işin ayrı dalda yürümesi seçeneği seçilmedi.
- **Sıra:** Önce Goals yazılır (`docs/superpowers/plans/` altındaki Goals planı), Autopilot onun üstüne kurulur.

## Hedefler
- `/blueprint:autopilot [kuru]` komutu kuyruğu hazırlar ve çalıştırıcıyı başlatma komutunu verir. `kuru` yalnızca kuyruğu gösterir.
- `node <plugin-root>/scripts/autopilot.mjs --root <proje>` kuyruktaki her iş için yeni bir headless Claude oturumu açar (`claude -p`). Oturum bitince sonrakine geçer. Kuyruk boşalınca Goals'ı güncelleme modunda çalıştırıp kuyruğu yeniden doldurur. Yeni iş yoksa durur.
- Limit dolunca çalıştırıcı yenilenme zamanına kadar bekler, sonra aynı oturumu `--resume` ile sürdürür.
- Her iş kendi `blueprint/<slug>` dalında commit'lenir. Başarılı biten iş gece dalı `blueprint/autopilot-<tarih>`'e birleştirilir. Kullanıcı sabah gece dalını tek seferde ya da işleri ayrı ayrı inceler. Kullanıcı sabah tek bir rapordan neyin bittiğini, hangi varsayımların yapıldığını ve neyin durduğunu görür.

## Kapsam dışı / anti-hedefler
- **Main'e, temel dala veya kullanıcının çalışma kopyasına dokunmak, push veya PR açmak.** Tek birleştirme, işin dalının gece dalına alınmasıdır. Gece dalını temel dala kullanıcı birleştirir.
- **Riskli işleri gözetimsiz yapmak.** Ödeme, veri silen veya geri alınamayan migration, yetki/erişim değişikliği, kişisel veri, kırıcı API değişikliği ve dış servise gerçek istek atma bu kapsamdadır. Bunlar kuyruğa alınmaz. İş sırasında ortaya çıkarsa iş `stopped` olur ve raporda "sana kaldı" listesine girer.
- **Flow Review `test` çalıştırmaları.** Bunlar canlı uygulama, tarayıcı ve geri alınamaz adım izinleri gerektirdiğinden v1'de elle kalır. Autopilot yalnızca Feature çalıştırır.
- **Codex desteği.** v1 yalnızca Claude Code içindir. Codex karşılığı ayrı bir iş olarak ele alınır.
- **`--dangerously-skip-permissions`.** Kullanılmaz.
- **Kanıtsız "bitti".** Doğrulama kuralları otomatik modda gevşemez. Geçmeyen kriter `failed` veya `unverified` olarak kalır.

## Yaklaşımlar

### Kararlar
- **Karar kutusu.** Hazırlık otomatik yapılır, kararları kullanıcı toplu verir. Kullanıcı istemedi.
- **Canlı sohbetler.** Feature soru sorduğunda bildirim gelir. Kullanıcı yokken iş durur, bu da amaca ters.
- **Önerinin uygulanması (seçilen).** Feature her karar noktasında kullanıcıya sunacağı öneriyi uygular. Seçmediği seçenekleri ve gerekçeyi karta yazar.

### Dallar
- **Tek gece dalı (seçilen).** Bağımlı işler birbirini görür ve sabah tek dal birleştirilir. Bedeli: kötü bir iş sonrakileri etkileyebilir. Bu yüzden yalnızca testleri geçen ve risk kontrolü temiz çıkan işler birleştirilir.
- **Her iş ayrı dalda.** Her dal temiz kalır. Ama bağımlı işler birbirini görmez ve sabah çakışmaları kullanıcı çözer. Seçilmedi.

### Çalıştırıcı
- **Terminal betiği (seçilen).** Yenilenme anında devam eder ve uygulamadan bağımsızdır. Bedeli: terminal açık kalmalı, bilgisayar kapanırsa yeniden başlatılmalı. Durum diskte olduğu için kaldığı işten sürer.
- **Masaüstü saatlik zamanlanmış görev.** Terminal gerektirmez. Ama limit yenilendikten sonra en fazla 1 saat boşa gider, uygulama açık olmalı ve iki tura taşan iş için ek kilit gerekir.
- **Bulut zamanlayıcı.** Dalları GitHub'a push etmeyi gerektirir. "Push yok" kuralıyla çelişir. Elendi.

## Bileşenler

### 1. `/blueprint:autopilot` komutu
- `profile.md`, `design-notes.md` ve `goals/list.json` gerekir. Eksikse sırasıyla `/blueprint:build` veya `/blueprint:goals` istenir ve durulur. Goals'ın ilk çalıştırması (kaynak seçimi ve liste onayı) etkileşimlidir. Autopilot onu atlayamaz.
- Kuyruk, `list.json`'daki `yok`, `yarım` ve `hatalı` hedeflerden Goals'ın sıralamasıyla oluşur. Her hedef için iş, Goals'ın devir isteğiyle aynıdır. `yarım`/`hatalı` hedefte açık Flow Review bulgusu varsa o bulguların hazır Feature isteği kullanılır. Yoksa hedef `yok` gibi bir Feature isteğine çevrilir.
- **Risk filtresi:** Hedefin adı, kanıtı veya bulgusu riskli kategorilere dokunuyorsa hedef kuyruğa değil `held` listesine gider ve nedeni yazılır.
- Kuyruk `.claude/blueprint/autopilot/queue.json`'a yazılır. Komut kuyruğu kısa liste olarak gösterir ve kullanıcının terminalde çalıştıracağı tek satırlık komutu verir. Komut çalıştırıcıyı kendisi başlatmaz, çünkü Bash aracında uzun süreli süreç sohbete bağlı kalır.
- Önerilen model: Haiku / low. Liste zaten var, yalnızca süzülüp sıralanıyor.

### 2. `scripts/autopilot.mjs` çalıştırıcısı
- **Tek örnek:** `autopilot/runner.lock` (pid ve başlangıç zamanı). Canlı bir pid varsa ikinci örnek başlamaz. Ölü pid kilidi devralınır.
- **Ayrı çalışma kopyası:** Çalıştırıcı kullanıcının kopyasına dokunmaz. İlk çalıştırmada temel dalın ucundan `git worktree add` ile ayrı bir çalışma kopyası açar (konum kurucuya bırakıldı). Kullanıcının kopyasındaki `.claude/blueprint/` dizinini oraya sembolik link olarak bağlar. Böylece profil, Goals listesi ve sonuçlar tek yerde kalır. Temel dal, başlatıldığı andaki geçerli dal ya da `--base` ile verilen daldır.
- **Gece dalı:** Bir çalıştırmanın ilk işinden önce temel dalın ucundan `blueprint/autopilot-<YYYY-AA-GG>` açılır. Aynı gün yeniden başlatılırsa mevcut gece dalı kullanılır. Her iş gece dalının o anki ucundan `blueprint/<slug>` açar. İş `done` biterse ve kodda risk kontrolü temiz çıkarsa çalıştırıcı işin dalını gece dalına `git merge --no-ff` ile birleştirir. `stopped`, `failed` ve `needs_review` işler birleştirilmez, kendi dallarında kalır. Birleştirmede çakışma olursa birleştirme geri alınır (`git merge --abort`), iş `needs_review` olur ve sonraki iş birleştirilmemiş haliyle devam eder. Birleştirme yalnızca çalıştırıcının kendi çalışma kopyasında yapılır. Temel dala ve kullanıcının kopyasına dokunulmaz.
- **Her iş için:**
  1. Çalışma kopyası temiz değilse çalıştırıcı durur ve nedenini yazar. Önceki işin artığına dokunmaz.
  2. Model ve efor seçilir: Feature için Sonnet / medium (riskli ve cross-stack işler zaten kuyrukta yok), Goals güncellemesi için Haiku / low. Seçim ve gerekçe duruma yazılır.
  3. `claude -p "/blueprint:feature <istek> mod=otomatik" --model <m> --effort <e> --permission-mode auto --output-format stream-json` çalıştırılır. `git push`, `git merge`, `git rebase`, `gh pr` ve dış servise yazan komutlar `--disallowedTools` ile engellenir. İlk olaydan `session_id` alınır ve hemen `state.json`'a yazılır.
  4. Süreç bitince `features/<slug>/result.json` okunur: `done` veya `stopped`. Sonuç rapora eklenir, sonraki işe geçilir.
- **Limit:** Çıktıda kullanım limiti hatası görülürse (bkz. 4) yenilenme zamanı okunur ve iş `waiting_limit` olarak işaretlenir. Çalıştırıcı o zamana kadar uyur (+2 dakika pay), sonra `claude -p --resume <session_id> "Limit yenilendi. Aynı Blueprint işine kaldığın yerden, otomatik modda devam et."` ile sürdürür. Zaman okunamazsa 30 dakika aralıkla yeniden dener.
- **Diğer hatalar:** Limit dışı bir çöküş veya sonuç dosyası olmadan bitiş, aynı oturum sürdürülerek bir kez yeniden denenir. Yine olmazsa iş `failed` olur ve sonrakine geçilir. Üst üste 3 iş `stopped` veya `failed` olursa çalıştırıcı durur, çünkü sorun büyük ihtimalle sistemiktir.
- **Uyku:** macOS'ta çalıştırıcı kendini `caffeinate -i` altında yeniden başlatır. Diğer sistemlerde uyarı yazar ve devam eder.
- **Durdurma ve sürdürme:** Ctrl-C mevcut `claude` sürecini sonlandırır, durumu kaydeder ve kilidi bırakır. Yeniden başlatınca `running` veya `waiting_limit` işi aynı `session_id` ile sürdürülür.
- **Kuyruk bitince:** Goals güncelleme modu headless çalıştırılır (`/blueprint:goals mod=otomatik`). Bu modda soru sorulmaz, devir yapılmaz, yalnızca durumlar güncellenir. Ardından kuyruk 1. bölümdeki kurallarla yeniden oluşturulur. Yeni iş yoksa rapor kapatılır ve çalıştırıcı çıkar.

### 3. Feature `mod=otomatik`
`commands/feature.md`'ye bir bölüm eklenir. Argümanda `mod=otomatik` varsa:
- Model ve efor kontrolü yapılmaz. Etkin ayarlar yalnızca raporlanır.
- Kullanıcıya soru sorulmaz (AskUserQuestion yok). Her açık soruda Feature, etkileşimli modda önereceği cevabı seçer. Yoksa en dar ve geri alınabilir seçeneği seçer. Karta `Varsayımlar` bölümü eklenir: soru, seçilen, diğer seçenekler, gerekçe.
- Taslak etkileşimli moddaki gibi hazırlanır (`mock.html`). Feature önerdiği seçeneği seçer ve neden seçtiğini yazar. Önizleme açılmaz.
- Kart otomatik onaylanır. Kart bir risk kategorisine (Kapsam dışı) dokunuyorsa veya kapsam cross-stack ya da large çıkarsa iş uygulanmadan `stopped` olur. Nedeni `stop_reason: "onay gerekiyor: …"` olarak yazılır.
- Çalıştırıcı işin dalını (`blueprint/<slug>`, gece dalının ucundan) önceden açar. Feature bu dalda çalışır, yeni dal açmaz. Doğrulama kuralları aynen uygulanır. Commit kullanıcıya sorulmadan yalnızca bu dala ve yalnızca işin dosyalarıyla yapılır. Push, merge ve PR yapılmaz. Harici Codex işi başlatılmaz.
- `result.json`'a `mode: "otomatik"` ve `assumptions` (sayı ve kısa liste) eklenir. `measure.mjs record` aynen çalışır. Feature Review, otomatik ve etkileşimli işleri ayrı gruplarda karşılaştırır.
- Aynı oturumda "devam et" ile sürdürme etkileşimli kurallarla aynı işi sürdürür. Session-lock, komut olmayan istemi engellemez.

### 4. Limit tespiti
- Yeni bir `scripts/lib/claude-limit.mjs`, `codex-status.mjs`'teki `detectLimit` desenini izler. Yalnızca `claude -p` akışındaki hata/sonuç olaylarına bakar. Araç çıktılarındaki "rate limit" gibi metinler sayılmaz.
- Mesajdaki yenilenme zamanını (epoch, saat veya "N saat/dakika sonra") okur. Biçimler gerçek çıktılardan alınan fixture'larla test edilir. Okunamayan biçim, 30 dakikalık yeniden deneme olarak ele alınır.

### 5. Rapor ve kayıt
- `.claude/blueprint/autopilot/state.json`: kuyruk, mevcut iş, `session_id`, durumlar (`queued`, `running`, `waiting_limit`, `done`, `stopped`, `failed`, `held`), model ve efor seçimleri, limit beklemeleri.
- `.claude/blueprint/autopilot/report.md`: her iş bitince güncellenir. İçerik:
  - Üstte özet: `Biten 4 · Duran 1 · Bekleyen 3 · Sana kaldı 2 · Limit beklemesi 2 kez (toplam 5 sa 10 dk)`.
  - İş başına tek satır: dal, durum, model/efor, varsayım sayısı, doğrulanmayan kriterler.
  - Sona doğru "Sana kaldı" listesi: tutulan ve duran işler, nedenleriyle.
- Çalıştırıcı log dosyası: `autopilot/runner.log`. Sohbet içerikleri değil, yalnızca olay satırları tutulur.

### 6. Session-lock ve ölçüm
- `session-lock.mjs` regex'ine `goals` ve `autopilot` eklenir. Her Feature yeni oturumda başladığından mevcut kural değişmez.
- `measure.mjs`'e `record-autopilot` eklenir. Satırlar `autopilot.jsonl`'a yazılır: iş sayısı, durum dağılımı, limit bekleme sayısı ve süresi. Feature token'ları her işin kendi `record` satırında kalır.

## Dokunulacak yerler
- Claude: `commands/autopilot.md` (yeni), `commands/feature.md` (`mod=otomatik` bölümü), `commands/goals.md` (`mod=otomatik` güncelleme modu), `scripts/autopilot.mjs` (yeni), `scripts/lib/claude-limit.mjs` (yeni), `scripts/session-lock.mjs`, `scripts/measure.mjs`.
- Ortak: `plugins/blueprint/scripts/lib/autopilot.mjs` (kuyruk oluşturma, risk filtresi, durum doğrulaması), `templates/autopilot-state.example.json`, `templates/result.example.json` (`mode`, `assumptions`), `templates/card.md` (`Varsayımlar`), `workflow.md` (otomatik mod cümlesi ve model seçimi), README.
- Testler: kuyruk ve risk filtresi birim testleri, limit tespiti fixture testleri, çalıştırıcının sahte `claude` ikilisiyle uçtan uca testi (`BLUEPRINT_CLAUDE_BIN` ile değiştirilebilir). Bu testte iş biter, limit gelir ve sürdürülür, çöker ve bir kez yeniden denenir, üst üste 3 hata olur ve çalıştırıcı durur, Ctrl-C sonrası sürdürülür. Bunlara ek olarak yapı testleri ve session-lock testleri.

## İnceleme sonrası netleşenler (benim kararlarım)
- **İzinler:** `--permission-mode auto` yanında çalıştırıcı bir `--allowedTools` listesi verir: Read/Edit/Write/Glob/Grep, Agent, profildeki test/lint/build komutları ve `git status|diff|add|commit|switch -c|log`. Headless oturumda izin verilmeyen araç reddedilir ve oturum beklemez. İşi bitiremeyen ret iş `stopped` olur. `AskUserQuestion` da `--disallowedTools`'a eklenir. Böylece otomatik modda soru sorulamaz ve komut metninde gözden kaçan bir soru adımı oturumu kilitleyemez. Feature'ın tüm onay noktaları (model kontrolü, önizleme, taslak, kart, Codex devri, commit) otomatik modda kapalıdır. Cevapsız kalan karar işi `stopped` yapar.
- **Slug ve sonuç:** Slug'ı çalıştırıcı belirler (hedefin Goals slug'ı) ve istekte `slug=<slug>` olarak verir. Feature bu slug'ı kullanır. Bir iş, `features/<slug>/result.json` işin başlangıç zamanından sonra yazıldıysa bitmiş sayılır. Daha eski sonuç dosyası yok sayılır.
- **Goals arayüzü:** Goals tasarımındaki `list.json` şeması, durumlar ve devir istekleri olduğu gibi kullanılır. Autopilot'un Goals'a eklediği tek şey `mod=otomatik` güncelleme modudur.
- **Başarısız işten kalan değişiklik:** Çalıştırıcı kendi çalışma kopyasında kalan değişiklikleri işin dalına `wip:` commit'i olarak kaydeder. Sonra temel dala döner ve sonraki işe geçer. Hiçbir şey silinmez, run da durmaz.
- **Yeniden deneme bütçesi:** İş başınadır. Limit beklemeleri hata sayılmaz ve "üst üste 3 hata" sayacını artırmaz. Okunamayan limit zamanında bekleme 30 dakikadan başlar ve her denemede iki katına çıkar, en fazla 2 saat. `--resume` başarısız olursa (oturum bulunamadı) iş aynı istekle yeni bir oturumda bir kez daha başlatılır. Feature diskteki kartından devam eder.
- **Kodda risk kontrolü:** Bir iş `done` bittiğinde çalıştırıcı dalın diff'ini risk yollarına göre tarar (migration, auth/izin, ödeme, `.env`). Eşleşme varsa iş `done` yerine `needs_review` olur ve raporda ayrıca gösterilir. Güvenlik çizgisi yalnızca istem metnine bağlı kalmaz.
- **Blueprint durumu:** `.claude/blueprint/` git'te izleniyorsa çalıştırıcı başlamaz ve nedenini yazar. İzlenmiyorsa sonuç dosyalarının kullanıcının kopyasına sembolik link üzerinden yazılması sorun değildir, çünkü bunlar ürün kodu değil.
- **Temel dal:** Gece dalı, başlatıldığı andaki geçerli dalın son commit'inden açılır. Commit'lenmemiş değişiklikler çalışma kopyasına geçmez. Varsa çalıştırıcı başlangıçta bunu uyarı olarak yazar.
- **Platform:** v1'de macOS ve Linux desteklenir. Windows desteklenmez ve çalıştırıcı başlangıçta bunu söyler.

## Kurucuya bırakılanlar
Komut metinlerinin ifadesi; çalışma kopyasının konumu ve adı; risk filtresinin anahtar kelime listesi; rapor biçiminin ayrıntıları; limit mesajı regex'leri (fixture'lara dayanarak); `--disallowedTools` desenlerinin tam listesi; test ayrıntıları.
