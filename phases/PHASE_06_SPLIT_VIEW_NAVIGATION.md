# P06 — Türetilmiş harita, WebContentsView ve gerçek sekme entegrasyonu
**Dönem:** Hafta 7–9  | **Bağımlılık:** P05; core native view/IPC ready  | **İzlenebilirlik:** FR05–07, UC02–03
**Oku:** docs/IPC_CONTRACTS.md, docs/SECURITY_PRIVACY.md, docs/DESIGN_SYSTEM.md
**Sahip:** Yusuf (renderer/UI/UX); main/preload, DB/provider ve sözleşme işleri ilgili ekip üyeleriyle ortak.

**Beklenen çıktı:** SplitView/NativeViewSlot, Breadcrumb, navigation state adapter, Electron E2E.

## TODO
- [ ] P06-01 — derive call on double click/accessible button, mapId/nodeId + requestId; parentMapId/parentNodeId verified, no repeated requests, breadcrumb path.
- [ ] P06-02 — On result navigate valid http(s), open active tab in native view; per-tab state history, back/forward/reload/home/stop/get state from core.
- [ ] P06-03 — Slot measurement getBoundingClientRect, window content DIP alignment with scale/zoom agreed; ResizeObserver/rAF + final bounds. Main validates tab/layout revision and clamps.
- [ ] P06-04 — Resizable split (pointer and keyboard), min width, map full restore, collapse narrow. Switch settings/history/dialog/SEO by main handshake hide or resize native view; native cannot cover chrome, handle errors.
- [ ] P06-05 — Focus coordination main/native, keyboard shortcuts, onState unsubscribe, navId invalidates stale results, auth/load error/denied and page crash/retry states.
- [ ] P06-06 — Main review: remote sandbox/contextIsolation/no node, no app bridge; permissions/popup/security/HTTP status handled core; no CSP relax or cert bypass.
- [ ] P06-07 — Electron E2E with fixture website: boundaries, tab histories, redirects, failed load, weird scheme, dialog overlay, fractional scale (125/150/200%), resize/window movement and close.
- [ ] P06-08 — Verify cleanup and no active old native view after tab switch; memory and layout trace.

## Kabul / geçiş kapısı
- [ ] P06-G1: FR05–07 real packaged or production-like build, nav IDs and history per tab; parent IDs persisted.
- [ ] P06-G2: Native view never overlaps chrome/dialog; actual main flags/deny tests pass; no security compromise.
- [ ] Gerçek lint/typecheck, ilgili testler, build (uygunsa E2E), diff ve review sonucu phase report ile kaydedildi.
- [ ] TODO.md güncellendi; blokajlar/owner/kanıt; ekip onayı olmadan sonraki faza geçilmedi.

## Oturum komutu
> AGENTS.md, TODO.md ve phases/PHASE_06_SPLIT_VIEW_NAVIGATION.md dosyalarını oku. Sadece ilk açık P06 görevini ve ilgili belge/kodu işle. Bağımlılıkları doğrula. Plan + küçük diff + test kanıtı + rapor. Başka faza geçme.
