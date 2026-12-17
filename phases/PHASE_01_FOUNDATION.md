# P01 — Frontend altyapısı, tooling ve kalite kapısı
**Dönem:** Hafta 2–4  | **Bağımlılık:** P00  | **İzlenebilirlik:** NFR-SEC03–04, temel kalite
**Oku:** docs/FRONTEND_ARCHITECTURE.md, docs/SECURITY_PRIVACY.md
**Sahip:** Yusuf (renderer/UI/UX); main/preload, DB/provider ve sözleşme işleri ilgili ekip üyeleriyle ortak.

**Beklenen çıktı:** Repo uyumlu renderer scaffold, lockfile, TypeScript/CI/test konfigürasyonu, başlangıç ölçüm raporu.

## TODO
- [ ] P01-01 — Mevcut electron-vite renderer setup varsa kullan; yoksa İsmail ile scaffold yolunu seç; ikinci Electron app veya ayrı DB oluşturma.
- [ ] P01-02 — React/TS/Vite/Cytoscape, Electron ve Node destek/yama/uyumunu resmi kaynakla kontrol et; exact versions ve lockfile; package manager mevcut repo ile aynı.
- [ ] P01-03 — Renderer tsconfig strict, noUncheckedIndexedAccess önerisini değerlendir, noEmit typecheck; import alias ve module boundaries; ESLint react/hooks, Prettier/format.
- [ ] P01-04 — App entry, app shell boş, shared tokens, feature directories; React ErrorBoundary ve safe error mapping ekle.
- [ ] P01-05 — Test runner Vitest+RTL, test fixtures, axe ve Playwright Electron uygun sürüm; test environment mock API; package scripts gerçek isimlerini belgede not et.
- [ ] P01-06 — CI check: lockfile install, lint/typecheck/unit/build; cache yalnız deps; test artifacts PII-free. Audit baseline ve license list, secret scan; mevcut pipeline ile çakışma yok.
- [ ] P01-07 — Production/dev farklılığı: CSP prod, dev HMR istisnası sadece dev; renderer bundle no Node/polyfill secrets, mock fixture prod build dışında.
- [ ] P01-08 — Baseline empty shell start/heap/bundle kaydı; build fail ise düzelt, app basic smoke.

## Kabul / geçiş kapısı
- [ ] P01-G1: Temiz checkout reproducible install + lint/typecheck/test/build başarılı; script adları ve loglar mevcut.
- [ ] P01-G2: Tek uygulama, renderer boundary açık; unapproved dependency ve secret leak yok.
- [ ] Gerçek lint/typecheck, ilgili testler, build (uygunsa E2E), diff ve review sonucu phase report ile kaydedildi.
- [ ] TODO.md güncellendi; blokajlar/owner/kanıt; ekip onayı olmadan sonraki faza geçilmedi.

## Oturum komutu
> AGENTS.md, TODO.md ve phases/PHASE_01_FOUNDATION.md dosyalarını oku. Sadece ilk açık P01 görevini ve ilgili belge/kodu işle. Bağımlılıkları doğrula. Plan + küçük diff + test kanıtı + rapor. Başka faza geçme.
