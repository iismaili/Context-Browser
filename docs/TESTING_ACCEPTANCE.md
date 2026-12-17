# Test ve kabul stratejisi
## Test piramidi
- Unit (Vitest): normalizer, geometry sizing, URL classification, validation, reducer, latest-wins, tree cycle, export escaping, SEO rubric. Contract: fixtures run against both mock and actual isolated core test adapter; success/error schema, sender reject, version conflict, unknown fields, invalid data, unsubscribe.
- Component (RTL): visible interactions; user-event (mouse/keyboard), focus, aria-live, modal, loading/error/empty/offline, reduced motion, theme and zoom. axe-core for app shell and equivalent list; manual with NVDA/VoiceOver; graph canvas alone not accessible.
- Electron E2E (Playwright Electron using supported versions): app packaged/smoke and production-like build on actual OS; deterministic local HTTP fixture remote content; no real search charges, mock explicit. Navigate, back/forward, tabs, split focus/layout bounds, dialogs, stale responses, permissions, unsafe URLs, session isolation, export & deletion, restore. Tests must assert real native view bounds/state captured by safe test-only main hooks (absent production).
- Perf: docs/PERFORMANCE.md; report under reports/ using template. CI typecheck/lint/unit/component/contract/build; OS-dependent tests on suitable runner. User pilot separately. Core unit coverage >=80% target (report line/branch; test quality, not fake exclusions). Session >=99% crash-free target in observed sessions; record denominator, avoid claim from insufficient sample.
## Traceability
| Requirements | Minimum verification | Phase |
|---|---|---|
| FR01–02, UC01 | successful/cancel/empty/error/cache/fallback + grouping fixture; producer group rules | P04 |
| FR03–04 | 50 node trace; pos restore; click results <100ms; list parity | P05 |
| FR05–07, UC02–03 | double/keyboard derive parent IDs; breadcrumb; native split and separate tab histories | P06 |
| FR08, UC04 | save/tag/reopen coords; duplicate/conflict/error and reopen | P07 |
| FR09–10, UC05–06 | 1000 maps, missing parent/cycles, similarity display, timing | P08 |
| FR11–12, UC07 | masked key, provider/limit, privacy, 24h cache display, export/delete | P09 |
| NFR-SEC01–04 | runtime flags/sender/CSP checks, injection fixture, secrets, scan | P02/P10 |
| NFR-PERF01–03 | full target table and stress | P11 |
| NFR-ACC01–03 | axe, manual, 150%, focus, color/reduced motion | P02/P12 |
| NFR-USA01–02 | first search <2 minutes, n≥15 SUS ≥80 | P12 |
| GEO-01–05 (new) | no fake metrics, denied snapshot, score correctness, stale nav, export privacy | P13–14 |
## Pilot, baseline & SUS
Recruit >=15 volunteers, participation consent; use fictional queries, anonymized IDs; counterbalanced classic browser and Context Browser order, same task difficulty, stopwatch. Task: query -> node -> open 5 relevant resources; 15 min session tabs, first task no guide. Record completion, errors, help, time, tabs, qualitative feedback. Target 30% faster, 50% fewer average tabs; report sample and variability, no unsupported causal claim. With Muharrem: 30 TR/EN queries context quality ≥4/5 and cache hit ≥35%; verify fallback.
SUS standard 10 items: use validated Turkish version (source in pilot report); 1–5 Likert. Odd i score answer−1, even i score 5−answer, sum×2.5 /0–100; average >=80, not percent. No fabrication or filling missing items without agreed handling; document exclusions. Follow-up fix and retest critical UX. First-use ≤2 min no guide. Keep private data out of repo.
## Release gates
- Week 9 MVP: FR01–08 working real adapter, script gates, security boundary, no known critical blocker. Mock not enough.
- Week 14 v1: FR01–12, perf and NFR, core/CI/OS tests, pilot, one reviewer, docs. If target unmet, record blockers and owner; no release-ready assertion before approval/evidence. Keep SEO feature disabled pending independent approval.
- SEO extension: tests + P13/P14 audit; no rank or legal compliance claims. PII/secrets safety, deterministic evidence, clear scope, real adapter.
