# Blueprint

Blueprint, Codex için projeden bağımsız bir geliştirme eklentisi. Önce projenin kurallarını çıkarır. Ekran değişikliklerinde seçenekleri HTML taslakta gösterir. Orta ve büyük işlerde kapsam ve tasarım onaylandıktan sonra uygulama, test ve doğrulama aynı Codex sohbetinde yürür.

## Kurulum

Codex Desktop veya Codex CLI ve Node.js 22 veya üzeri gerekir. Yerel Blueprint deposunu Codex'e ekle:

```sh
codex plugin marketplace add /path/to/blueprint
codex plugin add blueprint@blueprint-local
```

Yeni bir Codex sohbeti aç. Desktop kullanıyorsan uygulamayı yeniden açıp **Skills** bölümünde Blueprint'i seç. CLI'da skill'i `$` ile çağırabilir veya `/skills` menüsünden seçebilirsin.

## Kullanım

| Skill | Ne yapar |
| --- | --- |
| `$blueprint:build` | Çalışma alanını tarar, açık kararları sorar ve proje profilini yazar. Aynı skill ile profili güncelleyebilirsin. |
| `$blueprint:feature <istek>` | Kapsamı netleştirir, gerekiyorsa HTML taslağı gösterir ve iş kartını onaya sunar. Onaylanan işi uygular ve doğrular. |
| `$blueprint:feature-review` | Önceki işlerin kayıtlarından iyileştirmeler önerir ve onayladığın değişiklikleri uygular. |

Her yeni Build veya Feature için ayrı sohbet aç. Aynı işle ilgili düzeltmelere o sohbette devam edebilirsin. Tasarım, iş kartı, riskli işlemler ve commit için ilgili onaylar korunur.

## Tüm projelerde çalışma kuralları

Üç komut da [ortak kuralları](plugins/blueprint/workflow.md) kullanır. Mevcut proje profillerini yeniden oluşturmak gerekmez. Daha sıkı proje ve ortam kuralları korunur.

| İş kapsamı | Ana ajan dahil üst sınır |
| --- | ---: |
| Küçük, yerel değişiklik | 1 |
| Tek uygulama veya servis | 2 |
| İstemci ve sunucuda birlikte değişiklik | 3 |
| Birden fazla sistemi etkileyen mimari değişiklik | 4 |

Her iş tek ajanla başlar. Başarısız başlatmalar ve tamamlanan ajanlar da sınıra dahildir. Sınırlar iş akışı talimatıdır. Alt ajan gerekirse hesapta kullanılabilen modeller kontrol edilir. Basit işler için Luna, görsel doğrulama için Terra, geliştirme ve inceleme için Sol, istisnai karmaşık işler için Astra tercih edilir. Ana model korunur. Alt ajana yalnızca gerekli dosya yolları, kararlar ve görev bilgileri aktarılır.

Build ve Feature geçerli proje bilgisini tekrar kullanır. Geliştirme sırasında hedefli testler, teslimden önce ilgili tüm zorunlu doğrulamalar çalıştırılır.

## Proje dosyaları

Blueprint, proje profiline ve tasarım notlarına ek olarak iş kartlarını, taslakları ve sonuçları proje kökündeki `.codex/blueprint/` altında tutar. İlk Build, önceki sürümden kalmış `.claude/blueprint/profile.md` ve `design-notes.md` dosyalarındaki kararları kullanabilir.

Sonuç raporu, yerel Codex sayaçlarına erişebildiğinde işin oturuma kaydedildiği an ile sonuç kaydı arasındaki token farkını gösterir. Sayaç kullanılamıyorsa test ve iş sonucunu yine kaydeder. Önceki sürümün iş verileri Feature Review'da ayrı bir veri kaynağı olarak incelenebilir.

Feature, önbellekten gelen girdiyi, diğer girdiyi ve çıktıyı ayırır. Yalnızca çalışma sırasında açıldığı ve ana sohbete bağlı olduğu doğrulanabilen alt ajanları ayrıca raporlar. Bu değerler ana sohbetin toplamına eklenmez. Eksik ölçümler ortalamaya katılmaz. Token sayılarından fatura tutarı çıkarılmaz.

Feature Review aynı kapsamdaki işleri karşılaştırır. Beklenen TDD hatalarını, beklenmedik hataları ve eski sınıflandırılmamış hataları ayrı gösterir. Son uygulanan değişikliğin öncesini ve sonrasını elle incelemek için proje kökünde eklenti yolunu ve zaman damgasını uyarlayarak çalıştırabilirsin.

```sh
node "<plugin-root>/scripts/review-stats.mjs" --since "2026-12-19T18:00:00Z"
```

## Geliştirme

```sh
npm test
```

Kurulum ve çalışma zamanı kontrolleri için [doğrulama kaydına](docs/verification.md) bak.
