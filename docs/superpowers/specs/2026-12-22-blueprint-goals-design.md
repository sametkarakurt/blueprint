# Blueprint Goals ve Flow Review test modu — tasarım

## Amaç
Projenin "bitmesi" için gereken her şeyi tek bir hedef listesinde görmek ve ilerlemeyi zaman içinde izlemek. Odak yeni özellik bulmak değil (o Discover'ın işi), projenin kendi eksikleri: hiç yazılmamış akışlar, yarım kalmış akışlar ve var olup doğru çalışmayan akışlar.

İki rol var:
- **Proje müdürü:** hangi akışların olması gerektiğini çıkarır, her birinin durumunu tutar, sıradaki işi önerir. Yeni `/blueprint:goals` komutu, ana ajanda.
- **Tester:** var olan bir akışı yerel ortamda, test verisiyle, onaylı bir senaryoya göre uçtan uca yürütür ve sonucu beklenenle karşılaştırır. Flow Review'a eklenen `test` seçeneği, gezintiyi `flow-walker` yapar.

Az token harcaması Discover ve Flow Review'daki gibi birinci derece kısıttır.

## Hedefler
- `/blueprint:goals [doküman yolu | kod] [yenile]` (Claude) ve `$blueprint:goals` (Codex).
- Hedef listesinin kaynağı kullanıcıya seçtirilir: **koddan çıkar** veya **doküman var** (yol istenir).
- Her hedefin durumu tek bakışta görünür ve bir sonraki çalıştırmada Flow Review kayıtlarından kendiliğinden güncellenir: `yok`, `yarım`, `var`, `hatalı`, `geçti`. Liste başında özet: `Tamamlanma: 7/15 geçti`.
- Bir çalıştırmada derinlemesine kontrol edilecek akışları kullanıcı seçer (varsayılan: öncelikli ilk 3). Seçilenler ayrı sohbetlerde Flow Review'a, `yok` olanlar hazır bir `/blueprint:feature` isteğine devredilir.
- `/blueprint:flow-review <akış> test`: onaylı haritadan senaryo yazar, kullanıcıya onaylatır, `flow-walker` ile yürütür; kalan adımlar bulgu olur.
- İki komut da ürün koduna dokunmaz; yalnızca Blueprint durum klasörüne yazar.

## Kapsam dışı / anti-hedefler
- Pazara bakarak yeni özellik önermek (Discover'ın işi). Goals yalnızca projenin olması gereken akışlarına bakar.
- Kalıcı otomatik test (Playwright vb.) yazmak. Ürün kodu sayılır; kullanıcı isterse hazır bir `/blueprint:feature` isteği olarak devredilir.
- Tüm akışları tek çalıştırmada derinlemesine incelemek. Goals yalnızca liste ve durum tutar; derin kontrol akış başına ayrı Flow Review sohbetinde yapılır.
- Kanıtsız hedef veya durum. Her hedefin kaynağı (doküman bölümü, kod ipucu `dosya:satır` ya da "kullanıcı ekledi") ve her durumun dayanağı (Flow Review çalıştırması) yazılıdır.
- Gerçek veriyle, yerel geliştirme ortamı dışında gezinti; ödeme, gerçek kişiye mesaj, gerçek alıcıya SMS/e-posta kodu gibi adımlara basmak.
- Kullanıcının onaylamadığı beklenen sonuçlarla test geçti/kaldı demek.

## Yaklaşımlar
- **A. Her şey tek komutta, tek sohbette.** Tek rapor; ama birkaç akışın derin incelemesiyle sohbet şişer ve Flow Review'ın harita, artımlı mod, kayıt mantığı ikinci kez yazılır. Token kuralı yüzünden elendi.
- **B. Goals hem proje müdürü hem tester; akış içi kontrol ayrı Flow Review oturumlarında.** Flow Review değişmez; ama tester'ın akış haritasını ayrıca çıkarması gerekir, aynı akış iki yerde iki kayıtla izlenir. Elendi.
- **C. Goals proje müdürü; tester Flow Review'a `test` seçeneği olarak eklenir (seçilen).** Bir akış için gereken her şey (harita, artımlı mod, gezinti ajanı, kayıt) zaten Flow Review'da; tester oraya eklenince tekrar olmaz. Goals hafif kalır, her sohbet küçük kalır. Bedeli: Flow Review değişir ve derin kontrol birden fazla sohbete yayılır.
- Kullanıcının kararları: kaynak seçimi (kod / doküman), tester derinliği **B: senaryo dosyası + gezinti**, yaklaşım **C**, atlanan adımları olan akış **işaretli `geçti`**.

## /blueprint:goals

### 1. Başlangıç
- `profile.md` ve `design-notes.md` okunur; yoksa yeni sohbette `/blueprint:build` istenir ve durulur.
- Çalıştırma adı `<YYYY-AA-GG>-<8 hex>`. Codex'te `session-lock.mjs claim goals <run>`.
- `goals/list.json` varsa güncelleme modu (bkz. 5). Yoksa ve argümanda kaynak yoksa tek soru (AskUserQuestion): **"Hedefleri koddan mı çıkarayım, yoksa bir doküman mı var?"** seçenekleri `Koddan çıkar` ve `Doküman var`. İkincisinde yol istenir. Doküman bulunamaz veya okunamazsa söylenir ve kod seçeneği sunulur.

### 2. Envanter (sıfır model token'ı)
Yeni `goal-scan.mjs` (ürün kodunu değiştirmez, ağ kullanmaz) profildeki router/navigasyon bilgisine göre kısa satırlar döndürür (`tür · dosya:satır · değer`):
- route/ekran listesi,
- tanımlı olmayan bir route'a giden link veya navigate çağrısı,
- boş tıklama işleyicisi, `TODO`/`FIXME` içeren route veya ekran,
- profilde arka yüz varsa: ön yüzün çağırdığı ama arka yüzde bulunmayan uç (ve tersi) — yalnızca profildeki desenle güvenilir eşleşme yapılabiliyorsa; yapılamıyorsa kural atlanır ve çıktıda söylenir.
JS/TS/JSX/TSX dosyalarını destekler; desteklemediklerini atlar ve söyler.

### 3. Hedef listesi
- **Doküman kaynağı:** doküman bir kez okunur; olması gereken akışlar çıkarılır, her biri envanterle eşlenir. Dokümanda olup kodda karşılığı bulunmayan doğrudan `yok`. Dokümanın yolu ve `git hash-object` özeti kaydedilir.
- **Kod kaynağı:** envanterdeki ekranlar akışlara gruplanır. Kodda hiç olmayan akışlar şu ipuçlarıyla önerilir ve her biri ipucunu kanıt olarak taşır:
  - yarım veri işlemleri (ekle var, düzenle/sil yok; liste var, detay yok),
  - tanımsız route'a giden linkler, boş işleyiciler, TODO'lar,
  - genelde birlikte gelen akışlar (kayıt → şifre sıfırlama, e-posta doğrulama; ödeme → iade/iptal; liste → arama/boş durum) — yalnızca ürün tipine uyuyorsa, "beklenen eş akış" etiketiyle.
- Her hedef tek satır:
  `N. [yok|yarım|var|hatalı|geçti] Akış adı — kanıt · öncelik X/3 [· son kontrol: <tarih>]`
  Öncelik 3: ürünün ana işi için zorunlu; 2: olmadan yayın eksik kalır; 1: olsa iyi olur. Sıralama: önce öncelik, sonra durum (`hatalı`, `yarım`, `yok`, `var`, `geçti`).
- En fazla 40 hedef. Daha fazlası profildeki alanlara (ör. hesap, ödeme, içerik) bölünür ve kullanıcıya hangi alanla başlanacağı sorulur.
- Kullanıcı listeyi onaylar; ekleyip çıkarabilir, önceliği değiştirebilir. Kullanıcının eklediği hedefin kaynağı `kullanıcı`. Onaylanan liste `goals/list.json`'a yazılır.

### 4. Bu çalıştırmada ne yapılacak
- Varsayılan seçim: durum `geçti` olmayan, önceliği en yüksek ilk 3 hedef. Kullanıcı değiştirebilir.
- Seçilen her hedef için hazır istek:
  - `var`, `yarım` veya `hatalı` → `/blueprint:flow-review <akış adı> test`
  - `yok` → `/blueprint:feature <akış: hedef, kaynak/kanıt, sınırlar>`
- Kapanış Discover'daki gibi: AskUserQuestion ile "Seçilenleri yeni sohbetlerde başlatayım mı?" (`Evet, yeni sohbetlerde başlat` / `Hayır, şimdilik değil`). Evet'te her istek için ayrı `mcp__ccd_session__start_session` (`initiation: "user_asked"`, `context: "fresh"`, kısa başlık, istek aynen `prompt`, `background`'da `goals/list.json`). Bu sohbette hiçbiri yürütülmez. Araç yoksa veya reddederse istekler kopyalanmak üzere verilir. Codex'te istekler `$blueprint:…` biçiminde verilir ve yeni sohbette başlatılması hatırlatılır.

### 5. Güncelleme modu (sonraki çalıştırmalar)
- `list.json` okunur. Her hedef için `flows/<akış>/` altındaki en son Flow Review çalıştırması okunur ve durum şu kuralla hesaplanır:
  - son çalıştırmada `test` yapıldı, hiçbir adım `kaldı` değil ve açık (`listed`/`picked`) `hata` bulgusu yok → `geçti`. `atlandı` adımlar (`never` ya da izin verilmeyen `irreversible`) geçişi engellemez ama hedef işaretli gösterilir: `geçti (2 adım atlandı: ödeme)`. Atlanan adımlar elle kontrol edilmesi gerekenler olarak raporda listelenir (kullanıcının kararı),
  - kalan bir test adımı veya açık `hata` bulgusu var → `hatalı`,
  - açık `eksik` bulgusu var → `yarım`,
  - Flow Review hiç yapılmadı veya bulgusuz ama test edilmedi → envanterdeki durumu (`var`/`yarım`),
  - `geçti` olan bir akışın haritasındaki dosyalardan biri değiştiyse durum `var`a düşer ve "değişti, yeniden test edilmeli" notu alır.
- `yok` olan hedefin route'u artık envanterde görünüyorsa `var`a geçer.
- Doküman kaynağında dokümanın özeti değiştiyse yalnızca değişen kısım yeniden okunur ve yeni/çıkan hedefler onaya sunulur. `yenile` argümanı listeyi baştan çıkarır (eski durumlar eşleşen hedeflerde korunur).
- Envanter yalnızca değişen dosyalar için yeniden taranır (dosya özetleri `list.json`'da tutulur).

### 6. Kayıt
- `goals/list.json` (onaylı liste, kaynak, doküman yolu ve özeti, dosya özetleri), `goals/<run>.md` (liste, seçilenler, istekler) ve `goals/<run>.json`.
- Ölçüm diğer komutlar gibi: `measure.mjs record-goals --run goals/<run>.json`, satırlar `goals.jsonl`'a; diğer jsonl dosyaları kirlenmez. Satıra hedef sayısı, durum dağılımı ve güncelleme modu olup olmadığı yazılır.

## /blueprint:flow-review … test

Mevcut Flow Review akışı değişmeden kalır; `test` verildiğinde harita onayından sonra şu adımlar eklenir. `test` canlı gezinti gerektirdiği için `gez`i kapsar.

### 1. Senaryo
- `flows/<akış>/scenario.json` yoksa ana ajan onaylı haritadan ve hedefli satır okumalarından bir senaryo yazar:
  ```
  { flow, approved_at, data_source, steps: [
      { step, action, input, expected, kind: "normal"|"irreversible"|"never" } ] }
  ```
  `data_source`: projenin seed/fixture dosyası veya test hesabı. Gerçek parola veya kişisel veri yazılmaz; test verisi yoksa kullanıcıya sorulur ya da gezinti yapılmaz.
  `irreversible`: kaydet, gönder, sil gibi veri değiştiren adımlar. `never`: ödeme, gerçek kişiye mesaj, gerçek alıcıya kod isteme — hiçbir zaman basılmaz, sonuçta `atlandı`.
- Senaryo kullanıcıya kısa tablo olarak gösterilir ve onay beklenir; beklenen sonuçları yalnızca kullanıcı doğrulayabilir. Onaylanan senaryo kaydedilir. Haritada yeni adım varsa yalnızca o adımlar eklenip tekrar onaya sunulur.

### 2. Gezinti
- Mevcut kurallar geçerli: uygulamayı ana ajan profildeki komutla yalnızca yerel geliştirme ortamında başlatır; tarayıcı/simülatör aracı yoksa söylenir ve gezinti yapılmaz.
- Gezintiden önce `irreversible` adımlar tek mesajda listelenir: "Şu adımlarda kaydet/gönder'e basacağım, izin veriyor musun? Yerel veritabanında test kaydı kalacak." İzin yalnızca bu çalıştırma içindir. İzin yoksa o adımlar `atlandı`.
- `flow-walker`'a senaryo, izinli adımlar ve adres verilir. Walker her adımda beklenen sonucu karşılaştırır. Çıktısı en fazla 12 satır:
  ```
  <Adım>: geçti | kaldı: <ne görüldü> | atlandı: <neden>
  Konsol: <hatalar | yok>
  ```
- Kalan her adım bir bulgu olur: `type: "hata"`, `on_screen: "doğrulandı"`, kanıt `ekranda: <ne görüldü>`. Mevcut kısa liste, detay ve `/blueprint:feature` isteği akışı aynen sürer.

### 3. Artımlı test
- Senaryo onaylı ve haritadaki dosyaların özetleri son `geçti` sonucundan beri değişmediyse gezinti atlanır ve sonuç korunur; kullanıcı `tam` derse yeniden yürütülür.
- Haritadaki dosya listesine, bulunabildiğinde, çağrılan API uçlarının arka yüz işleyici dosyaları da eklenir; böylece yalnızca arka yüz değişse de yeniden test tetiklenir. Bulunamazsa haritada not edilir.

### 4. Kayıt
- Çalıştırma JSON'una `tested: boolean` ve `scenario_results: [{ step, result: "geçti"|"kaldı"|"atlandı", observed }]` eklenir. `tested: true` iken `walked: true` olmalıdır.

## Model ve ajan sınırı
- Goals: tek ajan (small). Önerilen ana model Sonnet / low (benim kararım): doküman okuma ve "hangi akış olmalı" yargısı Haiku için sınırda. Güncelleme modunda (liste var, yalnızca durum hesaplanıyor) Haiku / low önerilir.
- Flow Review `test`: ana + `flow-walker` = 2 (medium). Önerilen ana model, workflow tablosundaki "görsel kontrol, simülatör ve tarayıcı" satırına göre Sonnet / low. `test` yoksa mevcut Haiku / low önerisi geçerli.
- Komut frontmatter'ı: `goals` için `model: sonnet`, `effort: low`.

## Dokunulacak yerler
- Claude: `commands/goals.md` (yeni), `commands/flow-review.md` (`test` bölümü, argüman ipucu), `agents/flow-walker.md` (senaryo girdisi, beklenen sonuç karşılaştırması, yeni çıktı biçimi), `scripts/session-lock.mjs` (regex'e `goals`), `scripts/measure.mjs` (`record-goals`, `goals.jsonl`, marker komut listesine `goals`).
- Codex: `plugins/blueprint/skills/goals/SKILL.md` + `agents/openai.yaml` (yeni), `plugins/blueprint/skills/flow-review/SKILL.md` (`test`), Codex `session-lock.mjs` (`claim goals`), Codex `measure.mjs` (`record-goals`).
- Ortak: `plugins/blueprint/scripts/goal-scan.mjs` (yeni), `plugins/blueprint/scripts/lib/goals.mjs` (liste ve çalıştırma doğrulaması, durum hesaplama), `lib/flows.mjs` (`tested`, `scenario_results`, senaryo doğrulaması), `templates/goals-list.example.json`, `templates/goals-run.example.json`, `templates/flow-scenario.example.json`, `workflow.md` giriş cümlesine Goals, README tablosu ve Codex yönlendirme bloğundaki ad listesine `goals`, `plugin.json` açıklaması.
- Testler: yapı testleri (her iki host), `goal-scan` kuralları için fixture'lı birim testleri (`examples/sample-app` kullanılabilir), durum hesaplama kuralları için birim testleri, `record-goals` ve session-lock testleri, senaryo ve genişletilmiş flow run doğrulaması.

## Token kuralları (özet)
1. Envanter `goal-scan.mjs`'te, model token'ı harcamaz; liste onayından önce dosya gövdesi okunmaz.
2. Doküman bir kez okunur; sonraki çalıştırmalarda yalnızca özeti değiştiyse.
3. Goals derin kontrol yapmaz; durumlar Flow Review kayıtlarından okunur.
4. Senaryo bir kez yazılır, onaylanır ve yeniden kullanılır; değişmeyen akış yeniden gezilmez.
5. Ekran görüntüleri ana sohbete girmez; walker adım başına en fazla 1 görüntü alır, yalnız metin döner.
6. Sınırlar: liste ≤ 40 hedef, çalıştırma başına varsayılan 3 seçim, walker çıktısı ≤ 12 satır.
7. Hedef rakam konmaz; ilk ölçümlerden sonra Feature Review ile belirlenir.

## İnceleme sonrası netleşenler (benim kararlarım)
- **Hedef ↔ akış bağı:** her hedef `list.json`'da bir veya daha fazla `flows` slug'ı taşır (ASCII kebab-case, Flow Review'ın kuralıyla). Goals, devrettiği istekte slug'ı açıkça verir: `/blueprint:flow-review <akış adı> akış=<slug> test`. Flow Review `akış=` verilmişse slug'ı yeniden seçmez ve `flows/<slug>/` kullanır. Flow Review başka bir slug'a karar vermek zorunda kalırsa (ör. akışı alt akışlara böldüyse) yeni slug'ları çalıştırma JSON'unda `parent_flow: <slug>` ile işaretler; Goals sonraki çalıştırmada bunları hedefe ekler.
- **8 ekran sınırı:** bir hedef birden fazla alt akışa bölünebilir. Hedefin durumu alt akışların en kötüsüdür (`hatalı` > `yarım` > `var` > `geçti`); `geçti` için tüm alt akışlar geçmiş olmalı; alt akışlardaki atlanan adımlar toplanıp hedefin işaretinde gösterilir.
- **Harita yeniden çıkarılırsa:** senaryo adımları adım adıyla eşlenir. Eşleşenler ve onayları korunur; kalkan adımlar silinir; yeni veya route'u değişen adımlar onaysız sayılır ve gezintiden önce yalnızca onlar tekrar onaya sunulur. `tam` senaryoyu silmez, yalnızca gezintiyi yeniden yaptırır.
- **"Son geçtiden beri değişti" ölçütü:** `tested: true` olan her çalıştırma o anki harita dosyalarının özetlerini `file_hashes` alanında saklar. Karşılaştırma, hiçbir adımı `kaldı` olmayan en son test çalıştırmasının `file_hashes`'ı ile yapılır; `map.json` bu amaçla kullanılmaz.
- **Walker çıktısı:** walker girdiye göre biçim seçer. Senaryo verildiyse `geçti | kaldı | atlandı` biçimi (≤ 12 satır), verilmediyse mevcut `uyumlu | farklı` biçimi (≤ 10 satır). Düz `gez` davranışı değişmez.
- **Şema uyumu:** `tested` ve `scenario_results` isteğe bağlıdır; eksikse `tested: false` sayılır, eski çalıştırma dosyaları geçerli kalır. `tested: true` ise `walked: true`, boş olmayan `scenario_results` ve `file_hashes` zorunludur.
- **workflow.md:** model seçimi bölümüne Goals için bir cümle eklenir (ilk çalıştırma Sonnet / low, güncelleme modu Haiku / low) ve Flow Review `test` için tablodaki tarayıcı satırına atıf yapılır.
- **`yenile`:** kaynak sorusunu yeniden sormaz; kaydedilen kaynağı kullanır. Argümanda yeni bir doküman yolu veya `kod` verilirse kaynak değişir.

## Kurucuya bırakılanlar
Komut ve skill metinlerinin ifadesi; `goal-scan` kurallarının regex'leri ve "beklenen eş akış" listesinin tam içeriği; `lib/goals.mjs` doğrulamasının ayrıntıları; senaryo tablosunun kullanıcıya gösterim biçimi; test ayrıntıları; README metni.
