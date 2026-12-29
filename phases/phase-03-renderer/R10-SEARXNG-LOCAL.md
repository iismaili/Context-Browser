# R10 — Yerel SearXNG hazırlığı (yayın değildir)

## Başlangıç ve sınır

R09, PR #7 ile `feat/renderer-context-ui` dalına squash merge edildi
(`999b8b36c50a04e077075190f6b681bf52982de2`). Birleştirme öncesi GitHub
staging ZIP dosyaları 92/92 olarak yerel R09 kaynağıyla birebir eşleşti.
Main değişmedi.

Bu adım, mevcut SearXNG sağlayıcısı için yalnızca yerel operatör yapılandırması
hazırlar. Electron, IPC, arama motoru ve R08 arayüz kodu değişmedi. SearXNG
canlı servisi bu çalışma ortamında kurulmadı; Docker/Podman yok ve dış servis
konfigürasyonu yok. İnternete veya sağlayıcıya arama sorgusu gönderilmedi.
Yerel kurulumun çalıştığı ve canlı arama kabulünün geçtiği henüz söylenemez.

## Windows 11 / PowerShell — kişisel geliştirme bilgisayarı

Önkoşul: GitHub'dan R09 feature dalını al, R10 patch'ini uygula. Node.js
>=22.12.0, güncel Docker Desktop (Linux containers, Engine >=28.0.0), çalışan
internet erişimi ve boş TCP 8080 portu gerekir. Docker imajının ve dış arama
motorlarının kullanım koşullarını önceden kontrol et. Bu adım herkese açık
sunucu veya ekip sunucusu değildir.

Depo kökünde:

```powershell
node --test scripts/test-init-searxng.mjs
node scripts/init-searxng.mjs
```

Betik `.user-data/searxng/config/settings.yml` ve `data/` oluşturur. JSON
arama açık; 32 rastgele bayttan oluşan secret yalnız dosyada yazılır, konsola
yazılmaz. Var olan dosya kesinlikle değiştirilmez (exit 2). Dosyalar Git
ignore kapsamındadır. POSIX dosya modu 0600'dür; Windows'ta kullanıcıya özel
NTFS ACL/erişim izinlerini operatör ayrıca kontrol etmelidir.

Docker'ın resmi SearXNG konteyneri ile devam et. Önce resmi yayın kanalında
güvenilen sürümü incele, imajı indir ve digest'ini doğrula. Aşağıdaki örnekte
etiket operatörün belirleyeceği sürümdür, bir gerçek sürüm numarası değildir.

```powershell
docker version
$tag = Read-Host 'Onayladigin resmi SearXNG imaj etiketi'
if (-not $tag) { throw 'Imaj etiketi gerekli' }
$ref = "docker.io/searxng/searxng:$tag"
docker pull $ref
if ($LASTEXITCODE -ne 0) { throw 'Imaj indirilemedi' }
$image = docker image inspect $ref --format '{{index .RepoDigests 0}}'
if ($LASTEXITCODE -ne 0 -or $image -notmatch '^(docker\.io/)?searxng/searxng@sha256:[0-9a-f]{64}$') {
    throw 'Beklenen resmi imaj digest bulunamadi'
}
$image
```

Digest değerini resmi yayınla karşılaştır; doğruladıktan sonra aşağıdaki
komutu çalıştır. `--pull=never` aynı yerelde doğrulanan içeriğin kullanılması
içindir, tek başına yayıncı kimliğinin doğrulaması değildir.

```powershell
$root = (Resolve-Path '.user-data/searxng').Path
docker run --name context-browser-searxng --pull=never -d `
  -p 127.0.0.1:8080:8080 `
  --mount "type=bind,source=$root\config,target=/etc/searxng" `
  --mount "type=bind,source=$root\data,target=/var/cache/searxng" `
  $image
if ($LASTEXITCODE -ne 0) { throw 'Konteyner baslatilamadi' }
docker port context-browser-searxng
```

Port yalnız `127.0.0.1:8080` olmalıdır; farklı bir bind görürsen hemen
`docker stop context-browser-searxng` ile durdur. Uygulama ve Docker aynı
bilgisayarda çalışmalıdır. LAN / internet erişimine açma. Limiter bu yalnız
kişisel loopback senaryosunda devre dışı; paylaşımlı sunucuda bu yapılandırma
kullanılmaz. Aynı bilgisayardaki diğer uygulamalar da loopback porta
erişebilir. Router yönlendirmesi, tünel ve reverse proxy ekleme.

Konteyner hazır olduğunda, tek bir canlı kabul:

```powershell
npm ci
npm run build:release
$env:CONTEXT_BROWSER_SEARXNG_ORIGIN = 'http://127.0.0.1:8080'
npm run test:provider-live -- searxng
```

Bu son komut sabit, kişisel olmayan test sorgusunu SearXNG'ye yollar;
SearXNG sorguyu kendi etkin dış arama motorlarına iletir. Önceden onayla.
GitHub ve yerel loglara anahtar ya da gerçek kişisel sorgu koyma.
R09 kabulünde gerçek grafik sonuçları, ikinci sorguda cache hit ve SQLite
geçmişi denetlenir. Başarılı olmadan canlı kabul kutucuğunu işaretleme.

`npm start` ile uygulamayı aynı PowerShell ortamından çalıştırabilirsin.
Yalnız SearXNG kullanılacaksa bu terminalde diğer sağlayıcı API key ortam
değişkenlerinin tanımlı olmadığından emin ol. Test sırasında başarısızlıkta
rastgele public SearXNG sunucusuna geçme.

Durdurma: `docker stop context-browser-searxng`.
Aynı doğrulanan konteyneri yeniden başlatma: `docker start context-browser-searxng`.

## Kabul durumu

- [x] Yerel JSON konfigürasyonu: 3/3 bağımsız Node testi geçti; secret
  üretiliyor, loga yazılmıyor, tekrar çalışmada dosya korunuyor.
- [x] Git ignore ve R09 JavaScript sözdizimi doğrulandı.
- [ ] Docker üzerinde gerçek yükleme ve ağ izolasyonu doğrulaması.
- [ ] Gerçek SearXNG arama, cache, SQLite ve grafik kabulü.
- [ ] R10 tam release:check: bağımlılık önbelleği eksik; mevcut ortamda
  `npm ci --offline` ENOTCACHED ile başarısız oldu, ağ erişimi kısıtlı.
- [ ] Windows/macOS paket, kurulum, imzalama ve ekip incelemesi.
- [ ] R10 GitHub aktarımı (ayrı kullanıcı onayı gerekir).

R09'un önceki 133 test ve native fixture kabulü, aynı 92 dosya birebir
doğrulanarak aktarılmıştır; bu oturumda tam paket testleri tekrar koşulmadı.

Resmi başvuru:
- https://docs.searxng.org/admin/installation-docker
- https://docs.searxng.org/admin/settings/settings
- https://docs.searxng.org/admin/settings/settings_server
- https://docs.searxng.org/dev/search_api.html
- https://docs.docker.com/engine/network/port-publishing/
