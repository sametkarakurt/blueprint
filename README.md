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

## Proje dosyaları

Blueprint, proje profiline ve tasarım notlarına ek olarak iş kartlarını, taslakları ve sonuçları proje kökündeki `.codex/blueprint/` altında tutar. İlk Build, önceki sürümden kalmış `.claude/blueprint/profile.md` ve `design-notes.md` dosyalarındaki kararları kullanabilir.

Sonuç raporu, yerel Codex sayaçlarına erişebildiğinde işin oturuma kaydedildiği an ile sonuç kaydı arasındaki token farkını gösterir. Sayaç kullanılamıyorsa test ve iş sonucunu yine kaydeder. Önceki sürümün iş verileri Feature Review'da ayrı bir veri kaynağı olarak incelenebilir.

## Geliştirme

```sh
npm test
```

Kurulum ve çalışma zamanı kontrolleri için [doğrulama kaydına](docs/verification.md) bak.
