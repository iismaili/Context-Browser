# Frontend mimarisi
## Kararlar
Belge: React 19 + TypeScript 5.x + electron-vite/Vite + Cytoscape.js 3.x. Electron/Node için rapor minimumlarını körlemesine sabitleme; P01'de resmi destek ve güvenlik yamalarını kontrol et, ekip ile uyumlu sürüm/lockfile seç. Öneri: npm (mevcut lockfile başka ise onu koru), CSS variables + CSS Modules, Zustand (global UI state gerçekten gerektirirse), Zod (ortak runtime şema), Lucide, Vitest + RTL + axe-core + Playwright Electron. Yeni paket ancak ölçü/gerekçe, lisans ve bakım incelemesi sonrası. Storybook gibi ekler zorunlu değil.
## Önerilen dosya yapısı (mevcut repoya adapte et)
```
src/
  main/                         # İsmail, sınır
  preload/                      # İsmail, sözleşme ortak
  shared/contracts/             # ortak, review zorunlu
  renderer/src/
    app/                        # AppShell, routing, providers, errors
    features/
      search/                   # query, ResultsPanel, Breadcrumb
      graph/                    # GraphCanvas, useGraph, GraphList, controls
      browser/                  # tabs, omnibox, split, native slot
      library/                  # saved, tags, history, crossLinks
      settings/                 # provider, key form, privacy, theme
      seo-geo/                  # extension, lazy & flagged
    entities/                   # domain selectors/DTO projection
    shared/                     # primitive UI, tokens, utils, keyboard
    services/                   # BrowserApi interface, ipc/mock adapters
    stores/                     # bounded app/tab/search UI store
    fixtures/                   # test/demo only
  ...                          # repo conventions
tests/{unit,component,contract,e2e,perf}/
```
Feature -> entities/shared/services; shared feature'a import etmez. Ortak sözleşmeler saf serializable TS; main/core import edilmez. Renderer local UI ve güvenilir IPC adapter; external provider API'yi çağırmaz. Uygulama içi gezinme (map/history/settings) basit route/state, gerçek web URL'si route değildir.
## Veri/state
- Authoritative map/tab/settings/visits main ve domain servislerinin cevabı; renderer normalized cache, ID bazlı seçiciler. Kaydedilmeyen layout draft ayrı. State: byId maps, tabs, activeTabId, selectedNodeByMap, layout, theme, request states; per-tab context korunur.
- Basit input state component, çapraz ekran UI state store. Sunucu/veri state tek cache; duplicate store kopyası yok. DOM, cy ve WebContentsView instance store'a yazılmaz. Renderer storage yalnızca onaylı hassas olmayan preference; sorgu/geçmiş/anahtar yok.
- State machine idle -> pending -> success/empty/error/cancelled; cached/fallback/offline eklenti etiketi gerçek cevapla. RequestId + tabId + version, latest-wins; cancel ack gelmese bile geç cevap yok sayılır. Main iptal desteği ayrıca doğrulanır.
- Side effects adapter; runtime doğrulama hem sınırda hem main'de. UI hatası için error boundary + tekrar dene, grafik bozulursa liste alternatifi.
- Backend hazır değilse deterministic fixture/mocked BrowserApi. Production build mock mode kapalı; entegrasyonu olmayan kutu BLOCKED. Aynı sözleşme testleri mock/real adapter için.
## Git ve kalite
Feature branch feat/frontend-pXX, PR küçük ve tek konu. 1 ekip üyesi review; shared/security değişikliği ilgili sahip de onaylar. CI'da lockfile ile reproducible install, typecheck, lint, unit, component, contract, build, package smoke. Script isimleri P01'de gerçek package.json'a kaydedilir; örn. npm run typecheck/lint/test/test:e2e/build. Commit'te fixture kişisel veri/sır yok. CI macOS/Windows/Linux ekipçe gerçek paket üzerinde.
