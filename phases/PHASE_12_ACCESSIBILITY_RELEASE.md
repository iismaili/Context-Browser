# P12 — WCAG, pilot kullanıcı testi ve v1.0 teslim
**Dönem:** Hafta 13–14  | **Bağımlılık:** P10–P11  | **İzlenebilirlik:** NFR-ACC01–03, NFR-USA01–02, FR01–12
**Oku:** docs/TESTING_ACCEPTANCE.md, docs/DESIGN_SYSTEM.md
**Sahip:** Yusuf (renderer/UI/UX); main/preload, DB/provider ve sözleşme işleri ilgili ekip üyeleriyle ortak.

**Beklenen çıktı:** WCAG manual + axe, SUS anonim agregalar, usability ve cihaz testleri, v1.0 teslim dokümanı.

## TODO
- [ ] P12-01 — Run axe on full shell and every local UI including loading/errors, both themes; graph alternative list and screen reader routes; manual keyboard/zoom/reduced motion.
- [ ] P12-02 — Manual test NVDA/VoiceOver (available platforms), contrast ≥4.5:1, focus no traps; validate shortcuts while remote view focused. Explain external page accessibility not controlled.
- [ ] P12-03 — Perform full E2E packaged supported OS with core; edge cases in FR matrix, crash/session restore, detach cleanup, no dev mock or secret in distribution.
- [ ] P12-04 — At least 15 pilot consent participants, no guide first task <2min, validated Turkish SUS 10 items and sample handling; average ≥80 goal. No fabricated survey data.
- [ ] P12-05 — Counterbalanced comparison on equivalent tasks and 15min active tab counts (30% faster/50% fewer); document denominator, variability. With Muharrem validate 30 queries/≥4 context, ≥35% cache hit.
- [ ] P12-06 — Fix pilot UX issues, prioritize blocking and retest; >=80% core test coverage goal, >=99% crash-free measured sessions, record failures and sample sizes.
- [ ] P12-07 — Prepare user guide, known limitations, design system, frontend integration & security/Perf/WCAG/SUS evidence. Team signoff and PR review.
- [ ] P12-08 — Core package/sign/update review supported OS; v1.0 gates FR01–12 and metrics, no release if blockers; SEO/GEO feature flag stays off.

## Kabul / geçiş kapısı
- [ ] P12-G1: WCAG AA app UI manual + automated evidence, SUS real n≥15 and score target verified; FR and perf gates passed.
- [ ] P12-G2: Week 14 v1.0 evidence and team approval; unmet target reported BLOCKED/FAIL and not silently waived.
- [ ] Gerçek lint/typecheck, ilgili testler, build (uygunsa E2E), diff ve review sonucu phase report ile kaydedildi.
- [ ] TODO.md güncellendi; blokajlar/owner/kanıt; ekip onayı olmadan sonraki faza geçilmedi.

## Oturum komutu
> AGENTS.md, TODO.md ve phases/PHASE_12_ACCESSIBILITY_RELEASE.md dosyalarını oku. Sadece ilk açık P12 görevini ve ilgili belge/kodu işle. Bağımlılıkları doğrula. Plan + küçük diff + test kanıtı + rapor. Başka faza geçme.
