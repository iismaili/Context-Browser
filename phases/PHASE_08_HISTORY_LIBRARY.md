# P08 — Dallanan geçmiş ağacı, kayıtlı haritalar ve çapraz bağlar
**Dönem:** Hafta 9–11  | **Bağımlılık:** P07; history & links services  | **İzlenebilirlik:** FR09–10, UC05–06
**Oku:** docs/GRAPH_ENGINE.md, docs/PERFORMANCE.md
**Sahip:** Yusuf (renderer/UI/UX); main/preload, DB/provider ve sözleşme işleri ilgili ekip üyeleriyle ortak.

**Beklenen çıktı:** HistoryTree, SavedMaps/TagFilter, CrossLinks, 1000-map performans raporu.

## TODO
- [ ] P08-01 — HistoryScreen with root tree, saved list, search and tag filters; stable mapping between root/child and card detail.
- [ ] P08-02 — Progressive root/child load with cursor paging, virtualized tree/list, expand/collapse, count and loading/error. 1000-map fixture, no eager all.
- [ ] P08-03 — Hierarchy defensive normalization for duplicate, missing parent, cycle/orphan, separate warning group; avoid recursion stack issues.
- [ ] P08-04 — Cross-links from core similarity ≥0.75; dashed visual plus label/source/score and text alternative, not tree parent; select target map/node with breadcrumb.
- [ ] P08-05 — Tag filter AND/OR explicit UX, no duplicate UI searches; empty saved history, no filter result, clear filters; result count.
- [ ] P08-06 — Reopen by ID; map coords and prior selected context per approved contract; scroll/focus restore after closing detail; conflict/delete updates.
- [ ] P08-07 — Keyboard tree pattern arrow expand/collapse + Enter; flat list equivalent, screen reader; link UI not dependent on hover.
- [ ] P08-08 — Timing: 1000 history lookup saved map <200ms target, FR09 <300ms; memory leak cycles; test bizarre graph and missing target.

## Kabul / geçiş kapısı
- [ ] P08-G1: Tree never loops/crashes; real service reopen & crosslink visible, 1000 fixtures and timing evidence.
- [ ] P08-G2: Tag/history keyboard/list access, stable selection and no phantom data.
- [ ] Gerçek lint/typecheck, ilgili testler, build (uygunsa E2E), diff ve review sonucu phase report ile kaydedildi.
- [ ] TODO.md güncellendi; blokajlar/owner/kanıt; ekip onayı olmadan sonraki faza geçilmedi.

## Oturum komutu
> AGENTS.md, TODO.md ve phases/PHASE_08_HISTORY_LIBRARY.md dosyalarını oku. Sadece ilk açık P08 görevini ve ilgili belge/kodu işle. Bağımlılıkları doğrula. Plan + küçük diff + test kanıtı + rapor. Başka faza geçme.
