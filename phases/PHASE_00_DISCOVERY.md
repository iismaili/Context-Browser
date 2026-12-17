# P00 — Analiz, ekip sınırları ve tasarım sözleşmesi
**Dönem:** Hafta 1–2  | **Bağımlılık:** Yok  | **İzlenebilirlik:** FR01–12, NFR-SEC01–04
**Oku:** docs/IPC_CONTRACTS.md, docs/FRONTEND_ARCHITECTURE.md
**Sahip:** Yusuf (renderer/UI/UX); main/preload, DB/provider ve sözleşme işleri ilgili ekip üyeleriyle ortak.

**Beklenen çıktı:** Gereksinim/owner matrisi, dört wireframe, DTO ADR, risk listesi, fixture planı.

## TODO
- [ ] P00-01 — Mevcut repo, package.json/lockfile, src yapısı, branch/CI, AGENTS.md ve kuralları incele; yeni repo kurmadan mevcut durumu not et.
- [ ] P00-02 — Rapor Bölüm 1/5/6/7/10/13/14 üzerinden gereksinim ve ekran/owner haritasını doğrula; Yusuf kapsamı, ortak ve kapsam dışı işaretle.
- [ ] P00-03 — İsmail ve Muharrem ile DTO/IPC taslağı, error codes, request/tab/nav kimlikleri, schema/revision, mock ve real ortak testini kararlaştır. ADR hazırla.
- [ ] P00-04 — 4 ekranın wireframe ve kullanıcı akışlarını hazırla: map/results, split, history/saved, settings; SEO/GEO yalnız extension placeholder. Dar pencere/klavye/150% senaryoları.
- [ ] P00-05 — 14 hafta vs yeni SEO/GEO kapsam değişikliği kaydı; ekip kapasitesi ve P13/P14 opsiyonunu onaylat.
- [ ] P00-06 — Risk listesi: main/preload hazır değil, quota, graph/overlay, gizlilik, cache/persist, OS farklılıkları. Owner ve mitigation ata.
- [ ] P00-07 — Test fixture (Jaguar gibi çok anlamlı anonim sorgu), 20 sonuç/5–8 düğüm, error/cancel/fallback, 1000 map üretimi ve donanım benchmark planı yaz.
- [ ] P00-08 — PR review akışı ve faz raporu şablonlarını repo ile eşleştir; yeni çalışma dalı planla.

## Kabul / geçiş kapısı
- [ ] P00-G1: Ekip sözleşmesi imzalı/ADR accepted; mock ile ilerleyecek alanlar ve BLOCKED gerçek entegrasyon ayrılmış.
- [ ] P00-G2: Dört wireframe ve akış review edilmiş, FR/NFR kapsamı izlenebilir, MVP milestone sabit.
- [ ] Gerçek lint/typecheck, ilgili testler, build (uygunsa E2E), diff ve review sonucu phase report ile kaydedildi.
- [ ] TODO.md güncellendi; blokajlar/owner/kanıt; ekip onayı olmadan sonraki faza geçilmedi.

## Oturum komutu
> AGENTS.md, TODO.md ve phases/PHASE_00_DISCOVERY.md dosyalarını oku. Sadece ilk açık P00 görevini ve ilgili belge/kodu işle. Bağımlılıkları doğrula. Plan + küçük diff + test kanıtı + rapor. Başka faza geçme.
