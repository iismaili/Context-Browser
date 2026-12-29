# R12 — SearXNG ile yerel başlatma ve kabul

## Başlangıç

R10 kullanıcı onayıyla PR #8 (`eef6de1f7e4e2d93ef5983ac4588f697448dca83`)
üzerinden `feat/renderer-context-ui` dalına birleştirildi; ana dal
değişmedi. GitHub R10 ZIP kaynağı yerelde 95/95 dosyada birebir doğrulandı.

R11: Kullanıcı Docker Desktop üzerinde SearXNG ekranının açıldığını ve
Context Browser grafiğinde gerçek arama sonuçlarının göründüğünü bildirdi.
Bu manuel ürün kontrolüdür. R09 native kabul komutunun çıktısı, cache hit,
SQLite kalıcılığı, Docker digest ve port çıktıları henüz bağımsız olarak
incelenmedi.

## Değişiklik ve sınır

Yeni bağımlılık, IPC kanalı, arama algoritması veya grafik tasarımı yok.
R12, çalışan R10 kurulumunu kullanmayı kolaylaştırır:

- `npm run check:searxng`: tam olarak bir HTTP GET / isteği, yalnız
  127.0.0.1:8080. Arama sorgusu, kimlik bilgisi veya üçüncü taraf isteği
  göndermez; proxy agent ve redirect kullanılmaz. 3 saniye süre sınırı;
  response body okunmaz ve kaydedilmez. Başarı yalnız HTTP erişimini gösterir,
  SearXNG kimliğini, JSON aramayı veya sonuç kalitesini kanıtlamaz.
- `npm run start:searxng`: erişim kontrolünü yapar, production build
  alır, Electron'u başlatır. Kullanıcı sorgu yazana kadar R09 test sorgusu
  gönderilmez. Normal sayfa gezinmeleri mevcut tarayıcı davranışına tabidir.
- `npm run test:searxng`: erişim kontrolü, production build ve mevcut R09
  tek sağlayıcılı native kabul komutu. Açıkça seçildiğinde sabit, kişisel
  olmayan sorgu SearXNG'ye gönderilir; SearXNG etkin harici arama motorlarını
  kullanabilir. Normal uygulama açılışı bu testi otomatik çalıştırmaz.
- `npm run test:local-setup`: R10 ve R12 Node testleri; Docker, Electron
  veya gerçek arama sağlayıcılarına ihtiyaç duymaz. Release:check zincirine
  dahil edilir.

HTTP erişimi yoksa başlangıç/test exit 2 ile durur. Build veya Electron/native
kabul hatası başarıya çevrilmez. Hassas ayrıntı içermeyen genel mesajlar
yanında mevcut build ve native test kendi çıktısını üretir.

Child process ortamında yalnız sabit loopback SearXNG yapılandırılır,
Brave ve SerpApi anahtarları büyük/küçük harf varyantlarıyla çıkarılır.
Ana terminal ortamı, işletim sistemi değişkenleri, Docker konfigürasyonu,
secret ve Git kayıtları değiştirilmez. Başlatma komutu başka port veya
harici sunuculara uygun değildir; özel sağlayıcı ayarı için mevcut normal
başlatma yöntemi değişmedi.

## Windows PowerShell — kullanıcı doğrulaması

Gereksinimler: R10 Docker kurulumu korunmuş, 127.0.0.1:8080 port eşlemesi
doğrulanmış, Node.js >=22.12.0 ve proje bağımlılıkları kurulmuş olmalı.
R12 dosyaları alındıktan sonra, proje klasöründe:

```powershell
npm ci
npm run test:local-setup
npm run check:searxng
```

Uygulamayı açmadan önce Docker Desktop'ta mevcut konteyneri çalıştır.
Gerekirse:

```powershell
docker start context-browser-searxng
docker port context-browser-searxng
```

Beklenen port 127.0.0.1:8080. İlk test (harici sorgu gönderir):

```powershell
npm run test:searxng
```

Beklenen kabul satırı: `R09_PROVIDER_ACCEPTANCE_PASS`; sonuç sayısı,
cacheHit ve historyReopened değerleri denetlenir. Bunlar terminalde
görülmeden otomatik canlı kabul tamamlanmış sayılmaz.

Sonraki günlük açılışlarda yalnız:

```powershell
npm run start:searxng
```

SearXNG çalışmıyorsa önce Docker Desktop'ı ve konteyneri kontrol et.
Başka porta bağlanma, public SearXNG'ye otomatik fallback yapma veya
secret dosyasını paylaşma. Sorun halinde R12/R09 hata satırını ilet.

## Yerel doğrulama

- R10 3/3 + R12 10/10 Node testi geçti.
- Gerçek loopback fixture ile GET /, 2xx, 302, 503 ve bağlantı hata yolları;
  redirect izlenmedi; yanıt vermeyen HTTP sunucusunda 3 saniye sınırı.
- Salt test doubles ile child command ve env izolasyonu, build başarısızlığı,
  acceptance hata kodu, bilinmeyen komut ve hizmet yokluğu sınırları.
- Yerel testler gerçek Windows Electron başlatması veya gerçek SearXNG
  kabul testi değildir. Bu çalışma ortamında Docker ve npm bağımlılık
  önbelleği yok (`npm ci --offline --no-audit --ignore-scripts`: ENOTCACHED);
  full release:check, yerel kullanıcı kabul çıktısı ve
  Windows/macOS paket doğrulaması bekliyor.
- GitHub aktarımı ayrı kullanıcı onayını bekler.
