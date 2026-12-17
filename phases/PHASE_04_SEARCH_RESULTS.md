# P04 — Arama durumu, sonuç paneli ve veri adaptasyonu
**Dönem:** Hafta 4–6  | **Bağımlılık:** P02–P03; arama motoru sözleşmesi  | **İzlenebilirlik:** FR01–02, FR04, UC01
**Oku:** docs/IPC_CONTRACTS.md, docs/FRONTEND_ARCHITECTURE.md
**Sahip:** Yusuf (renderer/UI/UX); main/preload, DB/provider ve sözleşme işleri ilgili ekip üyeleriyle ortak.

**Beklenen çıktı:** SearchController, ResultsPanel, typed fixtures/error mapping; latest-wins testleri.

## TODO
- [ ] P04-01 — search.run port, request lifecycle idle/pending/success/empty/error/cancel; 20 sonuç max ve 5–8 bağlam normal başarı doğrulama; min-result degraded rendering.
- [ ] P04-02 — Mock fixture: successful 5/8, 0/1, malformed, rate limit, API auth, network timeout, cache/fallback. No fake nodes/error states.
- [ ] P04-03 — ResultsPanel: selected context info/count, heading/host/snippet safe plain text, open action, derive action; ham sonuç listesi ve keyboard access.
- [ ] P04-04 — Explicit submit; duplicate suppression, cancellation/stale response latest wins; UI no per-keystroke costly requests. Tab close in-flight result ignored.
- [ ] P04-05 — Loading skeleton (no spinner indefinitely), empty, retry, offline/cache status, TF-IDF fallback badge; errors plain user action with no secrets.
- [ ] P04-06 — Result IDs mapping, all results covered by graph node reference; backend grouping not frontend re-clustering; preserve source attribution.
- [ ] P04-07 — Integration tests against search fake+real test adapter when available; classify response; latency markers and panel selection timing hooks.
- [ ] P04-08 — First search onboarding: provider setup optional as supported, no compulsory account, clear data transmission.

## Kabul / geçiş kapısı
- [ ] P04-G1: No late results replace newer tab/query; empty/malformed/error/fallback tests.
- [ ] P04-G2: Provider integration evidence OR BLOCKED; user understands source/fallback; no direct provider request.
- [ ] Gerçek lint/typecheck, ilgili testler, build (uygunsa E2E), diff ve review sonucu phase report ile kaydedildi.
- [ ] TODO.md güncellendi; blokajlar/owner/kanıt; ekip onayı olmadan sonraki faza geçilmedi.

## Oturum komutu
> AGENTS.md, TODO.md ve phases/PHASE_04_SEARCH_RESULTS.md dosyalarını oku. Sadece ilk açık P04 görevini ve ilgili belge/kodu işle. Bağımlılıkları doğrula. Plan + küçük diff + test kanıtı + rapor. Başka faza geçme.
