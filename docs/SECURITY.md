# Güvenlik Kontrol Listesi — Aşama 1

- [x] `nodeIntegration: false` (hem ana UI penceresi hem de tüm `WebContentsView` sekmeleri)
- [x] `contextIsolation: true` (hem ana UI penceresi hem de tüm `WebContentsView` sekmeleri)
- [x] `sandbox: true` (hem ana UI penceresi hem de tüm `WebContentsView` sekmeleri)
- [x] Uzak web içeriklerinde preload kullanılmıyor (`src/main/browser/electron-tab-adapter.ts`).
- [x] Renderer'a `ipcRenderer` nesnesi açılmıyor (`src/preload/browser-api.ts`).
- [x] IPC fonksiyonları allowlist ve tipli sözleşmeyle sınırlandırılmış (`src/shared/ipc-contracts.ts`).
- [x] IPC argümanları ve çağrıyı yapan `sender`/`senderFrame` main süreçte doğrulanıyor (`src/main/ipc/handlers.ts`, `src/shared/validation.ts`).
- [x] URL yalnızca izin verilen protokollerde (`http:`, `https:`) kabul ediliyor (`src/main/browser/url.ts`).
- [x] `javascript:`, `data:`, `file:`, `ftp:` ve diğer tehlikeli şemalar reddediliyor.
- [x] Beklenmeyen navigasyon (`will-navigate`, `will-redirect`), `<webview>` ekleme (`will-attach-webview`) ve yerel popup'lar (`setWindowOpenHandler`) engelleniyor (`src/main/browser/navigation-policy.ts`).
- [x] Uygulama UI'sinde katı CSP var (`src/renderer/index.html` ve `src/main/window.ts` — inline/eval/harici script yasak).
- [x] Sekme kapatma ve pencere kapanışında view, `webContents`, IPC handler ve event listener kaynakları temizleniyor (`src/main/browser/tab-manager.ts`, `src/main/window.ts`).
- [x] Bağımlılıklar sabit sürüm ve `package-lock.json` ile kilitlenmiş (`npm audit`: 0 güvenlik açığı).
- [x] Hata ve loglarda hassas bilgi sızıntısı yok (`sanitizeUrlForLog` sorgu parametreleri/parola/hash bilgisini temizler; `sanitizeErrorMessage` yerel yolları maskeler).
- [x] Güvenlik testleri temel kötü niyetli girdileri kapsıyor (`tests/url.test.ts`, `tests/navigation-policy.test.ts`, `tests/ipc-validation.test.ts`, `tests/ipc-handlers.test.ts`, `tests/tab-manager.test.ts`).

## Bilinen Güvenlik Sınırlamaları (Aşama 1)

- Dosya indirmelerinde kayıt yolu ayarlanmaz; Electron her dosya için kullanıcıya kayıt yerini sorar ve dosya uygulamadan açılmaz. Uzak site izin istekleri (kamera, mikrofon, konum vb.) engellenir. Tek istisna tam ekrandır: yalnız görünen sekme kullanabilir, sekme değişince veya `Esc` ile biter.
- Okuma modu yazıyı sayfanın betiklerinden ayrı bir JavaScript dünyasında okur. Gelen veri güvenilmez sayılır: HTML alınmaz, metin kaçışlanır, etiketleri uygulama yazar, yalnız `http(s)` bağlantı ve resimler kabul edilir, uzunluk ve derinlik sınırlıdır. Gösterildiği görünümde JavaScript kapalıdır, CSP yalnız resimlere izin verir ve resimler çerezsiz, yönlendiren adres olmadan, ayrı bir geçici oturumda istenir. Bağlantılar bu görünümde değil, sekmenin kendi sayfasında açılır.
- Site simgeleri web oturumuyla indirilir, en fazla 32 KB resim olarak arayüze verilir ve ana süreçte çözülmez.
- PDF raporu; betikleri, ağı ve kalıcı verisi kapalı gizli bir pencerede yazdırılır, geçici dosyası hemen silinir.
- Arayüz indirmelerin yalnız kimliğini ve adını bilir. "Klasörde göster" dosyayı açmaz.
- Rapor dosyasındaki tüm site metni kaçışlanır, betikler CSP ile kapalıdır; kayıt yerini yalnız kullanıcı seçer.
- Cevap motoru denetimi (`settings:answersStatus`) yalnız `.env` içindeki yerel adrese sorar; arama veya sayfa bilgisi göndermez, arayüz adres veremez.
- Üstüne gelinen bağlantının adresi sayfadan gelir; yalnız görünen sekmeden alınır, 300 karakterle sınırlanır ve arayüzde düz metin olarak gösterilir.
- Özet isteği yalnız sınırlı sayıda alıntı taşır; soru ana süreçteki kayıtlı haritadan alınır. Yanıt yalnız düz metindir ve gönderilmiş bir alıntıya dayanmayan cümle atılır.
- `research-notebook.sqlite` yalnız kullanıcının eklediği metinleri tutar (dosya izni 0600, `secure_delete` açık). Metinler yazılırken ve okunurken doğrulanır, yalnız `http(s)` adresli alıntı kabul edilir ve arayüzde düz metin olarak gösterilir.
- `site-preferences.json` yalnız alan adlarını tutar; okunurken ve yazılırken doğrulanır.
- Alıntıya gitmek için adrese `:~:text=` eklenir. Tarayıcı bu parçayı siteye göndermez; kayıtlı sekme ve yer imi adreslerinden çıkarılır.
- Yan yana görünümde sayfa aynı yalıtılmış `WebContentsView` içindedir; arayüz yalnız doğrulanmış `http(s)` adresi açtırabilir.
- Grafik resmi arayüzde çizilir; ana süreç yalnız PNG imzalı ve en fazla 10 MB veriyi, kullanıcının seçtiği yere yazar.
- `open-tabs.json` yalnız adres ve başlık içerir (dosya izni 0600), okunurken güvenilmez veri sayılır ve yalnız `http(s)` adresleri açılır.
- Site çerezleri ve depolaması kalıcı, arayüzden ayrı bir bölümde tutulur; kullanıcı hepsini Ayarlar'dan silebilir (`siteData:clear`, yalnız yetkili arayüz çağırabilir).
- Sağ tık menüsündeki bağlantı ve görsel adresleri sayfadan geldiği için yalnız `http(s)` hedefler sunulur.
- Uzak web sayfaları için yalnızca Chromium'un varsayılan güvenlik korumaları ve URL/popup politikası aktiftir; reklam engelleyici, sertifika yönetim ekranı veya içerik filtreleme kapsam dışıdır.
- Yerel UI `file://` üzerinden allowlist ile yüklenir; RPM paketi henüz imzalı değildir; dağıtımdan önce imzalanmalıdır.
- Ana süreç en çok üç yerel program başlatır (SearXNG, Ollama, cevap motoru). Komutlar ve bağımsız değişkenler sabittir, kabuk kullanılmaz; arayüz yalnız servis adı gönderip yeniden başlatma isteyebilir.
- Bu programlara yalnız gereken ortam değişkenleri geçer; arama sağlayıcısı anahtarları geçmez. Hepsi yalnız `127.0.0.1` dinler. Hata çıktısının son satırı bellekte tutulur ve yalnız ayarlarda gösterilir, dosyaya yazılmaz.
- Porttaki programın beklenen servis olduğu yalnız yanıtının biçiminden anlaşılır; aynı bilgisayardaki başka bir program servis gibi davranabilir.
- Uygulamadan aynı anda bir tane çalışır, böylece geçmiş dosyalarını iki kopya yazmaz.
