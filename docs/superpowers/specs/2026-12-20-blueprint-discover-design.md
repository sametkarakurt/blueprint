# Blueprint Discover — tasarım

## Amaç
Projeyi inceleyip "bu ürünü benzerlerinden ne ayırır, ne eklense bir üst segmente çıkar" sorusuna gerekçeli, kısa bir fikir listesi üreten yeni bir Blueprint komutu. Az token harcaması birinci derece kısıt.

## Hedefler
- `/blueprint:discover [odak]` (Claude) ve `$blueprint:discover` (Codex).
- Ürün koduna dokunmaz; sadece Blueprint durum klasörüne yazar.
- Çıktı: 8 fikirlik kısa liste → kullanıcının seçtiği 1–2 fikrin detayı → yeni sohbette çalıştırılacak hazır `/blueprint:feature` isteği.

## Kapsam dışı / anti-hedefler
- Kod yazmak, feature başlatmak.
- Kaynak kodu baştan okumak.
- Atılacak fikirleri detaylandırmak.
- Tahmini token rakamlarını ölçüm gibi sunmak.

## Token kuralları
1. Okuma: `profile.md`, `design-notes.md`, README ilk ekran, ekran/route dosya **adları** (içerik değil). En fazla ~10 dosya, yalnızca ilgili kısımlar. Profil yoksa Build ister ve durur.
2. Pazar taraması: en fazla 3 web araması, sayfa açmadan özetlerle. Sonuç `ideas/market.md`'ye yazılır; 90 günden yeniyse tekrar kullanılır, kullanıcı "yenile" demedikçe arama yapılmaz.
3. Kısa liste önce (fikir başına bir satır), detay yalnızca seçilenler için.
4. `ideas.jsonl` geçmişindeki fikirler tekrar önerilmez.
5. Token kullanımı ölçülür ve `ideas.jsonl` satırına yazılır.

## Model
- Ana model değişmez; fikir üretimi ve puanlama ana modelde.
- Pazar taraması (pazar önbelleği eski/yoksa): Claude'da `blueprint:market-scout` (Haiku, yalnız WebSearch), Codex'te Luna / low. Model doğrulanamazsa ana model kendisi arar.
- En fazla 2 ajan (ortak tablodaki "medium").

## Yaklaşımlar
- **A. Profil + sınırlı, önbellekli pazar taraması + iki aşamalı çıktı (seçilen).** Pazara göre konumlanır, tekrar çalıştırmalar ucuz.
- B. Yalnız kod/profil. Ucuz ama öneriler "iyi pratik" düzeyinde kalır.
- C. Geniş araştırma (çok arama, sayfa okuma, çok ajan). Kaliteli ama token kısıtını çiğner.

## Ölçüm (benim kararım)
- Claude: `UserPromptSubmit` kancası `discover`'ı da tanır (bir sohbette tek Blueprint komutu kuralı aynen geçerli). `scripts/measure.mjs record-ideas --run ideas/<run>.json` oturum kullanımını ekleyip `.claude/blueprint/ideas.jsonl`'a yazar.
- Codex: `session-lock.mjs claim discover <slug>` başlangıç sayaçlarını alır; `measure.mjs record-ideas --run ideas/<run>.json` farkı `.codex/blueprint/ideas.jsonl`'a yazar.
- `metrics.jsonl`'a yazılmaz; feature-review istatistikleri kirlenmez.

## Çalışma kaydı (`ideas/<run>.json`)
`{ run, date, focus, market_refreshed, agent_attempts, ideas: [{ title, group, impact, effort, status }] }`
- `group`: `temel` | `fark` | `segment`; `impact`/`effort`: 1–3; `status`: `picked` | `rejected` | `listed`.

## Kurucuya bırakılanlar
Komut metinlerinin ifadesi, test ayrıntıları, README tablosu.
