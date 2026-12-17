# P02 — Tasarım sistemi, güvenli adapter ve erişilebilir temel
**Dönem:** Hafta 3–4  | **Bağımlılık:** P01; P00 sözleşmesi  | **İzlenebilirlik:** NFR-SEC01–04, NFR-ACC01–03
**Oku:** docs/DESIGN_SYSTEM.md, docs/IPC_CONTRACTS.md, docs/SECURITY_PRIVACY.md
**Sahip:** Yusuf (renderer/UI/UX); main/preload, DB/provider ve sözleşme işleri ilgili ekip üyeleriyle ortak.

**Beklenen çıktı:** shared/ui ve semantic tokens, BrowserApi mock/real adapter, contract/accessibility testleri.

## TODO
- [ ] P02-01 — Semantik light/dark/system tokens ve CSS variables; scale, spacing, typography, focus, contrast audit; local/system theme başlangıcı.
- [ ] P02-02 — Button/IconButton, search input, tabs, splitter, dialog, toast/status/live region, spinner/skeleton, error/empty, list/card primitives.
- [ ] P02-03 — React accessibility patterns: aria-label Türkçe, Escape/focus restore, disabled ve loading, prefers-reduced-motion, 150% typography; axe component tests.
- [ ] P02-04 — BrowserApi TS port + schema parse; mock deterministic, real window.contextBrowser adapter (core shared); production mock fallback yasak, missing bridge UI unavailable.
- [ ] P02-05 — Typed outcome mapping; subscriptions idempotent cleanup; requestId/tabId guard; malformed/oversize payload, invalid URL and error tests.
- [ ] P02-06 — Main/preload ile izolasyon flag, whitelist/sender/CSP check; renderer asla generic IPC, raw HTML, secret veya network API kullanmasın.
- [ ] P02-07 — Story/dev gallery yalnız dev route; tüm primitive states ve theme ekran görüntüleri/smoke.
- [ ] P02-08 — Core test adapter hazırsa unauthorized sender ve invalid payload contract testi; değilse BLOCKED, mock proofs ayrı.

## Kabul / geçiş kapısı
- [ ] P02-G1: Tüm primitive klavyeyle kullanılabilir, normal metin >=4.5:1, axe kritik ihlal yok, 150% görünüm.
- [ ] P02-G2: Mock/real aynı contract; remote renderer bridge erişemez (real gate core ile), no raw electron import.
- [ ] Gerçek lint/typecheck, ilgili testler, build (uygunsa E2E), diff ve review sonucu phase report ile kaydedildi.
- [ ] TODO.md güncellendi; blokajlar/owner/kanıt; ekip onayı olmadan sonraki faza geçilmedi.

## Oturum komutu
> AGENTS.md, TODO.md ve phases/PHASE_02_DESIGN_SYSTEM_IPC.md dosyalarını oku. Sadece ilk açık P02 görevini ve ilgili belge/kodu işle. Bağımlılıkları doğrula. Plan + küçük diff + test kanıtı + rapor. Başka faza geçme.
