# Renderer — çalışma başlangıcı

- **Sorumlu:** Yusuf Emin Kavak
- **Hedef dal:** `feat/renderer-context-ui`
- **Temel kaynak:** `ca2527dff7469cfc48629c5ef50c201cd6082997`
- **Girdi:** Aşama 2 devir notu ve `src/shared/context-contracts.ts`.

## İlk iş paketi: R01 — Renderer sözleşme adaptörü

- `src/renderer/src/context/context-client.ts`: dar ve tipli arayüz, istek doğrulama, güvenli hata dönüşümü, yanıt denetimi.
- `src/renderer/src/context/search-session.ts`: sekme başına arama/alt arama durum makinesi, iptal, dispose ve gecikmiş yanıt kontrolü.
- `tests/renderer-context.test.ts`: deterministik motor kullanarak renderer tarafındaki sözleşme senaryoları. Gerçek API isteği veya ücretli model yok.

## Güvenlik ve ekip sınırları

Bu paket renderer tarafıyla sınırlıdır. Mevcut tarayıcı sekmeleri, main, preload, SQLite ve motor davranışı değişmez. Renderer'a Node, generic IPC veya ağ erişimi açılmaz. Üretim köprüsü eksik olduğunda `UNAVAILABLE` döndürülür; demo sonuçları gerçek sonuç gibi kullanılmaz. Sağlayıcı hata metinleri UI'ya taşınmaz. Sonraki UI bileşenleri sonuçları metin olarak oluşturmalı ve kaynak açma işlemini mevcut güvenli `tabs.navigate/create` işlevlerine devretmelidir.

`ContextRendererBridge` arayüzündeki `search.run/derive/cancel`, `history.crossLinks` ve `settings.testConnection` isimleri devir notundan alınmıştır; henüz gerçek IPC kanalları değildir. Main/preload iş akışı bu arayüzü doğrulayıp bağlamalıdır. Cache temizleme, cache istatistikleri ve kota erişimi için yeni IPC kanal isimleri uydurulmamıştır.

Aşama 1'e ait kök AGENTS.md ve README.md güncellenmeden kalmıştır; dal kapsamındaki renderer çalışması kullanıcı tarafından açıkça onaylanmıştır. Ekipçe güncel faz kapsamı ve eksik olan `docs/IPC_CONTRACTS.md` doğrulanmalıdır.

## Doğrulama

```bash
npm ci
npm run typecheck
npm test
npm run lint
npm run format:check
npm run build
```

İlk paket bir UI ekranı veya canlı arama motoru entegrasyonu değildir. Sıradaki adım, renderer arayüzünün bu oturum ve adaptör katmanına bağlanmasıdır.

## R01 yerel doğrulama (25 Aralık 2026)

- TypeScript strict: başarılı.
- Vitest: 8 dosya, 64 test (41 mevcut + 23 yeni) başarılı.
- ESLint ve Prettier kontrolü: başarılı.
- Proje build ve ayrı renderer browser-platform bundle: başarılı.
- Canlı Electron UI ve gerçek preload entegrasyonu: henüz test edilmedi.
- GitHub push/merge: yapılmadı; kaynak ZIP üzerinden çalışıldı.
