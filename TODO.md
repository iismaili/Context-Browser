# Context Browser — TODO Master (Yusuf Emin Kavak)
**Başlangıç durumu:** tüm görevler NOT_STARTED; çalışan repo incelenmedi. P00 ile başla.
**Güncel aktif faz:** P00
**İlerleme kuralı:** Faz kutusunu ancak tüm görevler + kabul kapıları kanıt ve review ile tamamlandığında işaretle. Görev detayları faz dosyasında; blokajlar aşağıya yazılır.

## Öncelik 1 — MVP (9. hafta)
- [ ] P00 — [Analiz, ekip sınırları ve tasarım sözleşmesi](phases/PHASE_00_DISCOVERY.md) · Hafta 1–2 · 8 görev
- [ ] P01 — [Frontend altyapısı, tooling ve kalite kapısı](phases/PHASE_01_FOUNDATION.md) · Hafta 2–4 · 8 görev
- [ ] P02 — [Tasarım sistemi, güvenli adapter ve erişilebilir temel](phases/PHASE_02_DESIGN_SYSTEM_IPC.md) · Hafta 3–4 · 8 görev
- [ ] P03 — [Ana kabuk, sekmeler ve adres/arama alanı](phases/PHASE_03_APP_SHELL.md) · Hafta 4–5 · 7 görev
- [ ] P04 — [Arama durumu, sonuç paneli ve veri adaptasyonu](phases/PHASE_04_SEARCH_RESULTS.md) · Hafta 4–6 · 8 görev
- [ ] P05 — [Cytoscape bağlam haritası ve erişilebilir grafik](phases/PHASE_05_CONTEXT_GRAPH.md) · Hafta 5–7 · 8 görev
- [ ] P06 — [Türetilmiş harita, WebContentsView ve gerçek sekme entegrasyonu](phases/PHASE_06_SPLIT_VIEW_NAVIGATION.md) · Hafta 7–9 · 8 görev
- [ ] P07 — [Kaydetme, etiketler ve MVP entegrasyon kapısı](phases/PHASE_07_SAVE_MVP.md) · Hafta 7–9 · 8 görev

## Öncelik 2 — v1.0 (14. hafta)
- [ ] P08 — [Dallanan geçmiş ağacı, kayıtlı haritalar ve çapraz bağlar](phases/PHASE_08_HISTORY_LIBRARY.md) · Hafta 9–11 · 8 görev
- [ ] P09 — [Ayarlar, tema ve yerel veri yönetimi](phases/PHASE_09_SETTINGS_PRIVACY.md) · Hafta 9–11 · 8 görev
- [ ] P10 — [Frontend ve Electron güvenlik denetimi](phases/PHASE_10_SECURITY_HARDENING.md) · Hafta 11–12 · 8 görev
- [ ] P11 — [Ölçüme dayalı hız, bellek ve optimizasyon](phases/PHASE_11_PERFORMANCE.md) · Hafta 11–12 · 8 görev
- [ ] P12 — [WCAG, pilot kullanıcı testi ve v1.0 teslim](phases/PHASE_12_ACCESSIBILITY_RELEASE.md) · Hafta 13–14 · 8 görev

## Öncelik 3 — SEO/GEO ek kapsam (v1.0 sonrası öneri)
- [ ] P13 — [SEO/GEO paneli — kullanıcı tetiklemeli güvenli snapshot ve analiz](phases/PHASE_13_SEO_GEO_SNAPSHOT.md) · v1.0 sonrası hafta 15–16 (öneri) · 8 görev
- [ ] P14 — [SEO/GEO dışa aktarma, UX incelemesi ve release](phases/PHASE_14_SEO_GEO_RELEASE.md) · v1.0 sonrası hafta 17 (öneri) · 8 görev

## Ortak ekip bağımlılıkları
- [ ] Muharrem: arama, model/fallback, quota/cache ve similarity contract + test adapter (P00/P04/P08/P09).
- [ ] İsmail: secure main/preload, native tabs/view/bounds, SQLite persistence, keys/settings/export/delete & package (P00/P02/P05–P10/P12).
- [ ] Tüm ekip: actual security, perf, pilot, release review (P10–P12); SEO snapshot/export P13–14 ayrıca onay.

## Şimdiki blokajlar / kararlar
| ID | Durum | Açıklama | Owner | Kanıt veya takip |
|---|---|---|---|---|
| B01 | PENDING | Repository/branch/stack gerçek durumu | Yusuf | P00 |
| B02 | PENDING | Ortak IPC/DTO ve native overlay kararı | İsmail/Muharrem/Yusuf | P00 |
| B03 | PENDING | SEO/GEO yeni kapsam ve zamanı | Tüm ekip | P00/P13 |

## Bitti tanımı
- [ ] İlgili unit/component/contract/E2E, gerçek build, lint ve typecheck PASS; uygulanmayanlar gerekçeli BLOCKED/NOT_RUN.
- [ ] Erişilebilirlik, güvenlik, performans ve veri kaybı kontrolleri yapılmış, kanıt eklenmiş.
- [ ] Gereksinimle eşleştirildi; mock/real farkı açık; 1 ekip üyesi PR review.
- [ ] Faz raporu, eski/yeni ölçüm, kararlar, sonraki tek açık görev güncel; tekrar edilebilir.

Kaynaklar: docs/SOURCES.md. İlk adım README.md ve phases/PHASE_00_DISCOVERY.md.
