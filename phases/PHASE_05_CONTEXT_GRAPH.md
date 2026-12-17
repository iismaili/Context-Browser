# P05 — Cytoscape bağlam haritası ve erişilebilir grafik
**Dönem:** Hafta 5–7  | **Bağımlılık:** P04  | **İzlenebilirlik:** FR03–04, NFR-PERF01, NFR-ACC02
**Oku:** docs/GRAPH_ENGINE.md, docs/PERFORMANCE.md, docs/DESIGN_SYSTEM.md
**Sahip:** Yusuf (renderer/UI/UX); main/preload, DB/provider ve sözleşme işleri ilgili ekip üyeleriyle ortak.

**Beklenen çıktı:** GraphCanvas/useGraph/GraphList/GraphControls, position persistence adapter ve FPS izi.

## TODO
- [ ] P05-01 — DTO normalizer graph elements, stable node/edge IDs; center query, nodes sizing from result count, long labels truncation+accessible name.
- [ ] P05-02 — GraphCanvas lifecycle one instance per mount, incremental cy.batch, deterministic concentric/preset and persisted coordinates, no auto resetting drag view.
- [ ] P05-03 — Graph controls zoom +/- fit reset pan toggles; keyboard equivalent graph list, Tab arrows Enter, highlighted selection label+border; result panel sync.
- [ ] P05-04 — Pointer click immediate selection; double-click event once (derive in P06), drag/click threshold, background click behaviors; test no duplicate actions.
- [ ] P05-05 — Save positions on drag end + debounce/flush with revision and error/retry; core ack, stale nav safe. Mock and actual save contract.
- [ ] P05-06 — ResizeObserver/rAF, reduced motion, hidden tab pause/suspend, dispose layouts/listeners/observer/raf; StrictMode double mount tests.
- [ ] P05-07 — 50-node 60 FPS profile, 100/500 stress, select to result paint <100ms; capture baseline, profile and optimize evidence.
- [ ] P05-08 — Fallback to accessible list for render failure; test theme, zoom, 150% and large labels.

## Kabul / geçiş kapısı
- [ ] P05-G1: 50 nodes ≥60 FPS reference profile; panel updates <100ms; saved/reloaded coords match (real DB with core).
- [ ] P05-G2: Mouse and keyboard graph/list parity; no listener leak or double derive.
- [ ] Gerçek lint/typecheck, ilgili testler, build (uygunsa E2E), diff ve review sonucu phase report ile kaydedildi.
- [ ] TODO.md güncellendi; blokajlar/owner/kanıt; ekip onayı olmadan sonraki faza geçilmedi.

## Oturum komutu
> AGENTS.md, TODO.md ve phases/PHASE_05_CONTEXT_GRAPH.md dosyalarını oku. Sadece ilk açık P05 görevini ve ilgili belge/kodu işle. Bağımlılıkları doğrula. Plan + küçük diff + test kanıtı + rapor. Başka faza geçme.
