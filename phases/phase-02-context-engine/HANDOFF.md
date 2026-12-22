# Bağlam Motoru & Arama Katmanı — Ortaklara Devir Notu (Muharrem Ünal)

**Sorumlu:** Muharrem Ünal  
**Branch:** `feat/search-context-engine`  
**Kapsam:** Arama sağlayıcıları (`Brave`, `SearXNG`, `SerpApi`), AI/LLM & yerel bağlam kümeleme (`Cloud LLM` → `Ollama` → `TF-IDF` çevrimdışı fallback), 24 saatlik önbellek ve günlük kota yönetimi, haritalar arası benzerlik (`history.crossLinks`, `≥ 0.75`), bağlantı testi (`settings.testConnection`) ve sıfır maliyetli deterministik test adaptörü.

## Teslim Edilen Modüller

- `src/shared/context-contracts.ts`:
  - Ekip IPC sözleşme taslağıyla (`docs/IPC_CONTRACTS.md`) birebir uyumlu `Outcome<T>`, `Failure`, `ContextMap`, `MapNode`, `Source`, `CrossLink`, `ConnectionTestResult`, `QuotaSnapshot`, `CacheStatsSnapshot` DTO tipleri.
  - Sınır doğrulayıcıları (`validateSearchRunRequest`, `validateSearchDeriveRequest`, `validateSearchCancelRequest`, `validateCrossLinksRequest`, `validateTestConnectionRequest`) ve üretici bütünlük denetimi (`validateContextMapIntegrity`).
- `src/main/context-engine/search-providers.ts`:
  - `BraveSearchProvider`, `SearxngSearchProvider`, `SerpApiSearchProvider` ve sıralı yedekleme destekli `SearchProviderChain`.
  - Maksimum 20 tekil HTTP(S) sonuç normalizasyonu, zaman aşımı ve `AbortSignal` iptal desteği.
- `src/main/context-engine/clustering.ts`:
  - **Bulut LLM (`CloudLlmClusterer`):** Gizlilik sınırına uygun olarak yalnızca `query` + sınırlandırılmış 20 `{ id, title, snippet }` gönderir (URL kimlik bilgisi, çerez veya yerel durum gönderilmez; açık kullanıcı onayı `isConsentGranted()` zorunludur).
  - **Yerel Model (`OllamaClusterer`):** Yerel Ollama `/api/chat` JSON kümeleme adaptörü.
  - **Çevrimdışı Fallback (`TfIdfContextClusterer`):** `< 5 ms` içinde çalışan Türkçe/İngilizce stop-word destekli TF-IDF + Furthest-First Medoid kümeleyici (`≥ 5` sonuçta `5–8` bağlam düğümü, az sonuçta uydurma düğüm üretmeden bozulmasız kümeleme, %100 `resultIds` kapsaması).
- `src/main/context-engine/cache-quota.ts`:
  - 24 saatlik LRU `QueryCache` (`hitRate` metriği dahil) ve UTC gün bazlı `DailyQuotaTracker`.
- `src/main/context-engine/similarity.ts`:
  - `CrossLinkSimilarityEngine`: Doğrudan ağaç ebeveyn/çocuk haritaları hariç tutarak haritalar arası `similarity >= 0.75` çapraz bağlantıları hesaplar ve imleçli (`cursor`) sayfalama sunar.
- `src/main/context-engine/engine.ts`:
  - `ContextEngine`: `run`, `derive`, `cancel`, `crossLinks`, `testConnection`, `getCacheStats`, `clearCache`, `getQuotaStatus` orkestratörü.
- `src/main/context-engine/test-adapter.ts`:
  - `createDeterministicTestEngine()`: Çok anlamlı `"Jaguar"` (20 kaynak / 6 farklı bağlam) fixture'ı, hata/iptal tetikleyicileri ve ağ gerektirmeyen sözleşme test adaptörü.

## Ortaklarla Entegrasyon Noktaları

1. **İsmail (`main/preload` & SQLite):**
   - `src/main/ipc/handlers.ts` içinde `ContextEngine` örneklenip `search.run`, `search.derive`, `search.cancel`, `history.crossLinks` ve `settings.testConnection` kanallarına bağlanabilir.
   - SQLite katmanı hazır olduğunda `ContextEngineOptions` içindeki `resolveStoredMap` ve `listStoredMaps` kancaları doğrudan SQLite sorgularına bağlanabilir.
2. **Yusuf (`renderer` & Sözleşme Testleri):**
   - `src/shared/context-contracts.ts` tipleri doğrudan renderer adaptöründe kullanılabilir.
   - P02/P04/P06/P08/P09/P12 testlerinde `createDeterministicTestEngine()` ile gerçek API maliyeti olmadan tüm senaryolar (`Jaguar`, boş/tekil sonuç, `RATE_LIMIT`, `PROVIDER_AUTH`, `TIMEOUT`, `OFFLINE`, `cancel`, `≥ %35` cache hit) doğrulanabilir.
