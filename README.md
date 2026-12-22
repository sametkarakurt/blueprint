# Blueprint

Blueprint, Codex ve Claude Code için projeden bağımsız bir geliştirme eklentisi. Önce projenin kurallarını çıkarır. Ekran değişikliklerinde seçenekleri HTML taslakta gösterir. Orta ve büyük işlerde kapsam ve tasarım onaylandıktan sonra uygulama, test ve doğrulama aynı sohbette yürür.

## Kurulum

Her iki çalışma ortamı da Node.js 22 veya üzerini gerektirir.

### Claude Code

Bu depodaki `.claude-plugin/marketplace.json` kök dizini paketler. Yerel kurulum için Claude Code içinde eklenti kaynağı olarak bu çalışma kopyasını ekle.

```text
/plugin marketplace add /path/to/blueprint
/plugin install blueprint@blueprint
```

Claude Code komutları `/blueprint:build`, `/blueprint:discover`, `/blueprint:flow-review`, `/blueprint:goals`, `/blueprint:feature`, `/blueprint:feature-review` ve `/blueprint:autopilot` biçimindedir. Komutlar `.claude/blueprint/` altındaki proje kayıtlarını kullanır. Aynı isimli bir marketplace kuruluysa kaynağını doğrula.

### Codex

Codex Desktop veya Codex CLI kullanabilirsin. Yerel Blueprint deposunu Codex'e ekle:

```sh
codex plugin marketplace add /path/to/blueprint
codex plugin add blueprint@blueprint-local
```

Yeni bir Codex sohbeti aç. Desktop kullanıyorsan uygulamayı yeniden açıp **Skills** bölümünde Blueprint'i seç. CLI'da skill'i `$` ile çağırabilir veya `/skills` menüsünden seçebilirsin.

Yeni sürümü kurmak için `codex plugin add blueprint@blueprint-local` komutunu tekrar çalıştır. Desktop'u kapatıp yeniden aç ve eski skill seçimini yeni sohbetten tekrar yap. Açık sohbetlerdeki skill bağlantıları önceki sürümün önbellek yolunu gösterebilir.

Claude Code'dan kopyalanan `/blueprint:feature` gibi komutlar Codex'e düz metin olarak ulaşabilir ve skill'i yüklemeyebilir. Codex için aşağıdaki talimatı `~/.codex/AGENTS.md` dosyasına ekleyerek her iki çağrı biçimini de destekleyebilirsin. `<BLUEPRINT_PLUGIN_ROOT>` yerine yerel marketplace kaynağındaki `plugins/blueprint` dizininin mutlak yolunu yaz.

```markdown
<!-- BEGIN BLUEPRINT CODEX ROUTING -->
## Blueprint command routing

When the user's current request explicitly starts with `/blueprint:<name>` or `$blueprint:<name>`, invoke the corresponding Blueprint skill. Supported names are `autopilot`, `build`, `discover`, `feature`, `feature-review`, `flow-review`, and `goals`. Quoted commands and examples are not invocations.

Load the selected skill before any project inspection, session claim, planning, editing, or implementation announcement. Use the installed skill path from the skill catalog when available. If the skill is not listed, read `<BLUEPRINT_PLUGIN_ROOT>/skills/<name>/SKILL.md` from the configured local Blueprint source. If neither path is available, report the missing skill and stop. Apply the skill and its shared workflow in full.

The first task-specific progress message must present the active and recommended model and effort with a task-specific reason, after the skill's model-status check. If either setting differs or is unknown, wait until the user explicitly chooses an available automatic switch or continuation with the current settings. When both match, report them and proceed. Follow the skill's same-thread continuation and verification rules.
<!-- END BLUEPRINT CODEX ROUTING -->
```

## Codex komutları

| Skill | Ne yapar |
| --- | --- |
| `$blueprint:build` | Çalışma alanını tarar, açık kararları sorar ve proje profilini yazar. Aynı skill ile profili güncelleyebilirsin. |
| `$blueprint:discover [odak]` | Profili ve önbelleğe alınmış kısa bir pazar taramasını kullanarak ürünü benzerlerinden ayıracak ya da bir üst segmente taşıyacak fikirleri sıralar. Seçtiğin fikir için hazır bir Feature isteği verir. Ürün koduna dokunmaz. |
| `$blueprint:flow-review <akış> [gez] [test] [tam]` | Birden fazla ekrana yayılan bir kullanıcı akışının haritasını çıkarır, onayına sunar ve hataları, eksikleri ve iyileştirmeleri kanıtıyla sıralar. `test` ile onayladığın senaryoya göre akışı çalışan uygulamada uçtan uca yürütür ve beklenen sonuçla karşılaştırır. Seçtiğin bulgular için hazır bir Feature isteği verir. Ürün koduna dokunmaz. |
| `$blueprint:goals [doküman yolu \| kod] [yenile]` | Projenin tamamlanması için gereken akışları koddan veya bir ürün dokümanından çıkarır, onayına sunar ve her birinin durumunu (yok, yarım, var, hatalı, geçti) Flow Review kayıtlarından izler. Sıradaki akışlar için hazır Flow Review ve Feature istekleri verir. Ürün koduna dokunmaz. |
| `$blueprint:feature <istek>` | Kapsamı netleştirir, gerekiyorsa HTML taslağı gösterir ve iş kartını onaya sunar. Onaylanan işi uygular ve doğrular. |
| `$blueprint:feature-review` | Önceki işlerin kayıtlarından iyileştirmeler önerir ve onayladığın değişiklikleri uygular. |

Her yeni Build veya Feature için ayrı sohbet aç. Aynı işle ilgili düzeltmelere o sohbette devam edebilirsin. Tasarım, iş kartı, riskli işlemler ve commit için ilgili onaylar korunur.

## Autopilot

| Komut | Ne yapar |
| --- | --- |
| `/blueprint:autopilot` | Goals listesindeki eksikleri gözetimsiz olarak tek tek `/blueprint:feature mod=otomatik` ile yaptırır. Limit dolunca bekler, yenilenince kaldığı yerden sürer. |

Önce `/blueprint:goals` ile listeyi çıkar. Sonra terminalde çalıştır:

```sh
node "<blueprint-deposu>/plugins/blueprint/scripts/autopilot.mjs" --root "<proje>"
```

`<blueprint-deposu>` Claude eklentisinin köküdür, yani Blueprint deposunun kendisi. `/blueprint:autopilot` komutu doğru yolu hazır verir.

- İşler ayrı bir çalışma kopyasında, `blueprint/autopilot-<tarih>` gece dalında toplanır. Main'e ve senin çalışma kopyana dokunmaz, hiçbir şey push edilmez ya da main'e birleştirilmez.
- Riskli işler kuyruğa alınmaz, tutulur ve raporda "Sana kaldı" başlığı altında listelenir.
- Rapor `.claude/blueprint/autopilot/report.md` dosyasına yazılır.
- Ctrl-C ile durdurabilirsin. Aynı komutu yeniden çalıştırınca kaldığı yerden sürer.
- Kullanım limiti dolunca çalıştırıcı kendisi bekler ve limit yenilenince devam eder.
- Model seçimi sorulmaz: Feature işleri Sonnet/medium, Goals güncellemesi Sonnet/low ile çalışır. Seçim ve gerekçesi raporda yazar.
- Windows desteklenmez.
- Otomatik modda Feature soru sormaz. Belirsiz yerlerde en dar ve geri alınabilir seçeneği seçer ve bunu karta "varsayım" olarak yazar. Feature Review bu işleri etkileşimli işlerden ayrı (`byMode`) gösterir.

### Codex'te Autopilot

`$blueprint:autopilot` kuyruğu gösterir ve başlatma komutunu verir. Komutu terminalde kendin çalıştır:

```sh
node "<codex-eklenti-kökü>/scripts/autopilot.mjs" --host codex --root "<proje>"
```

`<codex-eklenti-kökü>` Codex eklentisinin köküdür, yani `plugins/blueprint` klasörü.

Rapor `.codex/blueprint/autopilot/report.md` dosyasına yazılır. Her iş `codex exec` ile güvenlik kutusunda (yalnızca çalışma kopyası yazılabilir, ağ kapalı) çalışır; commit'i çalıştırıcı atar ve projenin git kancalarını çalıştırmaz. Aynı projede Claude ve Codex Autopilot aynı anda çalışmaz. Feature işleri Sol/medium, Goals güncellemesi Luna/low ile çalışır. Limit dolunca bekler ve aynı oturumu sürdürür.

## Tüm projelerde çalışma kuralları

Tüm komutlar [ortak kuralları](plugins/blueprint/workflow.md) kullanır. Mevcut proje profillerini yeniden oluşturmak gerekmez. Daha sıkı proje ve ortam kuralları korunur.

Ajan sınırları ve model tercihleri için tek kaynak `plugins/blueprint/workflow.md` dosyasıdır. Claude paketi bu dosyayı depo kökünden, Codex paketi kendi kökünden okur. İki ortam da aynı ölçüm doğrulamasını ve karşılaştırma kodunu kullanır. Kurulu kopyalar güncellenirken her iki paketi aynı kaynak sürümünden yenile.

Her yeni Blueprint işi önerilen ana modeli ve eforu, göreve özgü gerekçesini ve etkin ayarları proje incelemesinden önce gösterir. Codex Desktop otomatik geçiş aracını sunuyorsa onayınla aynı sohbette önerilen model ve eforla yeni bir tur başlatır. Sonraki turda etkin ayarları doğrular. Claude Code'un açık Blueprint komutları kendi turu için yerleşik model ve efor varsayılanlarını tanımlar. Otomatik geçiş desteklenmez veya doğrulanamazsa Blueprint mevcut ayarlarla devam etme ya da durma seçeneği sunar.

Her iş tek ajanla başlar. Sınırlar iş akışı talimatıdır. Claude uzmanlarının model alanları varsayılan seçimlerdir. Yetkili bir görev için izin verilen model doğrulanamazsa ana ajan devam eder. Claude üzerinden harici Codex çalıştırılması kullanıcının açık isteğine bağlıdır ve ajan sınırına dahildir.

Build ve Feature geçerli proje bilgisini tekrar kullanır. Geliştirme sırasında hedefli testler, teslimden önce ilgili tüm zorunlu doğrulamalar çalıştırılır.

## Proje dosyaları

Codex sürümü proje profiline ve tasarım notlarına ek olarak iş kartlarını, taslakları ve sonuçları proje kökündeki `.codex/blueprint/` altında tutar. İlk Build, önceki sürümden kalmış `.claude/blueprint/profile.md` ve `design-notes.md` dosyalarındaki kararları kullanabilir.

Sonuç raporu, yerel Codex sayaçlarına erişebildiğinde işin oturuma kaydedildiği an ile sonuç kaydı arasındaki token farkını gösterir. Sayaç kullanılamıyorsa test ve iş sonucunu yine kaydeder. Önceki sürümün iş verileri Feature Review'da ayrı bir veri kaynağı olarak incelenebilir.

Codex Feature, önbellekten gelen girdiyi, diğer girdiyi ve çıktıyı ayırır. Yalnızca çalışma sırasında açıldığı ve ana sohbete bağlı olduğu doğrulanabilen alt ajanları ayrıca raporlar. Bu değerler ana sohbetin toplamına eklenmez. Eksik ölçümler ortalamaya katılmaz. Token sayılarından fatura tutarı çıkarılmaz.

Claude Code, komutun başladığı andan itibaren aynı oturuma ait ölçülebilen ana sohbet ve alt ajan tüketimini birlikte raporlar. Önbellek yazımları yeni girdiye dahildir. Dışarıdan çalıştırılan Codex işlemleri bu toplama girmez. Aynı proje içindeki farklı sohbetlerin kayıtları oturum kimliğine göre ayrılır.

Discover az token harcayacak şekilde çalışır. Kod yerine proje profilini okur. Pazar taramasını en fazla 3 aramayla ucuz modele (Claude'da Haiku, Codex'te Luna) yaptırır ve sonucu `ideas/market.md` dosyasında 90 gün saklar. Önce tek satırlık kısa liste verir, yalnızca seçtiğin fikirleri detaylandırır. Çalışmaları ve token kullanımı `ideas.jsonl` dosyasına yazılır, Feature Review istatistiklerine karışmaz.

Flow Review de az token harcar. Önce yalnızca yönlendirme kodundan akış haritasını çıkarır ve sen onaylamadan dosya içeriği okumaz. Renk, boşluk, boş `catch`, `console.log`, `TODO` ve etiketsiz ikon butonlarını model yerine `flow-scan.mjs` betiği bulur. Kontrol listesindeki her madde için yalnızca ilgili satırları okur, detayı sadece seçtiğin bulgular için yazar. Çalışan uygulamada gezinti varsayılan olarak kapalıdır; açıldığında ekran görüntüleri ana sohbete girmez. Aynı akışın tekrar incelenmesi yalnızca değişen dosyalara bakar ve kayıtlar `flows.jsonl` dosyasına ayrı yazılır. `test` modunda senaryo bir kez yazılıp onaylanır; akışın dosyaları değişmediyse tekrar gezilmez. Ödeme ve gerçek kişiye mesaj gibi adımlara hiç basılmaz, kaydet/gönder adımlarına yalnızca izninle basılır.

Goals da az token harcar. Sayfaları, kırık linkleri, boş işleyicileri, `TODO`'ları ve ön yüz ile arka yüz arasındaki eksik uçları model yerine `goal-scan.mjs` bulur. Durumları akışları yeniden incelemeden `goal-status.mjs` Flow Review kayıtlarından hesaplar. Derin kontrol her akış için ayrı bir Flow Review sohbetinde yapılır ve kayıtlar `goals.jsonl` dosyasına ayrı yazılır.

Feature Review aynı ortamda ve aynı kapsamda yapılan işleri karşılaştırır. Beklenen TDD hatalarını, beklenmedik hataları ve eski sınıflandırılmamış hataları ayrı gösterir. Son uygulanan değişikliğin öncesini ve sonrasını elle incelemek için proje kökünde eklenti yolunu ve zaman damgasını uyarlayarak çalıştırabilirsin.

```sh
node "<plugin-root>/scripts/review-stats.mjs" --since "2026-12-19T18:00:00Z"
```

## Geliştirme

```sh
npm test
```

Kurulum ve çalışma zamanı kontrolleri için [doğrulama kaydına](docs/verification.md) bak.
