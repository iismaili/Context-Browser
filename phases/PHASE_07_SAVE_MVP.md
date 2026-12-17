# P07 — Kaydetme, etiketler ve MVP entegrasyon kapısı
**Dönem:** Hafta 7–9  | **Bağımlılık:** P05, P06; DB owner persistence  | **İzlenebilirlik:** FR01–08, UC04
**Oku:** docs/IPC_CONTRACTS.md, docs/TESTING_ACCEPTANCE.md
**Sahip:** Yusuf (renderer/UI/UX); main/preload, DB/provider ve sözleşme işleri ilgili ekip üyeleriyle ortak.

**Beklenen çıktı:** SaveMapDialog, saved list, persistence integration ve MVP kabul raporu.

## TODO
- [ ] P07-01 — SaveMapDialog name, tags, validation/duplicate tag, focus trap/restore; screen reader and keyboard; pending save prevents duplicate.
- [ ] P07-02 — maps.save with mapId/revision, pending/success/conflict/error; success only core durable ack; edit saved map and tag chips.
- [ ] P07-03 — Saved list minimal and reopen using maps.get, preserve model x/y and viewport as supported; unsaved changes warning; clear stale selection on new map.
- [ ] P07-04 — Persistence race tests: drag immediately save, close app/tab, retry failure, conflict/reload, no silent discard; ensure no phantom saved entries.
- [ ] P07-05 — FR01–08 integration smoke with true core + domain adapters, 20 results, 5–8 normal nodes, fallback, search → derive → web → save → reload.
- [ ] P07-06 — MVP e2e and access smoke, security core review, critical bug triage; timeline week 9. SEO disabled, no scope creep.
- [ ] P07-07 — PR and phase report enumerate mock vs real and outstanding FR09–12 (planned after MVP), demonstration user flow and test evidence.
- [ ] P07-08 — Obtain teammate review and leader milestone acceptance; block release if unmet.

## Kabul / geçiş kapısı
- [ ] P07-G1: Week 9 FR01–08 real end-to-end paths pass, save persists correctly; no critical security/data-loss/UX blocker.
- [ ] P07-G2: If real service missing, explicitly BLOCKED not MVP-ready; zero false DONE.
- [ ] Gerçek lint/typecheck, ilgili testler, build (uygunsa E2E), diff ve review sonucu phase report ile kaydedildi.
- [ ] TODO.md güncellendi; blokajlar/owner/kanıt; ekip onayı olmadan sonraki faza geçilmedi.

## Oturum komutu
> AGENTS.md, TODO.md ve phases/PHASE_07_SAVE_MVP.md dosyalarını oku. Sadece ilk açık P07 görevini ve ilgili belge/kodu işle. Bağımlılıkları doğrula. Plan + küçük diff + test kanıtı + rapor. Başka faza geçme.
