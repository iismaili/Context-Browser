# IPC sözleşmesi — ekip onayına sunulacak taslak v1
Bu dosya implementasyon değil. İsmail main/preload ve güvenlik sahibi; Muharrem arama/cluster veri sahibi; Yusuf renderer adapter/UX. Mevcut sözleşme varsa gerçeği esas al, farkları ADR ile onaylat. Sender doğrulamaları main, UI validasyonunu yetki denetimi sanma.

## Ortak DTO prensipleri
```ts
type Id = string; // signed/DB IDs boundary conversion agreed with core
type Failure = { code: 'INVALID_INPUT'|'OFFLINE'|'TIMEOUT'|'RATE_LIMIT'|
  'PROVIDER_AUTH'|'NOT_FOUND'|'CONFLICT'|'DENIED'|'CANCELLED'|
  'UNAVAILABLE'|'INTERNAL'; retryable: boolean; traceId: string };
type Outcome<T> = { ok: true; data: T } | { ok: false; error: Failure };
type Point = { x: number; y: number };
type Source = { id: Id; title: string; url: string; snippet: string };
type MapNode = { id: Id; label: string; description: string;
  subquery: string; resultIds: Id[]; position?: Point };
type ContextMap = { id: Id; query: string; parentMapId?: Id;
  parentNodeId?: Id; nodes: MapNode[]; results: Source[];
  revision: number; createdAt: string; mode: 'llm'|'ollama'|'tfidf';
  cached: boolean; name?: string; tags?: string[] };
type TabState = { tabId: Id; navId: Id; url: string; title: string;
  loading: boolean; canGoBack: boolean; canGoForward: boolean };
type Request = { requestId: Id; tabId: Id };
```
Tarih ISO UTC; ID DB integer ise main converter, renderer string ID; unknown -> schema safeParse. Sayısal koordinat finite, sınır kontrolü. Arama metni 1–500 karakter, etiket 1–40, isim 1–120, snippet max 2k, toplam IPC payload limitleri ekipçe ölçümle finalize. 20 sonuç, 5–8 bağlam normal başarı; daha az sonuç durumunda duplicate üretme. Sadece JSON/structured-clone plain DTO; DOM, Node handle, listener, SQL, hata stack, API key yok. Producer doğrular, consumer defensive ve Türkçe message map. Hata metninde query/key/URL credential yok.
## Metot matrisi — window.contextBrowser (öneri)
| Metot | Input → Outcome | Sorumlu | Faz |
|---|---|---|---|
| search.run | Request + query → ContextMap | Muharrem + İsmail | P04 |
| search.derive | Request + mapId + nodeId → ContextMap | Muharrem + İsmail | P06 |
| search.cancel | requestId + tabId → ack | ortak | P04 |
| maps.get | mapId → ContextMap | İsmail | P07 |
| maps.save | mapId + name + tags + revision → saved map | İsmail | P07 |
| maps.savePositions | mapId + positions[] + revision → revision | İsmail | P05 |
| maps.listSaved | cursor + limit + filters → page + cursor | İsmail | P08 |
| history.listRoots/listChildren | parentId? + cursor + limit → tree row page | İsmail | P08 |
| history.crossLinks | mapId + cursor → {targetMapId,targetNodeId,similarity}[] | Muharrem + İsmail | P08 |
| browser.createTab/closeTab/activateTab | request/tabId → tab state/ack | İsmail | P03 |
| browser.navigate | tabId + validated http(s) URL → TabState | İsmail | P06 |
| browser.back/forward/reload/home/stop | tabId → TabState | İsmail | P06 |
| browser.setViewport | tabId + viewport revision + rect + visible → ack | İsmail | P06 |
| browser.onState | listener(TabState) → unsubscribe | İsmail | P06 |
| settings.get | none → public settings + boolean keyConfigured | İsmail | P09 |
| settings.patch | validated preferences, version → public settings | İsmail | P09 |
| settings.setKey/removeKey | providerId + secret (set only) → configured boolean | İsmail | P09 |
| settings.testConnection | providerId → status, latency, fallback support | Muharrem + İsmail | P09 |
| data.exportMaps | confirmation context → completed/cancelled + counts | İsmail | P09 |
| data.deleteLocal | explicit scope, operation token → completed/cancelled + counts | İsmail | P09 |
| seo.snapshot | tabId + navId + explicit public confirmation → bounded evidence | İsmail (scope extension) | P13 |
| seo.export | validated report, chosen format → completed/cancelled | İsmail (extension) | P14 |

Not: Yukarıdaki method adları channel adları değildir; preload her sabit metodu ayrı expose eder. Generic invoke/send/on, raw ipcRenderer/event veya arbitrary URL fetch expose edilmez.
- Search run/derive: tab and req scope; main owner validation, timeout. UI stale responses drop; cancellation idempotent. Persist status main'den. ResultId unique, node resultIds exist and grouping policy documented.
- savePositions ve save: revision conflict -> reload/merge confirmed; key/value mutable patch allowlist. Transaction + durable success ack. Export/delete native dialog, renderer path vermez; cancel başarısızlık sayılmaz; complete olmadan UI başarı göstermez.
- Events: onState callback yalnız sanitize DTO, unsubscribe idempotent, duplicate subscribe engelle; navId her commit değişir. viewport rectangle content DIP, main window bounds clamp, active tab ve monotonic layout revision; native z-order, visibility, focus main sahibi.
- Settings secret form ephemeral; submit sonrası clear, key mevcut mu bilgisi dışında geri dönmez; safeStorage unavailable/weak backend halinde açık metin fallback yok. Test connection explicit, maliyet/used quota göster.
- P00: tüm metotların gerçek params/result/error/events/sürüm ve owner imzasını eşleştir. P02 contract testler; P06 iki renderer + malicious sender rejection, IPC race/cancel. Yeni producer/değişikliklerde consumer mock ve real contract testleri birlikte.
