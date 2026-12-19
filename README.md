# Blueprint

Claude Code için projeden bağımsız bir geliştirici plugin'i. Ana fikir: **kod yazmadan önce karar ver.** Proje bilgisi bir kez çıkarılır, tasarım kodda değil ucuz HTML taslaklarda seçilir, kod yalnızca iş netleşince yazılır. Kodu önce Codex yazar; Codex'in limiti dolunca Claude devralır. Her işin gerçek token kullanımı ölçülür.

## Kurulum

Claude Code'da:

```
/plugin marketplace add ~/blueprint
/plugin install blueprint@blueprint
```

Masaüstü uygulamasında `/plugin` açılmazsa terminalde `claude` çalıştırıp aynı iki komutu orada yaz.

Codex isteğe bağlıdır. Kullanmak için Codex CLI kurulu ve giriş yapılmış olmalı (`codex login`). Blueprint Codex modelini kendisi seçmez: Codex'in kendi ayarındaki modeli kullanır (`~/.codex/config.toml` → `model`). Modeli değiştirmek için orayı düzenle. Codex yoksa veya kullanılamıyorsa kodu Claude yazar. Bir Codex işi en fazla 20 dakika sürer; değiştirmek için `~/.claude/blueprint/config.json` dosyasına `{"codexTimeoutMinutes": 30}` gibi yaz.

## Komutlar

| Komut | Ne yapar |
|---|---|
| `/blueprint:build` | Projeyi tarar, koddan çıkarılamayanları sorar, `.claude/blueprint/profile.md` ve `design-notes.md` yazar. Projede bir kez. |
| `/blueprint:feature <istek>` | İşi netleştirir, tasarımı taslakla seçtirir, arka yüz planını çıkarır, iş kartını onaya sunar, iki agent'la yaptırır, kontrol eder, token raporu verir. |
| `/blueprint:feature-review` | Geçmiş işlerin verisine bakıp iyileştirme önerir. Yalnız onayladıklarını uygular. |

**Bir sohbette tek iş:** `/blueprint:build` veya `/blueprint:feature` bir sohbette bir kez çalışır. İkincisi engellenir; `/clear` yazıp ya da yeni sohbet açıp devam et.

## Onay noktaları

Normal bir işte: tasarım taslağı, iş kartı, varsa riskli maddeler (her biri ayrı), commit. Teknik seçimler, testler ve agent'lar sorulmadan yürür ve raporda görünür.

## Dosyalar

Projede (`.claude/blueprint/`): `profile.md`, `design-notes.md`, `features/<iş>/` (kart, taslak, sonuç), `references/<iş>/`, `metrics.jsonl`.
Kullanıcı klasöründe (`~/.claude/blueprint/`): sohbet kilitleri, Codex limit durumu, review geçmişi.

## Geliştirme

```
npm test
```

Tasarım: `docs/superpowers/specs/2026-12-19-blueprint-design.md` · Plan: `docs/superpowers/plans/2026-12-19-blueprint.md` · Doğrulama kayıtları: `docs/verification.md`
