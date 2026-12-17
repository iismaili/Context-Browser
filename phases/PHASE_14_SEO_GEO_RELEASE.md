# P14 — SEO/GEO dışa aktarma, UX incelemesi ve release
**Dönem:** v1.0 sonrası hafta 17 (öneri)  | **Bağımlılık:** P13  | **İzlenebilirlik:** GEO-04/05 (yeni)
**Oku:** docs/SEO_GEO_PANEL.md, docs/TESTING_ACCEPTANCE.md
**Sahip:** Yusuf (renderer/UI/UX); main/preload, DB/provider ve sözleşme işleri ilgili ekip üyeleriyle ortak.

**Beklenen çıktı:** SeoReportExport, bulgu filtreleri, flag rollback, final E2E ve SEO/GEO kabul raporu.

## TODO
- [ ] P14-01 — Bulgu filtreleme/sıralama, detay aç/kapat, yeniden denetle/temizle, hassas olmayan kanıtı açık eylemle kopyalama. Gezinti değişince eski raporu geçersiz kıl; arka plan analizi yok.
- [ ] P14-02 — Core native dialog ile JSON/CSV rapor dışa aktarma: şema sürümü, puan/kanıt, maskelenmiş URL, gizlilik onayı; CSV formül enjeksiyonuna karşı koruma, PII/sır sızıntısı yok; iptal değişiklik yapmaz.
- [ ] P14-03 — Erişilebilirlik ve responsive: liste içinde okunabilir skor, yalnız grafiğe dayalı olmayan gösterim, klavye, %150 ve temalar, native panel örtüşme testleri.
- [ ] P14-04 — Performans: yalnız istekle lazy yükleme, ≤500 ms yerel analiz hedefi, max 64 KiB/timeout; önce/sonra ölçümü, grafik performansı regresyonu yok.
- [ ] P14-05 — Regresyon: flag açık/kapalı P01–P12 temel işlevler, production mock yok, varsayılan ağ engelli, private sayfa ve gezinme yarışı. Gerçek snapshot/export entegrasyonu zorunlu.
- [ ] P14-06 — Opsiyonel 3–5 kullanıcı pilot SEO görevi: missing vs unknown ayrımı, çözüm bul, dışa aktar; sorunları ve sezgisel puanı anlama düzeyini kaydet, sahte görünürlük iddiası yok.
- [ ] P14-07 — Kullanım dokümanı ve sınırlamaları hazırla; gelecekte yetkili alan adı GSC/CWV ayrı onay. Feature flag yalnız ekip onayıyla açık, güvenli kapatma ile rollback.
- [ ] P14-08 — PR incelemesi, test raporu, kaynakların güncellenmesi, core ile sürüm artışı; release kontrol listesi ve izlenebilirlik. v1.0 kapsamı korunur.

## Kabul / geçiş kapısı
- [ ] P14-G1: Gerçek panel/dışa aktarma çalışır; gizlilik, stale gezinme, deterministik puan, WCAG ve ölçüm kanıtları mevcut; sıralama/AI atfı garantisi yok.
- [ ] P14-G2: Özellik bağımsız yayınlanır, core regresyonu yok, rollback testli; açık kritik sorun yok.
- [ ] Gerçek lint/typecheck, ilgili testler, build (uygunsa E2E), diff ve review sonucu phase report ile kaydedildi.
- [ ] TODO.md güncellendi; blokajlar/owner/kanıt; ekip onayı olmadan sonraki faza geçilmedi.

## Oturum komutu
> AGENTS.md, TODO.md ve phases/PHASE_14_SEO_GEO_RELEASE.md dosyalarını oku. Sadece ilk açık P14 görevini ve ilgili belge/kodu işle. Bağımlılıkları doğrula. Plan + küçük diff + test kanıtı + rapor. Başka faza geçme.
