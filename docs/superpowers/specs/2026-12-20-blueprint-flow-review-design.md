# Blueprint Flow Review — tasarım

## Amaç
Var olan bir kullanıcı akışını (ör. "beslenme programı oluşturma": birden fazla ekrana yayılan tek iş) inceleyip hataları, eksikleri ve iyileştirme fırsatlarını kanıtıyla, önceliğe göre sıralı kısa bir liste olarak veren yeni bir Blueprint komutu. Kullanıcı seçtiği bulguları hazır bir `/blueprint:feature` isteğiyle düzelttirir.

Neden akış, tek ekran değil: asıl hatalar çoğunlukla ekranlar arasındaki geçişlerde çıkar (geri dönünce veri kaybı, yarıda bırakma, son adımda hata sonrası nereye dönüldüğü). Tek ekrana bakan bir ajan bunları göremez.

Az token harcaması Discover'daki gibi birinci derece kısıttır.

## Hedefler
- `/blueprint:flow-review <akış adı | başlangıç ekranı/route | URL | ekran görüntüsü> [gez]` (Claude) ve `$blueprint:flow-review` (Codex).
- Ürün koduna dokunmaz; yalnızca Blueprint durum klasörüne yazar (`.claude/blueprint/flows/`, `flows.jsonl`; Codex'te `.codex/blueprint/` altında aynısı).
- Çıktı: onaylanmış akış haritası → en fazla 12 bulguluk kısa liste → seçilen bulgular için tek bir hazır `/blueprint:feature` isteği.
- Aynı akışın ikinci incelemesi artımlı ve ucuz: yalnızca değişen dosyalar ve açık bulgular kontrol edilir.

## Kapsam dışı / anti-hedefler
- Kod düzeltmek, branch açmak, test yazmak (bunlar Feature'ın işi; onay ve test zinciri tek yerde kalır).
- Tüm uygulamayı taramak. Bir çalıştırma = bir akış, en fazla 8 ekran; daha büyük akış alt akışlara bölünür ve kullanıcıya hangisiyle başlanacağı sorulur.
- Kanıtsız bulgu. Kod satırı (`dosya:satır`) veya ekranda görülen somut bir şey yoksa bulgu listeye girmez.
- Ekran görüntülerini ana sohbete almak.
- Tahmini token rakamlarını ölçüm gibi sunmak.
- Gezinti sırasında geri alınamaz bir işlem yapmak (son kaydet/gönder/öde adımı, gerçek kullanıcıya mesaj vb.).

## Akış (komutun adımları)

### 1. Başlangıç
- `profile.md` ve `design-notes.md` okunur; yoksa yeni sohbette `/blueprint:build` istenir ve durulur.
- Akış slug'ı (kebab-case, ör. `beslenme-programi-olusturma`) ve çalıştırma adı `<YYYY-AA-GG>-<8 hex>` belirlenir.
- `flows/<akış>/map.json` varsa artımlı mod (bkz. 6).

### 2. Akış haritası (ucuz, onaylı)
- Girdi serbest metinse ekran/route dosya adları ve metinlerde Grep ile başlangıç ekranı bulunur; girdi route/dosya ise oradan başlanır. URL verildiyse route'a çevrilir. Ekran görüntüsü verildiyse görüntüdeki başlık/metinle ekran bulunur ve görüntü yalnızca o ekranın kanıtı olarak kullanılır.
- Profildeki router/navigasyon yapısına göre yalnızca yönlendirme çağrıları (navigate/push/Link/router tanımları vb.) Grep'lenerek akışın sonuna kadar gidilir. Dosya gövdeleri okunmaz.
- Kullanıcıya gösterilir ve onay beklenir:
  ```
  Akış: Beslenme programı oluşturma (5 ekran)
  Hedef seçimi → Kişisel bilgiler → Öğün tercihleri → Alerjiler → Önizleme → [Kaydet]
  Yan dallar: Önizleme → "Düzenle" → Öğün tercihleri
  Doğru mu? Eksik/fazla ekran var mı?
  ```
- Onaylanan harita `flows/<akış>/map.json`'a yazılır: adımlar (ad, route, ana dosya, kullandığı bileşen dosyaları, çağırdığı API uçları), yan dallar ve her dosyanın git blob özeti (`git hash-object`).

### 3. Deterministik tarama (`flow-scan.mjs`, sıfır model token'ı)
Haritadaki dosya listesini ve design-notes'u alır, kısa satırlar döndürür (`kural · dosya:satır · değer`). İlk sürüm kuralları:
- design-notes'ta tanımlı olmayan renk (hex/rgb/hsl) ve boşluk/yarıçap değerleri,
- boş `catch` / yutulan hata,
- `console.log`, `TODO`, `FIXME`,
- erişilebilirlik etiketi olmayan tıklanabilir öğeler (ikon butonlar).
JS/TS/JSX/TSX ve CSS dosyalarını destekler; desteklemediği dosyaları atlar ve bunu çıktıda söyler. Script ürün kodunu değiştirmez, ağ kullanmaz.

### 4. Model incelemesi (hedefli okuma)
Dosyalar baştan sona okunmaz. Kontrol listesinin her maddesi için Grep yapılır, yalnızca eşleşen satır aralıkları okunur. İki düzey:
- **Akış düzeyi:** geri dönünce verinin korunması; yarıda bırakma / taslak; ilerleme göstergesi; gereksiz veya birleştirilebilir adım; çift gönderim (buton kilidi, idempotency); son adımdaki hatadan sonra nereye dönüldüğü ve girilenlerin korunup korunmadığı; başarı sonrası kullanıcıyı ne beklediği; adımlar arası dil, hitap ve bileşen tutarlılığı; derin linkle ortadaki bir adıma gelince ne olduğu.
- **Ekran düzeyi:** design-notes "Davranış ve içerik" durumları (yükleniyor, boş, hata, çevrimdışı, başarı, silme onayı); form doğrulama; tarih/sayı/para biçimi; erişilebilirlik kuralları; birincil butonun yeri; metinler.
- Discover'ın `ideas/market.md` önbelleği varsa iyileştirme önerilerinde kullanılabilir; yeni web araması yapılmaz.

### 5. Kısa liste
En fazla 12 satır, sıralama: önce hatalar, sonra önem, sonra düşük efor.
`N. [hata|eksik|iyileştirme] <Adım>: Başlık — kanıt (dosya:satır veya ekranda görülen) · önem X/3 · efor Y/3 [· ekranda doğrulanmadı]`
- Akış düzeyi bulgularda adım alanı geçiş olarak yazılır (`Alerjiler → geri → Öğün tercihleri`).
- Yalnızca ekranda doğrulanabilecek bulgular (yerleşim, taşma, görsel sıra) koddan şüpheleniliyorsa `ekranda doğrulanmadı` etiketiyle girer.
- Kullanıcı numara seçer veya reddeder. Seçilmeden detay yazılmaz.

### 6. Seçilenlerin detayı ve Feature isteği
- Seçilen her bulgu için ilgili satır aralığı okunur; en fazla ~8 satır: ne oluyor, nasıl tekrar üretilir, önerilen davranış, riskler (veri, yetki, kişisel veri, ödeme, kırıcı değişiklik).
- Tüm seçilenler tek isteğe toplanır:
  ```
  /blueprint:feature <akış adı: hedef, düzeltilecek bulgular madde madde, sınırlar>
  ```

### 7. Kayıt
- `flows/<akış>/<run>.md` (harita, liste, detay) ve `flows/<akış>/<run>.json`.
- Ölçüm Discover'daki gibi: Claude'da `measure.mjs record-flow --run flows/<akış>/<run>.json`, Codex'te `session-lock.mjs claim flow-review <run>` + aynı `record-flow`. Satırlar `flows.jsonl`'a yazılır; `metrics.jsonl` ve `ideas.jsonl` kirlenmez. Satıra toplam token ile birlikte incelenen ekran sayısı ve gezinti yapılıp yapılmadığı da yazılır (ekran başına maliyeti izlemek için).
- Kapanış 3 satır: seçilen bulgular, raporun yolu, "isteği yeni bir sohbette `/blueprint:feature` ile başlat".

## Artımlı mod (aynı akışın tekrar incelenmesi)
- `map.json`'daki dosyaların blob özetleri yeniden hesaplanır. Değişmeyen dosyalar okunmaz, taranmaz.
- Önceki çalıştırmadaki `open`/`picked` bulgular değişen dosyalarda yeniden kontrol edilir ve `fixed` ya da hâlâ açık olarak işaretlenir. `rejected` bulgular tekrar önerilmez.
- Yönlendirme dosyalarından biri değiştiyse harita yeniden çıkarılır ve tekrar onaya sunulur.

## Çalışan uygulamada gezinti (varsayılan kapalı)
- Kullanıcının kararı: varsayılan kapalı. Yalnızca kullanıcı `gez` derse ya da kısa listede `ekranda doğrulanmadı` bulgu varken kullanıcı onlar için gezinti isterse yapılır.
- Profildeki "Uygulamayı çalıştırma ve ekranı görme" komutu ve hostta bir tarayıcı/simülatör aracı gerekir. Biri yoksa bunu söyler, gezinti yapılmaz.
- Yalnızca yerel geliştirme ortamında, projenin seed/fixture test verisiyle. Son geri alınamaz adımda (kaydet, gönder, öde, sil) durulur; kullanıcı açıkça izin vermedikçe basılmaz. Giriş gerekiyorsa kullanıcıya bırakılır veya projenin test hesabı kullanılır; gerçek parola girilmez.
- Gezintiyi tek yardımcı ajan yapar: Claude'da yeni `blueprint:flow-walker` (Sonnet, düşük efor), Codex'te Terra / low. Önce metin/erişilebilirlik ağacı, ekran görüntüsü yalnızca yerleşim için, adım başına en fazla 1. Ana ajana görüntü değil en fazla 10 satırlık yazılı özet döner (adım başına: uyumlu / farklı: …, konsol hataları). Model doğrulanamazsa ana ajan gezer ama yine metin ağacını tercih eder.
- Uygulamayı ana ajan başlatır (profildeki komutla, hostun izin akışı içinde) ve walker'a yalnızca adresi/cihazı verir. Walker'ın araçları (benim kararım): `tools` alanı boş bırakılır ki hosttaki tarayıcı/simülatör MCP araçları (adları ortama göre değişir) miras alınsın; `disallowedTools` ile `Bash`, `Edit`, `Write`, `NotebookEdit` kapatılır. Walker uygulama başlatamaz, dosya yazamaz. Kurucu bu frontmatter alanının Claude Code'da desteklendiğini doğrular; desteklenmiyorsa walker yerine ana ajan gezer.

## Token kuralları (özet)
1. Harita yalnızca yönlendirme Grep'i ve dosya adlarıyla çıkarılır, onaydan önce derin okuma yok.
2. Mekanik kontroller `flow-scan.mjs`'te, model token'ı harcamaz.
3. Dosya gövdesi yerine kontrol maddesi başına hedefli satır aralığı; detay okuması yalnızca seçilen bulgular için.
4. Ekran görüntüleri ana sohbete girmez; gezinti varsayılan kapalı.
5. Tekrar inceleme artımlı (blob özetleri).
6. Sınırlar: akış ≤ 8 ekran, liste ≤ 12 bulgu, adım başına ≤ 1 ekran görüntüsü.
7. Hedef rakam konmaz; ilk gerçek ölçümlerden sonra Feature Review ile belirlenir.

## Model ve ajan sınırı
- Ana model değişmez; harita, inceleme ve puanlama ana modelde.
- Kapsam "medium": en fazla 2 ajan (ana + `flow-walker`). Yardımcı ajan hakkı haritaya değil gezintiye ayrılır, çünkü en pahalı ve bağlamı en çok şişiren adım ekran görüntüleridir.

## Yaklaşımlar
- **A. Kod + deterministik tarama, isteğe bağlı çalışan uygulamada gezinti (seçilen).** Hatanın nedenini ve satırını gösterir; ekrana özgü sorunlar istenince gezintiyle doğrulanır.
- B. Yalnız kod. En ucuz ama taşan yazı, yanlış görsel sıra gibi yalnızca ekranda görünen sorunları kaçırır ve bunları işaretleyecek yolu yoktur.
- C. Yalnız ekran görüntüsü / gezinti. Görüneni yakalar ama nedeni ve satırı gösteremez, her çalıştırma pahalıdır.
- Ayrıca düşünülen ve elenen: bulguları komutun kendisinin düzeltmesi. Feature'ın branch, test ve onay zincirini kopyalamayı gerektirdiği için elendi (benim kararım; kullanıcı itiraz etmedi).
- Birim olarak tek ekran yerine akış kullanıcının kararıdır.

## Çalışma kaydı (`flows/<akış>/<run>.json`)
```
{ run, date, flow, input, incremental, walked, screens: <sayı>, agent_attempts,
  findings: [{ id, level: "akış"|"ekran", type: "hata"|"eksik"|"iyileştirme",
               step, title, evidence, severity: 1-3, effort: 1-3,
               on_screen: "doğrulandı"|"doğrulanmadı"|"gerekmez",
               status: "listed"|"picked"|"rejected"|"fixed" }] }
```
Bulgu `id`'si akış içinde kalıcıdır (`<adım-slug>-<kısa-başlık-slug>`); artımlı mod önceki bulguları bununla eşler.

## Dokunulacak yerler (Discover ile aynı desen)
- Claude: `commands/flow-review.md`, `agents/flow-walker.md`, `scripts/session-lock.mjs` (komut regex'ine `flow-review`), `scripts/measure.mjs` (`record-flow`, `flows.jsonl`, marker komut listesine `flow-review`).
- Codex: `plugins/blueprint/skills/flow-review/SKILL.md` + `agents/openai.yaml`, `plugins/blueprint/scripts/session-lock.mjs` (`claim flow-review <run>`), `plugins/blueprint/scripts/measure.mjs` (`record-flow`).
- Ortak: `plugins/blueprint/scripts/flow-scan.mjs` (+ `lib/flows.mjs` doğrulama), `plugins/blueprint/templates/flow-run.example.json`, `workflow.md` giriş cümlesine Flow Review, README tablosu ve kısa token paragrafı.
- Testler: yapı testleri (her iki host), `flow-scan` kuralları için fixture'lı birim testleri, `record-flow` ve session-lock testleri, run JSON doğrulaması.

## İnceleme sonrası netleşenler
- **Ölçüm penceresi:** Discover ile aynı. `currentSession` marker listesine ve sahiplik kontrolüne `flow-review` eklenir; pencere komutun başladığı andan itibaren ana sohbet + walker dahil tüm alt ajanları sayar (`agentUsage`). `agent_attempts` walker başlatma denemelerini sayar (başarısızlar dahil), gezinti yoksa 0.
- **İki `measure.mjs` kopyası:** depodaki mevcut desen korunur. Doğrulama ve ortak mantık `plugins/blueprint/scripts/lib/flows.mjs`'te; kök (Claude) ve eklenti (Codex) `measure.mjs` dosyaları kendi `recordFlow` fonksiyonunu `recordIdeas` örneğine göre ekler. Mevcut farklılıklar düzeltilmeye çalışılmaz.
- **Artımlı mod kuralları (benim kararım):** kanıt dosyası değişmeyen bulgu kontrol edilmeden durumunu korur. Yeni bulgu yalnızca değişen dosyalardan aranır; akış düzeyi kontroller ise geçişin iki ucundaki dosyalardan biri değiştiyse o geçiş için tekrar yapılır. Kullanıcı `tam` derse artımlı mod atlanıp baştan incelenir.
- **design-notes token'ları (benim kararım):** `flow-scan` yalnızca `ad = değer` biçimindeki satırları token sayar (şablonun "token adı = değer" biçimi). Hiç token bulamazsa renk/boşluk kuralını atlar, çıktıya `token bulunamadı, renk/boşluk kontrolü atlandı` yazar; tahmin yapmaz.

## Kurucuya bırakılanlar
Komut ve skill metinlerinin ifadesi; `flow-scan` kurallarının tam regex'leri ve design-notes'tan token değerlerini okuma biçimi; `lib/flows.mjs` doğrulamasının ayrıntıları; test ayrıntıları; README metni.
