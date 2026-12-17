# P13 — SEO/GEO paneli — kullanıcı tetiklemeli güvenli snapshot ve analiz
**Dönem:** v1.0 sonrası hafta 15–16 (öneri)  | **Bağımlılık:** P12; ekip kapsam ve IPC onayı  | **İzlenebilirlik:** GEO-01/02/03 (yeni)
**Oku:** docs/SEO_GEO_PANEL.md, docs/SECURITY_PRIVACY.md
**Sahip:** Yusuf (renderer/UI/UX); main/preload, DB/provider ve sözleşme işleri ilgili ekip üyeleriyle ortak.

**Beklenen çıktı:** SeoGeoPanel, SnapshotAdapter, RuleEngine/Rubric v1, fixtures ve privacy/score kanıtı.

## TODO
- [ ] P13-01 — ADR ile panelin salt okunur kapsamını onaylat; GEO (Generative Engine Optimization) tanımını belirle. Yalnız isteğe bağlı açık sayfa denetimi; crawler, sıralama takibi, GSC ve varsayılan ağ isteği yok.
- [ ] P13-02 — Eklenti hazır olana kadar feature flag kapalı; yalnız sayfa sekmesinde toolbar erişimi, lazy yüklenen responsive panel ve native slot görünürlüğü; Genel Bakış, Teknik SEO, GEO ve Bulgular tabları.
- [ ] P13-03 — İsmail ile snapshot DTO ve onaylı statik veri çıkarma tasarla; tab/navId, açık sayfa onayı, sınır/timeout, private/auth/localhost reddi; ham DOM/HTML/form/cookie/body yok.
- [ ] P13-04 — Pass/fail/unknown/partial mock fixture; aynı şema ile gerçek snapshot adapter. Gezinme/sekme değiştirme/unmount ile eski raporu geçersiz kıl; renderer keyfi script veya fetch çalıştırmasın.
- [ ] P13-05 — Yerel deterministik SEO/GEO kural motorunu saf modül olarak geliştir: ağırlıklar, gözlem durumları, ayrı puan/kapsama eşiği, ölçüm zamanı/sürüm ve bulgu kanıtı.
- [ ] P13-06 — Title/meta/başlıklar/canonical/robots/alt/structured data/kaynak/yazar/tarih/dil kuralları; indeks/sıra/AI atfı hakkında kanıtsız iddia yok. Bilinçli noindex ve görselsiz sayfayı test et.
- [ ] P13-07 — Rapor UI: öncelikli bulgular, skor ve kapsama, kanıt, eyleme dönük öneri, unknown ile NA ayrımı; semantik tablo ve renk dışında durum etiketleri.
- [ ] P13-08 — Zararlı JSON-LD/metin, private sayfa reddi, stale gezinme, payload sınırı, ağ isteği/sır yok güvenlik testleri; yerel skor hesaplama gecikmesini ölç.

## Kabul / geçiş kapısı
- [ ] P13-G1: Gerçek snapshot açık kullanıcı eylemiyle, yalnız izinli alanlardan alınır; stale/privileged/private sızıntıya karşı testler (belirtilen saptama sınırlarıyla).
- [ ] P13-G2: Yerel kural motoru deterministik; bilinmeyen metrik uydurulmaz; puan sezgisel ölçüm olarak etiketli, kapsama ve zaman görünür.
- [ ] Gerçek lint/typecheck, ilgili testler, build (uygunsa E2E), diff ve review sonucu phase report ile kaydedildi.
- [ ] TODO.md güncellendi; blokajlar/owner/kanıt; ekip onayı olmadan sonraki faza geçilmedi.

## Oturum komutu
> AGENTS.md, TODO.md ve phases/PHASE_13_SEO_GEO_SNAPSHOT.md dosyalarını oku. Sadece ilk açık P13 görevini ve ilgili belge/kodu işle. Bağımlılıkları doğrula. Plan + küçük diff + test kanıtı + rapor. Başka faza geçme.
