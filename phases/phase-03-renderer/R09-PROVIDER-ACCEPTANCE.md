# R09 — Canlı sağlayıcı kabul hazırlığı

## Başlangıç ve sınır

R08, kullanıcı tasarım onayıyla `feat/renderer-context-ui` dalına PR #5 olarak squash merge edildi (2cc6597). GitHub staging ZIP, yerel R08 test kaynağıyla 89/89 dosyada birebir eşleşti. Main değiştirilmedi.

Canlı arama için üç ortam ayarından hiçbiri bu çalışma ortamında yapılandırılmamıştı. Bu nedenle yeni bir hesap/API anahtarı açılmadı, üçüncü taraf servise sorgu gönderilmedi; gerçek dış sağlayıcı kabulü henüz tamamlanmadı.

## Test komutları

Önce `npm ci` ve `npm run build:release` çalıştırılır.

- `npm run test:electron`: mevcut gerçek Electron/IPC/SQLite regresyonu (harici ağ yok).
- `npm run test:provider-fixture`: R09 kabul yolunu yerel HTTP JSON fixture ile çalıştırır; tam olarak bir sağlayıcı HTTP isteği, dört grafik kaynağı, cache hit ve SQLite geçmişinin yeniden açılışı denetlenir.
- `npm run test:provider-live -- searxng`: açıkça yapılandırılmış SearXNG ile canlı kabul.
- `npm run test:provider-live -- brave` veya `npm run test:provider-live -- serpapi`: yalnız belirtilen sağlayıcıyla kabul.

Headless Linux'ta bu komutların önüne `CONTEXT_BROWSER_QA_HEADLESS=1` eklenebilir. Windows PowerShell'de değişkenler `$env:CONTEXT_BROWSER_SEARXNG_ORIGIN` (veya ilgili API key) biçiminde, güvenilen bir terminalde yerel olarak tanımlanır. Gerçek anahtarlar sohbete, repoya, loga ve demo dosyalarına konmaz.

## Güvenlik ve veri akışı

Canlı kabul komutu yalnızca açıkça seçilen sağlayıcıya sabit, kişisel olmayan “Electron browser documentation” sorgusunu gönderir. Seçilmeyen iki sağlayıcı child process ortamından kaldırılır; eksik/geçersiz seçim exit 2 ile ağ isteği yapmadan durur. Geçersiz SearXNG origin reddedilir. Geçici profil ve yerel başlangıç sayfası ile çalışır, gözlem için canlı kaynak web sayfaları açılmaz. İkinci aynı sorgu cache hit olmalıdır; test sürecindeki fetch koruması ikinci ağ isteği denemesini engeller ve testi başarısız kılar. Seçilen sağlayıcının koşulları ve olası kota/ücret etkisi operatör tarafından önceden kabul edilmelidir; gerçek kabul komutunu çalıştırmak bir sorgu gönderme iznidir. Çıktı yalnız sağlayıcı kimliği, sonuç sayısı ve test aşamalarını raporlar. Main URL politikası, sandbox, CSP ve IPC sözleşmesi değiştirilmedi.

Test başarısı dış servisin HTTP aramasından geçerli en az bir sonuç, gerçek grafik düğümleri, cache hit ve SQLite geçmişinin aynı geçici profilde yeni pencere/engine bağlantısıyla yeniden okunması demektir. Ayrı OS süreç restartı, hizmetin gerçek fatura/kota doğrulaması, Windows/macOS kurulum ve imzalama bu testin kapsamı dışındadır.

## Kalan karar

Önerilen ilk sağlayıcı, ekibin kontrol ettiği JSON arama açık SearXNG sunucusudur (kendi sunucusu veya güvenilen ekip sunucusu). Brave/SerpApi için ilgili hesabın API anahtarı ve şartları ayrıca gerekir. Sağlayıcının ücretini veya ücretsiz planını bu çalışma doğrulamaz.

## Yerel sonuç

- `npm run release:check`: 14 dosyada 133 test, TypeScript, lint, format ve üretim CSP/boyut kapısı geçti.
- Eksik sağlayıcı ve geçersiz seçim: exit 2, ağ isteği yok.
- `CONTEXT_BROWSER_QA_HEADLESS=1 npm run test:provider-fixture`: dört kaynak, tam bir HTTP isteği, cache hit, SQLite geçmişinin tekrar açılışı geçti.
- `CONTEXT_BROWSER_QA_HEADLESS=1 npm run test:electron`: R05/R06/R08 native regresyonu geçti.
- R09 yerel değişiklikleri bir sonraki feature dalı aktarım onayını bekler. Dış sağlayıcı testi konfigürasyon nedeniyle bloke; işletim sistemi paket kabulü yapılmadı.
