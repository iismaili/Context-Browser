# Context Browser — Graph Studio / R01–R05 ekip devir notu

**Tarih:** 25 Aralık 2026
**Sorumlu:** Yusuf Emin Kavak (renderer)
**Dal:** `feat/renderer-context-ui`
**Orijinal kaynak:** `ca2527dff7469cfc48629c5ef50c201cd6082997`
**Teslim durumu:** Yerel, kaynak temelli geliştirme; uzak dal ve PR henüz doğrulanmadı.

## Teslim edilen iş

| Paket | İçerik |
| --- | --- |
| R01 | Tipli bridge adaptörü; istek/yanıt sınırları, sekmeye özel arama oturumu ve iptal |
| R02/R03 | Onaylanan Graph Studio koyu/açık tema; etkileşimli sorgu, bağlam ve kaynak ağı; filtre, sürükleme, yakınlaştırma ve alt arama |
| R04 | Oturum geçmişi (40 harita), çapraz bağlantı sayfalama, sağlayıcı bağlantı testi, test yanıtındaki kota; önbellek paneli |
| R05 | Sınırlı DTO projeksiyonu, istek watchdog'ları, çizim optimizasyonu, güvenli native kapanış, release kalite kapısı ve regresyon testleri |

## R05 doğrulama sonuçları

| Kontrol | Sonuç |
| --- | --- |
| TypeScript strict, Vitest | 12 dosya, 106/106 test |
| ESLint, Prettier | Başarılı |
| Temiz kaynak kopyası | Lockfile ile çevrimdışı `npm ci --ignore-scripts`, typecheck, 106 test, release build ve release doğrulama başarılı. Gerçek Electron kurulumu/QA ayrı yapıldı. |
| Minified üretim renderer JS | 63.260 byte (160 KiB bütçe) |
| İki üretim CSS dosyası toplamı | 39.919 byte (100 KiB bütçe) |
| Release doğrulayıcısı | Katı CSP, source map ve demo fixture yok; riskli sink için koruma taraması |
| npm audit (25.12.2026, lockfile) | 0 bildirilen açık; 192 bağımlılık (npm raporundaki toplam) |
| Gerçek Electron 45.8.2 | Sandbox açık, contextIsolation ve nodeIntegration ayarları doğrulandı. Yerel test sayfasıyla gerçek preload IPC, URL/height reddi, geri/ileri, sekme açma/kapatma, dock bounds, native view ve uygulama kapanışı başarılı. |
| Chromium R01–R04 regresyonu | Grafik, kaynak açma simülasyonu, filtre/klavye, iki düzey alt arama/iptal, sekme izolasyonu, çapraz bağlantı sayfaları, sağlayıcı/kota, açık/koyu, mobil ve mock/yok bridge durumları; konsol/sayfa hatası yok. |
| Chromium güvenlik | HTML/JS biçimindeki test içeriği metin olarak kaldı; enjekte DOM, kod çalıştırma ve HTTP isteği görülmedi. |
| Chromium erişilebilirlik | Klavye ve filtre kontrolleri, gizlenen düğümlerin a11y ve tab sırasından çıkarılması; dört örnek renk çifti koyu/açık temada 4,5:1 üstünde. Tam WCAG sertifikasyonu değildir. |

### Ölçülen grafik optimizasyonu

Aynı tarayıcı ortamında ve Jaguar örnek haritasında (27 düğüm / 26 çizgi), aynı tek pointer move için SVG `transform,x1,x2,y1,y2` öznitelik mutasyonları MutationObserver ile sayıldı:

| Ölçüm | R04 | R05 |
| --- | ---: | ---: |
| Düğüm konumu yazımı | 27 | 1 |
| Çizgi koordinatı yazımı | 104 | 10 |
| Toplam | 131 | 11 |

%91,6 daha az SVG öznitelik yazımı. Bu bir mikro ölçümdür; FPS, toplam uygulama gecikmesi veya tüm sistem performansı iddiası değildir. Grafik görünümü değişmedi. Filtre normalizasyonu WeakMap ile tutulur ve ham metin değişince güncellenir.

### Kapanış düzeltmesi

Native smoke testinde pencere kapanırken var olan WebContentsView'ların geç sökülmesiyle SIGTRAP gözlendi. `src/main/window.ts`, `electron-tab-adapter.ts` ve `tab-manager.ts` dosyalarındaki sınırlı yaşam döngüsü düzeltmesi ile view'lar parent yok edilmeden kaldırılır; son IPC çağrıları disposed yönetici tarafından reddedilir; handler'lar pencere kapandığında kaldırılır. Renderer ResizeObserver ve layout istek hataları kapanışta temizlenir. Mevcut IPC kanalları, DTO'lar, izinler, sandbox ve navigasyon politikası değiştirilmedi. Main/preload ekip incelemesinde bu küçük değişiklik özellikle kontrol edilmelidir.

Native QA yalnız yerel HTTP fixture ve gerçek Aşama 1 shell kullanır; Linux headless ortamında DBus/udev izin uyarıları görülmüş, son test çıkış kodu 0 olmuştur. Windows/macOS doğrulaması ve imzalı dağıtım bu teslimin parçası değildir.

## Kurulum ve tekrarlanabilir doğrulama

Node sürümü package.json'daki engine şartını karşılamalıdır. Electron yüklemesi için ilk `npm ci` sırasında ağ gerekebilir.

```bash
npm ci
npm run release:check
npm run test:electron
npm run preview:build
npm audit
```

Linux başsız test ortamı için (destekleyen Electron/Ozone ortamı):

```bash
CONTEXT_BROWSER_QA_HEADLESS=1 npm run test:electron
```

Normal Windows/macOS masaüstünde headless değişkeni gerekmez. Test geçici kullanıcı profili ve yerel HTTP sunucusu kullanır, gerçek kullanıcı verilerini veya dış sağlayıcıları kullanmaz. Test entry geçicidir; üretim paketi içinde kalmaz. Sandbox gevşetilerek test geçerli sayılmaz.

`dist/preview/context-browser-graph-studio.html` dosyasını tarayıcıda açın. Jaguar ve Jaguar otomobil sorgularını sırayla çalıştırarak Geçmiş ekranında çapraz bağlantı sayfası, sonraki/önceki sayfa ve Kavramı aç işlemlerini test edin. Ayarlar ekranında Brave ve Ollama durumlarını sınayın. Koyu/açık tema, mobil 320/390 px genişlik, kaynak açma simülasyonu ve grafik sürükleme/klavye etkileşimini kontrol edin. Önizleme tamamen deterministik örnek motor verisidir; gerçek sağlayıcı çağrısı veya canlı kota/cache yoktur.

## Kalan ekip işleri / merge kapıları

- Main/preload: `search.run/derive/cancel`, `history.crossLinks`, `settings.testConnection` gerçek IPC yöntemlerini ekip sözleşmesine göre bağla ve sender/argument guard'ları uygula.
- Native WebContentsView yerleşimi: grafik tam ekran yüzeyini bağla; mevcut gerçek shell 240 px kompakt panelde çalışır. Tam grafik ayrı offline önizlemede test edildi.
- SQLite: kalıcı geçmiş, bilinen olmayan hedef haritayı güvenli ID ile getirme, cache/kota istatistik ve temizleme için üzerinde anlaşılmış yetkili kanallar. Renderer oturum geçmişi kalıcı değildir.
- Sağlayıcı yapılandırması ve kullanıcı onayı, gerçek motor/SQLite uçtan uca testi, platform dağıtım ve kod imzalama ayrıca doğrulanmalıdır.
- Paylaşılan depodaki güncel dalları ve ekip sözleşmesini karşılaştır. Çakışmaları birlikte çöz; kaynak patch yalnız orijinal base için doğrulanır. Force push ve main'e otomatik merge yapılmaz. Feature dalı üzerinde PR/ekip incelemesi bekleniyor.

R05 yerel güvenlik kontrolleri bir garanti veya eksiksiz sızma testi anlamına gelmez. Canlı motor entegrasyonu tamamlanmadan ürünün tüm özelliklerinin üretime hazır olduğu iddia edilmemelidir.
