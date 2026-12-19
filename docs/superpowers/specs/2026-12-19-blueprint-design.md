# Blueprint — tasarım belgesi

Tarih: 2026-12-19 · Durum: onay bekliyor

## 1. Amaç ve neden

Blueprint, Claude Code için **projeden bağımsız** bir geliştirici plugin'idir. Bir iş istendiğinde ön yüz ve arka yüz geliştirmesini **tek seferde, az token'la** bitirmeyi hedefler.

Sorun: Bir iş hem ön yüz hem arka yüz gerektiriyor. Arka yüz az token harcıyor. Ön yüzde ise kullanıcının tasarım kararsızlığı yüzünden çok token gidiyor: kod yazılıyor, görülüyor, beğenilmiyor, yeniden yazılıyor. Her işte proje yeniden keşfediliyor, uzun sohbetler her mesajda bütün geçmişi yeniden okutuyor.

Çözümün özü: **kod yazmadan önce karar ver.** Proje bilgisi bir kez çıkarılıp kısa dosyalara yazılır. Tasarım kararları kodda değil, ucuz HTML taslaklarda seçeneklerle verilir. Kod yalnızca "açık soru: 0" olduğunda yazılır.

## 2. Hedefler, hedef olmayanlar, başarısızlık sayılacaklar

**Hedefler**
- Bir projede `/blueprint:build` bir kez çalışır ve projenin bütün yapısını ve tasarım kurallarını, açık madde kalmayacak şekilde md dosyalarına yazar.
- `/blueprint:feature <istek>` işi netleştirir, kullanıcıdan az sayıda onay alır, işi backend ve frontend agent'larına dağıtır ve doğrulanmış şekilde bitirir.
- Ön yüz tasarımı seçenek ve görsel taslakla karara bağlanır; kod yazılırken tasarım kararı verilmez.
- Her işin gerçek token kullanımı ölçülür; veriye dayanarak plugin'i iyileştirme önerileri üretilir.

**Hedef olmayanlar**
- Tek bir projeye (ör. Kochivo) özel kurallar. Projeye özgü her şey projenin `.claude/blueprint/` dosyalarında yaşar.
- Codex dışında başka kod yazma araçları. Blueprint Claude Code içinden çalışır; Codex'i yalnız kod yazıcı olarak çağırır (bölüm 5, "Kod yazıcı").
- Deploy, mağaza yayını, merge. Blueprint en fazla commit ve PR açar, o da onayla.
- v1'de "hızlı mod" (yalnız riskli madde ve commit onayı). İleride eklenebilir.

**Başarısızlık sayılacaklar (çalışsa bile)**
- Kod yazıldıktan sonra tasarımın tekrar tekrar değişmesi; yani kararsızlık döngüsünün koda taşınması.
- Token'ı düşürmek için testlerin, soruların veya doğrulamanın atlanması.
- Agent'ların kontratı kullanıcıya sormadan değiştirmesi.
- Kullanıcıya her küçük adım için onay sorması.
- Aynı sohbette birden fazla feature çalıştırılabilmesi.

## 3. Kısıtlar

- Claude Code plugin yapısı: `.claude-plugin/plugin.json`, `commands/`, `agents/`, `hooks/`, `scripts/`. Plugin kendi git reposunda (`~/blueprint`) durur, yerel marketplace üzerinden kurulur.
- Kullanıcı Claude masaüstü uygulamasının Code sekmesini kullanıyor; hook'lar ve komutlar orada çalışmalı.
- Projeler tek repo veya birden çok ayrı repo olabilir (ör. Kochivo: API + mobil + web, kök klasör git değil). Blueprint her ikisini desteklemeli.
- Kullanıcıyla konuşma kullanıcının dilinde (şu an Türkçe) olur.
- Kod yazımı için Codex CLI kurulu ve giriş yapılmış olmalı (kullanıcıda var: codex-cli 0.141.0). Yoksa Blueprint bunu bir kez söyler ve kodu Claude yazar; Codex zorunlu değildir.

## 4. Değerlendirilen yaklaşımlar

| Yaklaşım | Artı | Eksi |
|---|---|---|
| Projenin içinde agent dosyası (`.claude/agents/`) | En basit | Her projeye kopyalanmalı; çok repolu projelerde kök klasör git değilse sürümlenmez |
| Kullanıcı klasöründe agent (`~/.claude/agents/`) | Her projede görünür | Sürümlenmez, paylaşılamaz, hook paketlenemez |
| **Plugin (seçilen)** | Projeden bağımsız, kendi reposunda sürümlenir, komut + agent + hook tek pakette, başkası tek komutla kurar | Biraz daha kurulum (plugin.json, marketplace) |

Seçim kullanıcıyla birlikte yapıldı: projeye özel değil, her projede kullanılabilir bir plugin.

## 5. Bileşenler

### Komutlar
- `/blueprint:build` — proje kurulumu (bölüm 6).
- `/blueprint:feature <istek>` — orkestratör (bölüm 7).
- `/blueprint:feature-review` — ölçüm verisinden iyileştirme önerileri (bölüm 10).

Orkestratör, komutun çalıştığı ana sohbette çalışır. Komut dosyasında model **Sonnet** olarak sabitlenir (desteklenmiyorsa kullanıcıya Sonnet ile çalıştırması önerilir — bkz. bölüm 12).

### Agent'lar
| Agent | Model | Görev | Girdi | Çıktı |
|---|---|---|---|---|
| `scout` | Haiku | Kod arama, mevcut durumu çıkarma | Soru + profile.md | `dosya:satır` listesi + en fazla birkaç cümle |
| `ui-designer` | Sonnet | HTML taslak seçenekleri üretme | Davranış özeti, design-notes.md, referanslar | `mock.html` + seçenek açıklamaları |
| `backend-dev` | Sonnet | Kontratı ve arka yüz planını uygulatma (önce Codex, sonra kendisi), testleri ve kontrolü | İş kartı + profile.md | Sabit formatta ≤20 satır rapor |
| `frontend-dev` | Sonnet | Onaylı taslağı ve kontratı uygulatma (önce Codex, sonra kendisi), testleri ve kontrolü | İş kartı + onaylı taslak + profile.md + design-notes.md | Sabit formatta ≤20 satır rapor |

Agent'lar sohbet geçmişini görmez; yalnız listelenen girdileri alır. Raporlarında kod veya diff döndürmez.

### Kod yazıcı: önce Codex, limiti dolunca Claude

- `backend-dev` ve `frontend-dev` kodu ilk tercih olarak **Codex'e yazdırır**. İş kartı sohbet geçmişi olmadan anlaşılacak şekilde yazıldığı için Codex'e doğrudan verilir (kontrat, taslak açıklaması, dokunulacak yerler, testler, profile.md'deki kurallar).
- Codex doğrudan `codex exec` ile, ilgili reponun klasöründe ve yazma izniyle çağrılır (*benim kararım*: Codex plugin'inin iç script'ine bağlanılmaz, o plugin güncellenince Blueprint bozulmasın diye).
- **Limit dolarsa** (Codex kullanım/limit hatası döndürürse) aynı agent devralır ve kodu Claude yazar.
- **Yarıda kalan iş:** Codex işin ortasında durursa Claude baştan başlamaz; mevcut değişikliklere (git diff) bakar, kalan kısmı tamamlar.
- **Limit hatırlanır:** limit durumu ve (Codex bildiriyorsa) sıfırlanma zamanı `~/.claude/blueprint/codex-status.json` dosyasına yazılır. O zamana kadar işler Codex'i denemeden doğrudan Claude ile başlar. Sıfırlanma zamanı bilinmiyorsa makul bir bekleme süresinden sonra (uygulayıcıya bırakılır) tekrar denenir.
- **Kontrol her zaman Claude'da:** kodu kim yazarsa yazsın agent testleri çalıştırır, kontrata uyumu tip kontrolüyle doğrular, riskli dosyalara (yetki, migration, kişisel veri) kısaca bakar. Bütün kodu satır satır okumaz. Test kalırsa düzeltmeyi önce Codex'ten ister (limit varsa Claude düzeltir); "iki denemede düzelmezse dur" kuralı geçerlidir.
- **Model:** Blueprint model seçmez; Codex'in kendi ayarındaki model (`~/.codex/config.toml` → `model`) kullanılır (kullanıcı kararı, 2026-12-19). Ayarlı model hesapta kullanılamıyorsa Codex "kullanılamıyor" sayılır ve kodu Claude yazar.
- **Süre sınırı:** bir Codex işi en fazla **20 dakika** sürer (`~/.claude/blueprint/config.json` → `codexTimeoutMinutes` ile değiştirilebilir). Claude'un tek bir komutu en fazla 10 dakika bekleyebildiği için iş arka planda başlatılır ve parça parça beklenir. Süre dolarsa Claude, Codex'in yaptığı değişikliklerden devam eder.
- **Paralellik:** iki Codex işi (arka yüz ve ön yüz) paralel çalışabiliyorsa paralel, çalışamıyorsa önce arka yüz sonra ön yüz (bkz. bölüm 12).
- Orkestratör, `scout` ve `ui-designer` Claude'da kalır; taslaklar kod değil tasarım kararıdır.

### Hook'lar
- **Oturum kilidi** (`UserPromptSubmit`): bölüm 9.
- **Ölçüm** (`Stop` / `SubagentStop` veya eşdeğeri): bölüm 10.

### Projede oluşan dosyalar (`<proje>/.claude/blueprint/`)
```
profile.md          # proje yapısı (≤ ~150 satır)
design-notes.md     # tasarım kararları ve kurallar (≤ ~200 satır)
references/<iş>/    # iş başına referans görseller
features/<iş>/      # card.md (iş kartı), mock.html (onaylı taslak)
metrics.jsonl       # iş başına ölçüm satırı
```
Çok repolu projelerde bu klasör, Claude'un çalıştırıldığı kök klasörde oluşur; `profile.md` her repoyu ve yolunu listeler.

## 6. `/blueprint:build` — proje kurulumu

Amaç: projenin bütün detaylarını çıkarmak, **açık madde: 0** olana kadar bitmemek.

**Akış**
1. `scout` projeyi tarar (ön yüz, arka yüz, ortak kısım). Projede `AGENTS.md`, `CLAUDE.md` gibi kural dosyaları varsa okunur ve özetlenir.
2. Kontrol listesindeki her madde üç durumdan biriyle işaretlenir:
   - **Bulundu**: koddan çıkarıldı, kaynağıyla yazılır, sorulmaz.
   - **Tutarsız**: kodda birden fazla yol var; gerçek seçenekler (kaç yerde kullanıldığıyla) gösterilip seçtirilir.
   - **Yok**: tanımlı değil; varsayılan önerilir, kullanıcı onaylar veya değiştirir.
3. Yalnız "tutarsız" ve "yok" maddeleri sorulur; turda en fazla 4 butonlu soru.
4. Tasarımı hiç olmayan projede `ui-designer` 2–3 stil yönünü (palet, butonlar, kart) tek HTML önizlemede gösterir; kullanıcı seçer.
5. Sonuç `profile.md` ve `design-notes.md` dosyalarına yazılır. Dosyalar sınırı aşarsa sıkıştırılır.
6. Tekrar çalıştırıldığında mevcut dosyaları günceller; yalnız değişen/açık maddeleri sorar.

**Kontrol listesi**

*Ön yüz — görsel temel:* renk paleti (ana, ikincil, arka plan, yüzey, metin, kenarlık, başarı/uyarı/hata), karanlık mod; font, yazı boyutu ölçeği, kalınlıklar; boşluk ölçeği, köşe yuvarlaklığı, gölge; ikon seti; görsel/illüstrasyon tarzı.

*Ön yüz — bileşenler:* buton türleri (birincil, ikincil, sade, tehlikeli) ve boyutları; form alanları; kart; liste; modal / alt panel; sekme; üst bar ve geri butonu; toast; rozet; yükleme göstergesi (spinner / iskelet).

*Ön yüz — ekran düzeni:* navigasyon yapısı; kenar boşlukları; başlık yapısı; birincil butonun yeri; kaydırma ve güvenli alan; ekran genişlikleri; ekran türü başına örnek ekran (liste, detay, form, panel).

*Ön yüz — davranış ve içerik:* yükleniyor, boş, hata, çevrimdışı, başarı, silme onayı durumları; dil, hitap (sen/siz), tarih/sayı/para biçimi; animasyon ve titreşim; erişilebilirlik (dokunma alanı, kontrast, büyük yazı).

*Arka yüz:* katmanlar ve yeni endpoint'in yeri, örnek endpoint; URL adlandırma; yanıt biçimi; hata kodları; sayfalama; doğrulama; yetkilendirme; veritabanı erişimi ve migration; loglama; ortam ayarları; feature flag'ler. Arka yüz için tasarım sorusu sorulmaz; yalnız "tutarsız/yok" maddeleri sorulur.

*Ortak:* ön yüzün API'yi nasıl çağırdığı, tiplerin yeri; repo yapısı; branch ve commit kuralları; komutlar (lint, tip kontrolü, test, tek test çalıştırma, build); uygulamayı çalıştırıp ekranı görme yolu (simülatör, tarayıcı, dev sunucu); projedeki kural dosyaları ve kapalı alanlar; "bitti" tanımı.

## 7. `/blueprint:feature <istek>` — orkestratör

**Önkoşul:** `profile.md` ve `design-notes.md` yoksa çalışmaz, `/blueprint:build` önerir. Projeyi kendisi taramaz; md dosyalarını okur.

**Akış**
1. **Sınıflandırma** — tür (yeni özellik / düzenleme / hata / yalnız ön yüz / yalnız arka yüz) ve boyut.
   - **Küçük iş**: tek bileşen veya birkaç satır, kontrat değişmiyor, yeni tasarım kararı gerekmiyor → kart yok, doğrudan yapılır, sonra rapor.
   - **Orta/büyük iş**: aşağıdaki adımlar.
2. **Mevcut durum** — `scout` ilgili ekranı, bileşenleri, endpoint'leri, veriyi bulur. Kullanıcıya "bugün durum şu, iş şuralara dokunacak" özeti gösterilir.
3. **Davranış netleştirme** — kim, ne zaman, veri yoksa, hata olursa. Yalnız md dosyalarında cevabı olmayanlar sorulur.
4. **Tasarım adımı** (ekran değişiyorsa) — bölüm 8.
5. **Arka yüz planı** — onaylı tasarımdan türetilir:
   - Taslaktaki her sayı/liste/buton için gereken veri ve kaynağı çıkarılır.
   - Tercih sırası: mevcut endpoint → mevcut endpoint'e alan ekleme → yeni endpoint. Teknik seçimleri orkestratör yapar ve gerekçesini yazar.
   - Yalnız davranışı etkileyen sorular sorulur (ör. hafta hangi gün başlar).
   - Plan: kontrat (istek, yanıt, hata kodları), dokunulacak katmanlar, DB/migration, yetki, geriye uyumluluk, performans, testler.
   - **Riskli maddeler** (veri silen/dönüştüren migration, yetki değişikliği, kişisel veri, ödeme, eski istemciyi bozan değişiklik) işaretlenir ve **ayrı onay** ister.
6. **İş kartı** (`features/<iş>/card.md`) — tasarım özeti (önce/sonra, bileşenler, durumlar, metinler), arka yüz planı, bitti kriterleri, `AÇIK SORU: 0`. Tek onay; bölüm bölüm de onaylanabilir. Açık soru 0 değilse dağıtım yapılmaz.
7. **Dağıtım** — her etkilenen repoda yeni bir branch açılır (*benim kararım*); çalışma alanında commit'lenmemiş değişiklik varsa önce kullanıcıya sorulur. Kontrat onayla dondurulur. İki agent aynı dosyaya dokunmaz: ön yüzdeki API tipleri ve istemci kodu `frontend-dev`'e aittir (*benim kararım*). `backend-dev` ve `frontend-dev` paralel başlar; frontend, backend hazır olana kadar kontrata uygun sahte veriyle çalışır. Bir agent kontratın uygulanamayacağını görürse durur ve orkestratöre bildirir; davranışı etkiliyorsa orkestratör kullanıcıya sorar, etkilemiyorsa kendisi çözer.
8. **Birleştirme ve kontrol** — gerçek endpoint bağlanır; hedefli testler, sonra bir kez tam test; tip kontrolüyle ön yüz çağrılarının kontrata uyduğu doğrulanır; ekran kartla tek kez karşılaştırılır (mümkünse metin ağacıyla, gerekirse tek ekran görüntüsü). Her bitti kriteri: geçti / kaldı / çalıştırılmadı.
9. **Rapor** — ne değişti, dosyalar, test sonuçları, açık kalanlar, yeni tasarım kararları (design-notes'a işlenir), token kullanımı ve en çok harcayan adım.
10. **Commit / PR** — yalnız kullanıcı onayıyla; çok repolu projede her repoda ayrı branch.

**Onay noktaları (normal iş):** tasarım taslağı, iş kartı, varsa riskli maddeler, commit/PR. Teknik seçimler, agent başlatma, test çalıştırma ve ufak düzeltmeler sorulmaz; raporda gösterilir.

**Aynı iş içinde** düzeltme istekleri aynı sohbette yapılır. İlgisiz yeni bir iş istenirse yapılmaz; yeni sohbet önerilir.

## 8. Tasarım adımı (kararsızlığa karşı)

1. **Referans** — kullanıcı `/blueprint:feature` mesajında görsel, dosya yolu veya link verebilir. Vermediyse bir kez sorulur: [Görsel ekleyeceğim] [Projede benzer ekran: …(scout bulur)] [Yok, seçenek sun]. Referans gelirse: "Neyini beğendin?" [Yerleşim] [Görsel stil] [İçerik] [Birebir]. Referans `references/<iş>/` altına kaydedilir; kullanıcı isterse genel referans olarak design-notes'a eklenir. Başka bir uygulamanın marka unsurları ("birebir" denmedikçe) kopyalanmaz.
2. **Açık soru yok, seçenek var** — 2–3 somut seçenek (referans varsa 1–2), yalnız design-notes'taki renk ve bileşenlerle; biri önerilir, nedeni yazılır.
3. **Görsel** — seçenekler, uygulamanın önizleme panelinde açılan (*benim kararım*), `ui-designer`'ın ürettiği HTML'de telefon (veya projenin hedef ekranı) boyutunda yan yana gösterilir.
4. **Parça parça karar** — yerleşim → bileşen → içerik sırasıyla küçük kararlar.
5. **Taslakta sınırsız değişiklik, sonra kilit** — onaylanan taslak `features/<iş>/mock.html` olarak kilitlenir ve `frontend-dev` için şartname olur. Kod başladıktan sonraki tasarım değişikliği yeni bir (küçük) feature işidir.
6. **"Sen seç"** — kullanıcı seçemezse önerilen seçenek uygulanır.
7. **Zevki öğrenme** — her karar design-notes'a yazılır; notlar bir karara yetiyorsa soru sorulmaz.
8. Görseli yalnız `ui-designer` okur ve iş kartına kısa metin açıklaması yazar; diğer agent'lar görseli almaz.

## 9. Bir sohbette tek feature (oturum kilidi)

- `UserPromptSubmit` hook'u, mesaj `/blueprint:feature` veya `/blueprint:build` (ve kısa `/feature`, `/build` biçimleri, plugin'e aitse) ile başlıyorsa çalışır.
- Bu sohbette (session id) daha önce feature veya build çalıştıysa mesajı **Claude'a ulaşmadan engeller** ve şunu gösterir: "Bu sohbette zaten bir feature çalıştı: '<iş adı>'. Yeni iş için /clear yaz ya da yeni sohbet aç."
- İlk çalışmada session id ve iş adı bir işaret dosyasına yazılır (kullanıcı klasöründe, ör. `~/.claude/blueprint/sessions/`; eski kayıtlar temizlenir).
- `/clear` yeni session id ürettiği için kilit kendiliğinden kalkar.
- `/blueprint:feature-review` kilide tabi değildir.

## 10. Ölçüm ve kendini geliştirme

**Ölçüm (her feature sonunda, otomatik)** — token sayıları modelin tahmini değil; hook, oturum kayıt dosyasındaki (transcript) kullanım verisinden toplar. `metrics.jsonl` satırı: iş adı, boyut, adım/agent başına token, adım başına kod yazıcı (codex / claude / codex→claude devri), tasarım tur sayısı, soru sayısı, yeniden deneme sayısı, test hataları, kart reddedildi mi, sonuç (bitti/takıldı), kullanılan modeller, tarih, plugin sürümü (git SHA).

**Analiz (`/blueprint:feature-review`)** — her 5 işte bir önerilir, elle de çalışır. Desen bulur (ör. Codex'in belirli bir alanda — ör. ön yüz — Claude'a göre daha çok yeniden deneme veya test hatası üretmesi; bu durumda o alanı doğrudan Claude'a vermeyi önerir; scout'un hep aynı aramayı yapması, tasarımın hep aynı noktada uzaması, bir agent'ın uzun çıktı okuması) ve her biri için somut öneri üretir: hangi dosyaya (proje notları veya plugin talimatı) ne eklenecek, beklenen tasarruf.

**İyileştirme** — öneriler kullanıcı onayıyla uygulanır, asla otomatik değil. Plugin talimat değişiklikleri plugin reposunda commit edilir, geri alınabilir.

**Kontrol** — değişiklik sonrası işlerin verisi öncekiyle karşılaştırılır. Token düşüp kalite (yeniden deneme, test hatası, düzeltme isteği, takılma) kötüleştiyse geri alma önerilir.

## 11. Token kuralları (bütün agent'lar için)

- Projeyi yeniden keşfetme; md dosyalarını oku.
- Büyük dosyayı baştan sona okuma; arama + satır aralığı.
- Test/derleme çıktısını filtrele; yalnız hata ve özet satırı.
- Önce hedefli test, sonda bir kez tam test; projede çok sayıda denetim script'i varsa yalnız ilgili olanlar.
- Ekran kontrolü mümkünse metin ağacıyla; ekran görüntüsü en fazla bir kez.
- Aynı hata iki denemede düzelmezse dur ve rapor ver.
- Rapor ≤20 satır, sabit format, kod/diff yok.

## 12. Önce doğrulanacak riskler (yapımın ilk adımı)

1. `UserPromptSubmit` hook'u plugin slash komutlarını görebiliyor ve engelleyebiliyor mu; masaüstü uygulamasında çalışıyor mu? Olmazsa: komutun ilk adımı aynı kontrolü yapar ve durur (token harcar ama çalışır).
2. Hook, transcript'ten alt agent'ların kullanımını ayrı ayrı okuyabiliyor mu? Olmazsa: en az iş başına toplam token kaydedilir.
3. Plugin komut dosyasında model sabitlenebiliyor mu? Olmazsa: orkestratör kullanıcıya Sonnet önerir.
4. `/clear` gerçekten yeni session id üretiyor mu?
5. Codex limit dolduğunda hangi hatayı/çıkış kodunu veriyor, sıfırlanma zamanını bildiriyor mu? Bildirmiyorsa sabit bekleme süresi kullanılır.
6. İki `codex exec` işi aynı anda (farklı repolarda / klasörlerde) sorunsuz çalışıyor mu? Olmazsa sırayla çalışır.

## 13. Uygulayıcıya bırakılanlar

- Dosyaların iç formatları (card.md şablonu, rapor formatı, metrics alanlarının adları) — bu belgedeki içerikle.
- Hook ve script dili (bash / node / python).
- Codex'e verilecek talimatın tam biçimi ve `codex exec` parametreleri.
- Agent talimatlarının dili (kullanıcıya dönen metin kullanıcının dilinde olmak şartıyla).
- HTML taslakların teknik yapısı (tek dosya, harici bağımlılık yok tercih edilir).
- Yerel marketplace kurulum adımları ve README.

## 14. Kabul ölçütleri

- Kochivo'da (çok repolu) ve tek repolu bir örnek projede `/blueprint:build` açık madde 0 ile biter.
- Kochivo'da ön yüz + arka yüz içeren bir feature, iki-üç onayla, takılmadan biter; testler geçer; rapor token kullanımını gösterir.
- Aynı sohbette ikinci `/blueprint:feature` engellenir.
- `/blueprint:feature-review` en az bir veriye dayalı öneri üretir.
- Codex kullanılabilirken kodu Codex yazar; Codex limiti dolu (veya Codex yok) iken aynı feature Claude ile kesintisiz biter ve rapor kodu kimin yazdığını gösterir.
