# Blueprint doğrulama kaydı

Blueprint 0.2.0, macOS üzerinde Codex CLI 0.141.0 ve Node.js 22 ile doğrulandı.

| Kontrol | Sonuç |
| --- | --- |
| Yerel kurulum | Codex marketplace paketi kurdu ve Blueprint'i etkinleştirdi. |
| Skill keşfi | Uygulama sunucusu kaynak depo dışındaki çalışma alanında `blueprint:build`, `blueprint:feature` ve `blueprint:feature-review` skill'lerini listeledi. |
| Küçük iş | Kurulu Feature skill'i izole Git projesinde bir metni değiştirdi, testi çalıştırdı, iş kartı ve sonuç kaydı üretti. |
| Kurulu çalışma zamanı | Aynı işe devam etme, aynı sohbette ikinci işi engelleme, token farkı, tekrarlanan kayıtları tekilleştirme ve inceleme başarılı. macOS'ta sembolik bağlantı üzerinden çağırma regresyon testi de geçti. |
| Testler | Blueprint testlerinin 22'si ve örnek uygulamanın testi geçti. |

Token kaydı, ilk iş kaydında görülen kümülatif sayaç ile sonuç yazıldığı andaki sayaç arasındaki farkı kullanır. Sayaçlardan biri okunamazsa kullanım bilinmiyor olarak kaydedilir. Bu aralıkta aynı sohbette yapılan diğer işler de farkın içinde olabilir.

`docs/superpowers/` önceki sürümün tarihsel tasarım ve uygulama planlarını içerir.
