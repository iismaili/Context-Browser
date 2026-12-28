# R08 — Birleşik tarayıcı araç çubuğu

## Tasarım

- Sekmeler altında tek yatay araç çubuğu: geri, ileri, yenile, birleşik adres/sorgu, git/ara, grafik geçişi ve kontrol merkezi. Context Browser'ın kendi renkleri, ikonları ve grafik kimliği korunur.
- Adres çubuğunda HTTP(S) veya adres biçimli host gezinmeye; doğal dil girdisi grafik aramasına gider. Açılış sayfasındaki merkezi arama alanı açıkça arama yapmak için kalır. Sonuç ekranında ikinci sorgu formu yoktur; sonuç filtresi ayrı işlevdir.
- Kontrol merkezi tam çalışma alanı olarak açılır: araştırmaya dönüş, görünüm (koyu/açık), geçmiş ve ayarlar. Kapatıldığında önceki web/grafik yüzeyine dönülür. Tema tercihi yerel depoda kalıcıdır.
- Sekme başına grafik/web yüzeyi ve arama oturumu korunur. Yeni sekme grafik başlangıcıyla açılır. Kaynak düğümleri mevcut güvenli yeni-sekme yolunu kullanır.

## Güvenlik ve testler

- Yeni IPC kanalı veya bağımlılık yoktur; mevcut main doğrulaması, sandbox ve context isolation korunur. Renderer birleşik girişte URL şemalarını ve sorgu sınırını kontrol eder, gezinme yine main sürecinden doğrulanır.
- `npm run release:check`: 14 test dosyasında 133 test, TypeScript, ESLint, Prettier, production build ve sert CSP/boyut denetimi başarılı. Renderer JS 71.971, CSS 54.320 bayt; demo fixture/sourcemap üretimde yok.
- `CONTEXT_BROWSER_QA_HEADLESS=1 npm run test:electron`: gerçek Electron, izolasyon, URL/sorgu ayrımı, tek araç çubuğu, kontrol merkezi, tema geçişi ve yeniden açılışta tema kalıcılığı, yeni sekme ve grafik restorasyonu, yerel HTTP sağlayıcı fixture ve SQLite geçmişi başarılı.
- `npm run preview:build`: çevrimdışı etkileşimli önizleme; örnek sorgular gerçek dış servis değil. URL gezinmesi yalnızca Electron uygulamasında gerçekleşir.

## Teslim sınırı

R08 kullanıcı onayıyla GitHub feature dalına PR #5 üzerinden squash merge edilmiştir (2cc6597). Staging ZIP 89/89 dosyada yerel R08 arşiviyle byte-byte eşleşti. Ana dal değiştirilmedi. Dış arama sağlayıcıları ve hedef işletim sistemine özel paket testi ayrıca yapılmalıdır.
