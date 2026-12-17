# P11 — Ölçüme dayalı hız, bellek ve optimizasyon
**Dönem:** Hafta 11–12  | **Bağımlılık:** P08–P10  | **İzlenebilirlik:** NFR-PERF01–03
**Oku:** docs/PERFORMANCE.md, docs/GRAPH_ENGINE.md
**Sahip:** Yusuf (renderer/UI/UX); main/preload, DB/provider ve sözleşme işleri ilgili ekip üyeleriyle ortak.

**Beklenen çıktı:** Performans baseline/after tablosu, profiler trace, memory ve bundle raporu.

## TODO
- [ ] P11-01 — Record environment and release build; warmup/repeat per protocol. Create baseline table for all source targets.
- [ ] P11-02 — 50 graph FPS and 100ms selection profile, identify bottleneck via DevTools; incremental updates and render scope as needed.
- [ ] P11-03 — History 1000-map paging and saved <200ms, tree FR09 <300ms; profiler real IPC+paint; no costly synchronous parsing/layout.
- [ ] P11-04 — Cached <400ms, live mean <3.5s, fallback <1s; use test/approved provider with controlled cost; isolate backend vs frontend timings.
- [ ] P11-05 — Measure full Electron process tree ≤450MB with fixed local web page + map; 20 cycles, 1/5/20 tabs; 30min suspension core test simulated clock.
- [ ] P11-06 — Bundle analysis, lazy panels/history/SEO, chunk budgets; no unnecessary dependencies; Graph init, resize, cleanup, event rate. WebGL only measured and approved with fallback.
- [ ] P11-07 — Re-test theme/zoom/keyboard/reduced motion and security after performance edits. Check disk cache privacy and startup baseline.
- [ ] P11-08 — Save trace/measurement log, unmet metrics owner and blocking status; compare p50/p95 and report changes without invented gains.

## Kabul / geçiş kapısı
- [ ] P11-G1: Measured all original targets, device/fixture disclosed; no critical performance regressions or untracked fail.
- [ ] P11-G2: If RAM/live timing depends on core, assign and verify jointly; no premature performance guarantee.
- [ ] Gerçek lint/typecheck, ilgili testler, build (uygunsa E2E), diff ve review sonucu phase report ile kaydedildi.
- [ ] TODO.md güncellendi; blokajlar/owner/kanıt; ekip onayı olmadan sonraki faza geçilmedi.

## Oturum komutu
> AGENTS.md, TODO.md ve phases/PHASE_11_PERFORMANCE.md dosyalarını oku. Sadece ilk açık P11 görevini ve ilgili belge/kodu işle. Bağımlılıkları doğrula. Plan + küçük diff + test kanıtı + rapor. Başka faza geçme.
