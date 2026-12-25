# R06 — Context Browser native entegrasyon

Tarih: 25 Aralık 2026 · Çalışma dalı: feat/renderer-context-ui

## Başlangıç noktası
GitHub feat/renderer-context-ui dalı (fb809f38f5c77acec0d05621593252eccffe4e17) tarayıcı üzerinden indirildi; tüm takip edilen dosyaların yerel R05 (680c410) ile byte-byte aynı olduğu doğrulandı. GitHub main üzerinde PR #3 birleşmiş durumdaydı (ef18a81ba7c4cef55dc19699d7e5e22c40df3009). Bu R06 değişiklikleri yerel inceleme paketi olup uzak depoya henüz aktarılmadı.

## Uygulanan sözleşme
- Mevcut Phase 2 ContextEngine, SearchProviderChain ve yerel TF-IDF kullanılır. Üretim motorunda fixture yok.
- `search:run/derive/cancel`, `history:crossLinks/list`, `settings:testConnection`, `cache:stats/clear` yalnız dar preload metotlarından çağrılır. Tüm yeni main IPC istekleri sabit kanal, beklenen sender ID, yerel URL, ana frame, argüman sayısı ve DTO biçimiyle kontrol edilir. Sahte/kapalı sekmeye yeni arama kabul edilmez. Bir sekmede bir, toplam dört eşzamanlı arama sınırı vardır. Sağlayıcı bağlantı testi tek seferde bir tane çalışır.
- `layout:setContextMode` yalnız boolean kabul eder; main tüm native web view'ları görünmez/sıfır boyuta getirir. Web moduna geçince aktif view yeniden görünür. Sekme durumları korunur, kaynak açıldığında web moduna dönülür. Eski bridge ile kompakt mod devam eder.
- SQLite `context-history.sqlite` Electron userData dizininde. Node yerleşik `node:sqlite` kullanılır, paket bağımlılığı eklenmedi. Son 40 benzersiz harita parametreli SQL ve transaction ile tutulur; sayaçlar ve cache ayrı bellek yapılarıdır. History liste ve map çözümü restart sonrası aynı dosyayı okur. Kayıt hatasında arama yanıtı korunur, geçmiş başarısızlığı UI'da bildirilir.
- Cache 80 giriş, 24 saatlik TTL, hit/miss; kullanıcı bellek cache'ini temizleyebilir, SQLite korunur. Etkin arama sırasında temizleme reddedilir. Kota motorun oturum içi günlük limitidir, dış servis faturası veya kalıcı harcama kontrolü değildir.
- Sağlayıcı yanıt gövdesi 2 MiB ile sınırlı, redirect takip edilmez, credential modu omit, arama sağlayıcıları yalnız süreç ortamından yapılandırılır. Renderer ağ erişimi yoktur; sandbox, contextIsolation, nodeIntegration:false ve CSP korunmuştur.

## Gerçek sağlayıcı yapılandırması
Varsayılan durumda hiçbir arama sağlayıcısı etkin değildir: arama UNAVAILABLE döner ve sahte sonuç oluşturmaz. Yerel TF-IDF çalışır fakat web kaynağı üretmez. 3 arama adaptörü mevcut; sadece yapılandırılanlara istek gider (SearXNG, Brave, SerpApi öncelik sırasıyla). Bir sağlayıcı başarısız olursa diğer yapılandırılmış sağlayıcı da sorguyu alabilir. Harici API'nin şartları/maliyeti ve veri paylaşımı ekip tarafından onaylanmalı. Test bağlantı isteği de sağlayıcı tarafından sayılabilir.

Güvenilen, JSON arama etkin SearXNG sunucusu varsa PowerShell örneği:
```powershell
$env:CONTEXT_BROWSER_SEARXNG_ORIGIN = "http://127.0.0.1:8080"
npm ci
npm run dev
```
Adres yalnızca origin olmalı; HTTPS veya loopback HTTP. Bu komut SearXNG kurmaz. Diğer seçenekler `CONTEXT_BROWSER_BRAVE_API_KEY` veya `CONTEXT_BROWSER_SERPAPI_API_KEY`; gizli anahtarları sohbete, git'e veya renderer'a koymayın. `.env.example` açıklama dosyasıdır; süreç çevre değişkenleri başlatmadan önce ayarlanmalıdır. TF-IDF yerel kümeleme; Ollama/cloud LLM yapılandırması bu teslimde etkinleştirilmemiştir.

## Doğrulama
```bash
npm ci
npm run release:check
npm run preview:build
npm run test:electron
# Linux headless ortamı:
CONTEXT_BROWSER_QA_HEADLESS=1 npm run test:electron
```
Native test, gerçek Electron 45.8.2 + gerçek preload, IPC, TF-IDF, SQLite ve yerel HTTP JSON sunucusu kullanır; dış API ve gerçek anahtar kullanmaz. Önceki native navigasyon, izolasyon, CSP, layout ve kapanış testlerini de sürdürür. Pencere kapatılıp yeni engine/DB bağlantısıyla tekrar açılır, kayıtlar Geçmiş UI'da görünür. SQLite birim testi dosyayı kapatıp açar ve kayıt sınırını doğrular. Test profili geçicidir.

## Kalan kapılar
- Ekip yeni main/preload sözleşmesini ve yerel SQLite şemasını incelemeli; DB başka bir Aşama SQLite altyapısı varsa koordinasyonla birleştirilmeli. Remote feature dalındaki kaynakla yalnız R06 patch'i uygulanmalı; force push ve otomatik main merge yok.
- Kullanıcının tercih ettiği gerçek arama sağlayıcısı yapılandırılmalı ve açık ağ testi yapılmalı; API kotası/fatura dahil sağlayıcıya özgü durumlar gerçek anahtar olmadan doğrulanmadı.
- Kaydedilmiş geçmiş yerel, düz metin SQLite verisidir; OS erişim koruması dışında şifreleme, ayrı kullanıcı silme/opt-out ve disk kotası/purge UI bulunmaz. Kayıt sayısı sınırlı, kaydın süresi sınırsızdır. Kamera/mikrofon ve diğer eski web izinleri engelli.
- Bellekte en fazla 80 motor haritası, 40 UI geçmişi tutulur; eski/evicted bir çapraz bağlantı hedefi açılmayabilir. Bağımsız kalıcı kota ve gerçek servis tüketim ölçümü ayrı çalışma.
- Windows/macOS platform QA, imzalı kurulum paketi ve kapsamlı dış güvenlik testi yapılmadı. Mevcut kod gerçek sağlayıcıyla doğrulanmadan sürüm yayına hazır ilan edilmemeli.

### Sonuçlar (25 Aralık 2026)

- TypeScript strict, ESLint, Prettier ve üretim build: başarılı.
- Vitest: 13 dosya, 112/112 test geçti.
- Üretim renderer JS: 66.133 byte; CSS: 40.270 byte (160/100 KiB bütçelerinin altında); source map ve preview fixture yok, katı CSP.
- `npm audit`: 192 bağımlılık, 0 bildirilen güvenlik açığı.
- Linux başsız gerçek Electron QA: önceki native navigasyon ve sandbox, grafik tam ekran/geri dönüş, kaynak sekmesinin açılması, gerçek provider adaptörü (localhost test verisi), alt arama, iptal, çapraz bağlantı, provider testi, cache stats/clear, SQLite yeniden açma ve geçmiş UI geri yükleme geçti. DBus/udev ortam uyarıları; çıkış kodu 0. Native uygulama penceresi yeniden oluşturuldu; ayrı işletim sistemi süreç restart testi yapılmadı, SQLite dosyası birim testinde de kapatılıp yeniden açıldı.
- Çevrimdışı önizleme derlemesi geçti. Önizleme fixture motorunu etkilememesi için üretim 80 harita sınırı yalnız native runtime seçenekleriyle ayarlanır.
