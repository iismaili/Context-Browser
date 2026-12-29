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

R01 bir UI ekranı veya canlı arama motoru entegrasyonu değildi. R02, arayüzü bu oturum ve adaptör katmanına bağlar.

## R01 yerel doğrulama (25 Aralık 2026)

- TypeScript strict: başarılı.
- Vitest: 8 dosya, 64 test (41 mevcut + 23 yeni) başarılı.
- ESLint ve Prettier kontrolü: başarılı.
- Proje build ve ayrı renderer browser-platform bundle: başarılı.
- Canlı Electron UI ve gerçek preload entegrasyonu: henüz test edilmedi.
- GitHub push/merge: yapılmadı; kaynak ZIP üzerinden çalışıldı.

## R02 — Bağlam arama çalışma alanı (25 Aralık 2026)

- Kompakt arama paneli mevcut sekme ve adres çubuğunu korur; sekme bazlı sorgu taslağı, arama, iptal, tekrar deneme ve sonuç özeti sunar.
- `workspace-controller.ts` sekme yaşam döngüsünü R01 oturumlarıyla bağlar; arka plan yanıtları aktif sekmeyi değiştirmez.
- `workspace-view.ts` ve `styles/context.css` ortak, erişilebilir arama bileşenleri, grafik odaklı bağlam görünümü, kaynak listesi, açık/koyu tema ve dar ekran düzeni sağlar.
- Tam ekran sonuç düzeni bağımsız önizlemede kullanılabilir. Yerel, deterministik test verileri açıkça örnek olarak etiketlenir. Bu önizleme üretim renderer paketine gömülmez.
- Uygulama içindeki WebContentsView tüm içerik bölgesini kapladığı için arama paneli mevcut IPC'nin 240 piksel chrome sınırında tutulur. Tam sonuç yüzeyinin gerçek Electron penceresine entegrasyonu, main/preload ekip sözleşmesiyle ayrıca yapılmalıdır. Kaynak açma ve harita etkileşimleri R03 ile eklenmiştir; ayrıntılar aşağıda.

### Önizleme

```bash
npm run preview:build
```

`dist/preview/context-browser-graph-studio.html` dosyasını tarayıcıda açın. Ağ ve API anahtarı gerektirmez. Üç örnek sorgu, sekme geçişi, boş sonuçlar, iptal ve tekrar deneme durumları test edilebilir.

### R02 doğrulama

- Vitest: 9 dosya, 70 test (R01 dahil 29 yeni) başarılı.
- TypeScript, ESLint, Prettier, üretim build ve offline önizleme build: başarılı.
- Gerçek headless Chromium: açılış, arama, bağımsız sekme taslakları, boş sonuç, iptal, hata/tekrar deneme, sekme açma/kapatma, mobil boyut ve koyu tema kontrol edildi. Konsol veya sayfa hatası gözlenmedi.
- Renderer kompakt paneli: bulunmayan ve taklit edilen bridge ile test edildi; panel chrome sınırını aşmadan çalıştı.
- Gerçek Electron main/preload IPC ve native WebContentsView yerleşimi: henüz uçtan uca doğrulanmadı.

## R03 — Etkileşimli bağlam haritası (25 Aralık 2026)

- `map-model.ts`: yalnızca ortak sonuç kimlikleri ile doğrulanan gerçek ortak kaynak ilişkileri, Türkçe karakterleri de kapsayan bağlam ve kaynak metin filtreleri.
- `map-view.ts`: merkez sorgu, seçilebilir düğümler, çizgiler, düğüm ayrıntıları, kaynak sayısı ve kaynak filtreleme. Tab, ok tuşları, Home/End, Enter/Space ve Escape ile gezinme. Dar ekranda grafik korunur ve erişilebilir bağlam seçicisi eklenir.
- `workspace-controller.ts`: her sekme için bağımsız düğüm seçimi, filtreler ve en fazla 12 üst harita; `search.derive(mapId, nodeId)` üzerinden alt arama, doğru isteği yeniden deneme, iptal ve üst haritaya ağ çağrısı olmadan dönme.
- Kaynak açma yalnızca güncel haritadaki görünür kaynak kimliği ve yeniden doğrulanan HTTP(S) adresi ile mevcut `contextBrowser.tabs.create(url)` üzerinden yapılır. Renderer'da yeni IPC, genel ağ erişimi, uzak HTML veya `window.open` yoktur.
- Yerel tarayıcı kabuğunda (240 px chrome sınırı) düğüm ve kaynak seçicileri, alt arama ve güvenli yeni sekme açma kontrolleri bulunur. Tam görsel harita mevcut offline önizlemede ve yeniden kullanılabilir renderer bileşeninde hazırdır. Tam ekran native yerleşim ve canlı motor IPC'si ekip bağımlılığıdır.
- Önizleme, gerçek deterministik test motorunun üç kök sorgu ve iki alt arama seviyesini derleme sırasında hazırlar. Örnek URL'leri açmaz; dış ağ erişimi yoktur. Önizleme verileri üretim paketinde bulunmaz.
- Haritalar arası kalıcı çapraz bağlantılar ve sayfalama R04 kapsamındadır; bu aşamada yalnızca aynı haritadaki ortak kaynak ilişkileri çizilir.

### R03 doğrulama

```bash
npm run typecheck
npm test
npm run lint
npm run format:check
npm run build
npm run preview:build
```

- Vitest: 10 dosya, 81 test (11 R03, 40 renderer çalışmasında yeni, 41 önceden mevcut).
- Chromium: düğüm seçimi ve metin filtreleri, klavye, iki seviyeli alt arama, geri dönüş, iptal, sekme izolasyonu, kaynak açma simülasyonu, açık/koyu tema ve mobil düzen.
- Üretim renderer paneli: köprünün yokluğunda güvenli devre dışı durum, test köprüsü ile alt arama ve mevcut sekme oluşturma API'sine doğrulanmış URL aktarımı; chrome yüksekliği 240 px sınırını aşmaz.
- Gerçek Electron WebContentsView ve main/preload motor köprüsü henüz uçtan uca doğrulanmadı.


## R02/R03 tasarım revizyonu — Graph Studio (25 Aralık 2026)

Kullanıcı isteği doğrultusunda kart odaklı sonuç ekranı, bilgi grafiği yaklaşımından esinlenen özgün bir araştırma çalışma alanına dönüştürüldü.

- `network-model.ts`: merkezde arama sorgusu, çevresinde bağlam düğümleri ve bütün kaynakların ayrı noktalar olarak yer aldığı deterministik ağ. Birden fazla bağlamdaki kaynak aynı düğüm üzerinden gerçek üyelik bağlantılarını gösterir. Yeni bağımlılık yoktur.
- `network-view.ts`: SVG çizimi, bağlam ve kaynak seçimi, yakınlaştırma/uzaklaştırma, kaydırma, düğüm sürükleme, ortalama, düzen sıfırlama, klavye gezinmesi. Sürüklenen yerleşim geçici görsel durumdur; harita yeniden oluşturulduğunda deterministik düzene döner.
- `map-view.ts`: seçili düğüm ve kaynak bilgileri sağdaki inceleme paneline yansır; kaynak ve bağlam filtreleri, iki seviyeli önizleme keşfi ve mevcut güvenli kaynak açma yöntemi korunur.
- Varsayılan koyu grafit/indigo/turkuaz palet, açık tema düğmesi, dar ekranlarda duyarlı grafik alanı ve seçim kontrolü.
- 84 birim testi, TypeScript, lint, format ve üretim/önizleme derlemeleri başarılı.
- Gerçek ağ sonuçları için main/preload köprüsü ve tam ekran Electron yerleşimi bağımlılığı devam eder; offline HTML önizleme örnek verileri açıkça etiketler.


## R04 — Araştırma geçmişi ve motor ayarları (25 Aralık 2026)

- Graph Studio görünümünde Araştırma, Geçmiş ve Ayarlar sekmeleri. Mevcut grafik, filtre ve kaynak açma davranışı korunur.
- `workspace-controller.ts`: yalnızca doğrulanmış başarılı aramalar, en fazla 40 benzersiz harita; sekmeler arası oturum geçmişi, bilinen harita ve düğümü ağ çağrısı olmadan açma. Mevcut sekmenin keşif zinciri değiştirilen haritada yeniden başlar. Arama sürerken açma devre dışıdır. Geçmiş uygulama oturumunun belleğinde tutulur; SQLite veya localStorage kullanılmaz.
- `research-utilities.ts`: motorun opak cursor değerini kullanan 5 öğeli sayfalar, en fazla 40 sayfa; önceki sayfayı yerelden gösterme, tekrar yükleme, geç yanıtları yok sayma, imleç döngüsü koruması. Tanınmayan hedefler yalnızca kimlik olarak gösterilir; henüz kayıtlı harita getirme IPC'si olmadığından açılmaz.
- `research-panels.ts`: kullanıcı başlatmalı, tek seferde tek bağlantı testi; 6 izinli sağlayıcı, bağlantı/yapılandırma/gecikme/fallback ve test yanıtı kotası. Sağlayıcı anahtarı veya yeni endpoint tanımlanmadı. Ağ hataları R01 adaptöründe temizlenir.
- Önbellek paneli mevcut `CacheStatsSnapshot` tipini kullanır. Yalnızca önizlemede, derleme sırasında gerçek deterministik motordan alınan ölçüm gösterilir. Üretimde canlı istatistik veya temizleme kanalı uydurulmaz. Kota testi bağımsız, sürekli güncellenen sayaç değildir.
- Offline önizlemede "Jaguar otomobil" bağımsız örneği eklendi. Motorun gerçek çapraz bağlantı sonuçları önceden hesaplanır ve yalnızca oturumda açılmış haritalara filtrelenerek sayfalanır; bağlantı testi yanıtları ve cache ölçümü örnektir, gerçek ağ trafiği yoktur.
- Gerçek native Electron yüzeyi, SQLite ve yetkilendirilmiş main/preload IPC bağlantıları ekip bağımlılığıdır. Kompakt görünüm mevcut 240 px chrome sınırını koruyacak biçimde kaydırılabilir.

### R04 kontrol listesi

- Model ve sınır testleri: sayfalama, cursor döngüsü, güncelliğini yitirmiş yanıt, çift tıklama, bozuk mesaj, hata, geçmiş sınırı, harita geri yükleme ve sağlayıcı/kota/cache doğrulaması.
- TypeScript, Vitest (11 dosya, 95 test), ESLint, Prettier, üretim build ve çevrimdışı önizleme başarılı.
- Chromium: gerçek deterministik çapraz bağlantı sayfaları, önceki/sonraki, kavramı açma, sağlayıcı test durumu, kota/cache örneği, koyu/açık tema ve 320/390 px duyarlı düzen; R03 regresyon kontrolleri ve güvenli kompakt renderer testleri başarılı. Konsol/sayfa hatası yok.
- Tam Electron/SQLite uçtan uca test ve canlı GitHub aktarımı bu yerel çalışmada yapılmadı.


## R05 — Güvenlik, optimizasyon ve teslim hazırlığı (25 Aralık 2026)

- R01 adaptörü doğrulanmış DTO alanlarını yeni nesnelere kopyalar; bilinmeyen alanlar ve kullanılmayan yerleşim/ad/etiket metadata'sı renderer belleğine taşınmaz. Arama kök/alt harita kapsamı, kontrol karakterleri, URL ve bozuk yanıtlar tekrar denetlenir.
- Renderer süre sınırları: arama/alt arama 60 sn, iptal 10 sn, geçmiş 15 sn, bağlantı testi 20 sn. Timeout asıl motor çalışmasını doğrudan durdurmaz; arama oturumu kendi watchdog timeout'unda aynı requestId+tabId ile en iyi çaba iptalini ister. Diğer arayüzler timeout sonucuyla kilitten çıkar; geç yanıt UI'ya yansımaz. Yeni IPC kanalı eklenmedi.
- Grafik sürüklemede yalnızca taşınan düğüm ve bağlantılı çizgilerin ilgili uçları yazılır. Filtrede boş sorgu hızlı yol ve ham metin değişimine duyarlı WeakMap normalizasyonu; sınır dışı/NaN koordinat koruması; gizli grafik düğümleri a11y ağacından çıkarılır.
- Gerçek Electron 45.8.2 testinde kapanış SIGTRAP hatası yeniden üretildi. Aşama 1 native yaşam döngüsüne sınırlı, sözleşmeyi değiştirmeyen düzeltme: WebContentsView'lar native parent yok edilmeden önce ayrılır ve kapatılır; IPC handler'lar pencere kapandıktan sonra temizlenir; dispose sonrası layout reddedilir; ResizeObserver kapanırken ayrılır. Tekrar testinde uygulama ve view kapanışı başarılı.
- `npm run release:check` otomatik kalite kapısı, `npm run build:release` minify/sourcemap'siz paket, `npm run verify:release` CSP ve boyut/demoların ayrılığı kontrolü. `npm run test:electron` gerçek yerel IPC + WebContentsView testini izole profil ve loopback fixture ile yapar. Sandbox/devre dışı bırakma bayrağı kullanılmaz.
- Ayrıntılı ölçüm ve kalan ekip bağımlılıkları: [HANDOFF.md](HANDOFF.md).

## R06 — Native entegrasyon (25 Aralık 2026)

R05 GitHub PR #3 ile birleştirildi. Sonraki yerel çalışma, mevcut motoru gerçek Electron IPC, tam ekran Graph Studio, SQLite geçmişi ve cache metrikleriyle birleştirir. Kurulum, yapılandırma, doğrulama ve ekip inceleme sınırları: [R06 entegrasyon notu](R06-INTEGRATION.md).

## R08 — Birleşik tarayıcı araç çubuğu (25 Aralık 2026)

R07 grafik öncelikli ekranı korunarak adres/sorgu alanı sekmelerin altındaki tek gezinme şeridine taşındı. Araştırma, görünüm, geçmiş ve sağlayıcı ayarları ayrı kontrol merkezinde düzenlendi. Ayrıntılar: [R08 teslim ve güvenlik notu](R08-UNIFIED-TOOLBAR.md).

## R09 — Canlı sağlayıcı kabul hazırlığı (25 Aralık 2026)

R08 PR #5 ile feature dalına aktarıldı. Canlı sağlayıcı kabulü için ayrı, opt-in native test komutu ve tek istek doğrulayan loopback fixture eklendi. Veri/anahtar sınırları, komutlar ve kalan kapılar: [R09 kabul notu](R09-PROVIDER-ACCEPTANCE.md).

## R11/R12 — Canlı arama ve yerel başlatma

Kullanıcı kendi Docker/SearXNG kurulumuyla gerçek grafik sonuçlarını gördüğünü
bildirdi. R12, yerel HTTP kontrolü, ortam değişkeni gerektirmeyen başlatma ve
ayrı native canlı kabul komutlarını ekler. Mevcut arayüz ve arama sözleşmesi
değişmez. Ayrıntı: [R12 yerel başlatma](R12-LOCAL-LAUNCH.md).

## R13 — Arama kalitesi ve bağlamsal bağlantılar

R12 PR #9 ile geliştirme dalına aktarıldı. R13; yerel sorgu-sözcük sıralaması,
temkinli kaynak kimliği ve TF-IDF ortak kaynak köprülerini geliştirir.
Arayüz, IPC ve SQLite şeması değişmez. Test yöntemi, kabul adımları ve
sınırlar: [R13 arama kalite notu](R13-SEARCH-QUALITY.md).
