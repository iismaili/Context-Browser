# P03 — Ana kabuk, sekmeler ve adres/arama alanı
**Dönem:** Hafta 4–5  | **Bağımlılık:** P02  | **İzlenebilirlik:** FR01, FR07 (UI), UC01
**Oku:** docs/DESIGN_SYSTEM.md, docs/FRONTEND_ARCHITECTURE.md
**Sahip:** Yusuf (renderer/UI/UX); main/preload, DB/provider ve sözleşme işleri ilgili ekip üyeleriyle ortak.

**Beklenen çıktı:** AppShell, TabStrip, Omnibox, BrowserToolbar, shortcut testleri ve responsive shell.

## TODO
- [ ] P03-01 — AppShell: tab strip, back/forward/reload/stop/home, omnibox, save/history/settings actions, footer; disabled states ve local nav.
- [ ] P03-02 — Tab model stable id/active tab, create/activate/close, last tab davranışı, label ellipsis ve close keyboard accessible; per-tab draft ve selected state.
- [ ] P03-03 — Birleşik omnibox: controlled draft, Enter, HTTP(S) URL vs metin ayrımı; unsupported scheme ve URL credentials reddi, no arbitrary open. Adres origin label ve source from core.
- [ ] P03-04 — Search/navigation eylemlerini ayır, tab change ile old state geri yükle; stale request ve UI keyboard shortcuts. Tab click native focus dönüşümünü core ile planla.
- [ ] P03-05 — Dar ekran collapse ve results drawer placeholder; responsive resize, focus sırası, status bar real state.
- [ ] P03-06 — Quick link history/settings/map route; modal & native slot visibility interface hazırlığı (P06).
- [ ] P03-07 — Component test: tabs race, close active selection, invalid scheme, empty query, Ctrl/Cmd+L/T/W, 150% dar pencere.

## Kabul / geçiş kapısı
- [ ] P03-G1: Mock ile tüm shell eylemleri çalışır; real core tab API varsa contract kanıtı, yoksa gate blocked gerçek tab kısmı.
- [ ] P03-G2: No hidden overflow at supported width, focus visible, URL and search state separate.
- [ ] Gerçek lint/typecheck, ilgili testler, build (uygunsa E2E), diff ve review sonucu phase report ile kaydedildi.
- [ ] TODO.md güncellendi; blokajlar/owner/kanıt; ekip onayı olmadan sonraki faza geçilmedi.

## Oturum komutu
> AGENTS.md, TODO.md ve phases/PHASE_03_APP_SHELL.md dosyalarını oku. Sadece ilk açık P03 görevini ve ilgili belge/kodu işle. Bağımlılıkları doğrula. Plan + küçük diff + test kanıtı + rapor. Başka faza geçme.
