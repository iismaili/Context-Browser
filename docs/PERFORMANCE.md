# Performans bütçeleri ve ölçüm protokolü
Belge hedefleri ile öneri ayrıdır; üretim derlemesinde ortak donanımda doğrula. Performans ölçülene kadar hedef, başarı değildir.
| Ölçüt | Hedef | Sorumlu | Ölçüm |
|---|---|---|---|
| 50 düğüm pan/drag | ≥60 FPS (60Hz referans) | Yusuf | 3x 10s DevTools trace; actual FPS ve p95 frame duration, dropped frames |
| node select → panel paint | <100 ms | Yusuf | performance.mark + next paint; 30 select p50/p95 |
| Saved map open | <200 ms | ortak | IPC + ekran paint, 1000 maps seeded; 30 samples |
| history map re-open | FR-09 <300 ms; daha sıkı ortak NFR hedefi <200 ms | ortak | tree select to paint |
| cached query to graph | <400 ms | ortak | 30 repeat, cache hit |
| live query + LLM | ortalama <3.5 s | ortak | 30 controlled queries/network/provider, p95 de rapor |
| TF-IDF fallback | <1 s | ortak | local fallback + graph |
| one map + one active tab | ≤450 MB | ortak | app process tree (renderer/main/GPU/utility) consistent memory metric; page fixed |
| background tabs | 30 dk inactive suspension (core) | İsmail | simulated clock, restore UX |
| startup usable | öneri ≤2.5 s cold; ölçüm baseline ile revize | ortak | cold launch to interactive; 10 runs |
| renderer JS gzip | öneri initial ≤350 KiB, graph/SEO lazy chunk; baseline/exception | Yusuf | bundle report, raw + gzip |
| SEO snapshot → display | öneri ≤500 ms local analysis on bounded fixture; core collection time separate | ortak | 30 samples, network none |
## Protokol
1. Windows hedef makine + en az 1 diğer platform, CPU/GPU/RAM/OS/refresh/scale, Electron/version, Git SHA, production/packaged, power mode ve data fixture kaydet. Arka plan süreçlerini sabit tut.
2. 5 warmup, 30 örnek (FPS için 3 trace, startup için 10 cold); p50/p95/max/mean ayrı. Hedef olmayan ölçümü gizleme. Panel kalıcılığı: screenshot veya trace path, test report.
3. Fixture set: 20 sonuç ve 5/8 node; 50 graph nodes, 100/500 stress; 1000 history, 100 tags; 1/5/20 tabs, local deterministic page; 20 switch/open/close cycles. Bellek baseline ile settled + GPU dahil ölç; attach/detach sonrası monotonic leak ve >%10 artış araştır (öneri gate).
4. CPU profile long task >50 ms; performans işaretleri PII içermiyor. JS bundle analiz & open/close counters; React Profiler sadece teşhis, dev timings release değil.
## Optimize etme sırası
Ölç -> hotspot -> en küçük çözüm -> yeniden ölç. Graph incremental update, cy.batch, selector/diff, stable ids, virtualization; expensive layout worker gerektiğinde; no full tree render. Panels lazy, tab inactive graph layout durur; paused/disposed WebContentsView core onayı. Resize rAF throttle ve final flush. Search explicit submit/abort, duplicate dedupe, no per-keystroke costly request. Avoid huge hidden mounts, inline large images, dev tools shipped. Async IPC, timeouts. SEO limit + lazy import, no polling. Breakpoint, zoom, accessibility performans uğruna kaldırılmaz.
## Başarısızlık
Hedef miss: ölçüm ve iki alternatif; ekip issue + owner. Güvenlik veya kritik hedef karşılanmadan release kapısı kapanmaz; açıkça onaylanmış kapsam değişikliği yeni belgede ve kullanıcıya açıklama gerektirir.
