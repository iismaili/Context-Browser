# Aşama 1 TODO — Electron çekirdek kurulumu

Durumlar: `[ ]` yapılmadı · `[/]` devam ediyor · `[x]` tamamlandı · `[!]` engellendi

## 1. Kapsamı ve teknik kararları sabitle
- [x] Electron'un güncel kararlı sürümünü (`45.8.2`) ve uyumlu Node.js LTS sürümünü (`>= 22.12.0`, doğrulanan `v24.16.0`) resmi dokümantasyondan doğrula.
- [x] TypeScript + Electron + minimal UI/build altyapısını (`esbuild`, vanilla TS/HTML/CSS, Vitest, ESLint, Prettier) belirle.
- [x] Chromium'un Electron ile geldiğini doğrula; ayrı Chromium fork/build kapsam dışı.
- [x] Paket yöneticisini (`npm`) seç ve lockfile (`package-lock.json`) kullan.
- [x] Uygulama kimliği (`com.contextbrowser.desktop`), ürün adı (`Context Browser`) ve temel pencere boyutlarını (`1280x800`, min `800x600`) belirle.
- [x] Aşama 1 dışı özellikleri açıkça kapsam dışı olarak kaydet.

## 2. Proje iskeleti ve geliştirme ortamı
- [x] Electron proje iskeletini oluştur.
- [x] `main`, `preload`, `renderer`, `shared` ayrımını kur.
- [x] TypeScript strict yapılandırmasını aç.
- [x] Dev ve production build komutlarını ekle.
- [x] Lint, format, typecheck ve test komutlarını ekle.
- [x] `.gitignore`, `.editorconfig` ve örnek `.env.example` (gerçek sır içermeyen) ekle.
- [x] Temel hata yakalama ve güvenli loglama altyapısını kur.
- [x] Uygulamanın temiz kurulumda açıldığını doğrula.

## 3. Electron main ve pencere güvenliği
- [x] Deneme profilini ayrı tut, açılışta mevcut yerel hizmetlerin durumunu denetle ve ilk kullanım adımlarını göster.
- [x] İlk kullanımda eksik bileşenleri kullanıcı onayıyla kur, ilerlemeyi göster ve iptal ile yeniden denemeyi doğrula.
- [x] Ana `BrowserWindow` oluştur.
- [x] `nodeIntegration: false` ayarla.
- [x] `contextIsolation: true` ayarla.
- [x] `sandbox: true` ayarla.
- [x] `webSecurity` korumasını kapatma.
- [x] Uygulama UI'si için yerel yükleme yolunu/URL'sini güvenli biçimde belirle.
- [x] Renderer yükleme hatalarını ele al.
- [x] Pencere yeniden boyutlandırma ve kapanış yaşam döngüsünü yönet.
- [x] Uygulama UI'si için CSP tanımla.
- [x] Uzak içerik ile uygulama UI'sinin güven sınırlarını belgeleyip doğrula.

## 4. Güvenli preload ve IPC
- [x] IPC kanal adlarını sabit bir allowlist içinde tanımla.
- [x] Paylaşılan request/response TypeScript tiplerini tanımla.
- [x] Preload içinde `contextBridge.exposeInMainWorld` kullan.
- [x] Yalnızca gerekli fonksiyonları expose et; `ipcRenderer` veya genel `send/invoke(channel)` açma.
- [x] Main tarafında `ipcMain.handle` handler'larını kur.
- [x] Her IPC argümanını main tarafında doğrula.
- [x] Çağrıyı yapan `sender`/frame'in beklenen uygulama renderer'ı olduğunu kontrol et.
- [x] Event abonelikleri için güvenli callback ve unsubscribe mekanizması sağla.
- [x] Renderer'dan keyfi URL, sekme kimliği veya kanal girdisi kabul etme; doğrula.
- [x] IPC hata yanıtlarını kontrollü ve hassas bilgi içermeyecek biçimde döndür.
- [x] IPC fonksiyonları için birim testleri yaz.

## 5. URL ve navigasyon politikası
- [x] Tek bir URL parse/validation modülü oluştur.
- [x] `new URL()` ile parse et ve hatalı girdiyi reddet.
- [x] Yalnızca `http:` ve `https:` protokollerine izin ver.
- [x] `javascript:`, `data:`, `file:`, `ftp:` ve bilinmeyen şemaları reddet.
- [x] URL metni ile arama sorgusu ayrımını ürün kararı olarak netleştir; bu aşamada arama motoru/bağlam araması geliştirme.
- [x] `will-navigate` ve `will-redirect` olaylarında politikayı uygula.
- [x] `setWindowOpenHandler` ile popup'ları varsayılan olarak engelle.
- [x] Gerekli ise popup isteğini kontrollü yeni sekmeye dönüştür; doğrudan yeni pencereye izin verme.
- [x] Navigasyon politikası için geçerli/geçersiz URL testleri yaz.

## 6. WebContentsView tabanlı sekme yöneticisi
- [x] `WebContentsView` API'sini seçilen Electron sürümünde doğrula.
- [x] Sekme modelini ve main süreçte tutulan sekme kayıtlarını tanımla.
- [x] İlk sekmeyi oluştur.
- [x] Yeni sekme oluşturma fonksiyonunu yaz.
- [x] Sekmeyi aktif etme fonksiyonunu yaz.
- [x] Sekme kapatma fonksiyonunu yaz.
- [x] Sekme kapatılırken view/webContents ve listener kaynaklarını temizle.
- [x] Aktif olmayan sekmelerin görünürlüğünü/bounds davranışını yönet.
- [x] Aktif sekmenin bounds değerlerini pencere boyutuna göre güncelle.
- [x] `did-start-loading`, `did-stop-loading`, `page-title-updated`, `did-navigate` ve geri/ileri durumlarını izle.
- [x] Geri, ileri ve yenile komutlarını main üzerinden uygula.
- [x] Sekme sırası ve aktif sekme durumunu renderer'a aktar.
- [x] Sekme başlığı/URL gibi alanları güvenli ve sınırlı biçimde aktar.
- [x] Sekme yöneticisi için yaşam döngüsü testleri yaz.

## 7. Renderer arayüzü
- [x] Minimal sekme şeridi oluştur.
- [x] Yeni sekme düğmesi ekle.
- [x] Sekme başlığı ve kapatma düğmesi ekle.
- [x] Aktif sekme görsel durumunu göster.
- [x] Adres çubuğu oluştur.
- [x] Enter ile gezinme isteği gönder.
- [x] Geri, ileri ve yenile düğmeleri ekle.
- [x] Yükleniyor göstergesi ekle.
- [x] IPC üzerinden gelen sekme durumunu UI'da göster.
- [x] Pencere boyutu değişince web içerik alanının doğru hesaplandığını doğrula.
- [x] Klavye erişilebilirliği ve temel odak yönetimini kontrol et.

## 8. Test, güvenlik ve hata senaryoları
- [x] URL parser testleri.
- [x] IPC argüman doğrulama testleri.
- [x] Sekme oluşturma/aktif etme/kapama testleri.
- [x] Sekme kapatıldığında kaynak temizliği testi.
- [x] Popup engelleme testi.
- [x] Tehlikeli protokol reddetme testi.
- [x] Hatalı/boş URL ve yükleme hatası senaryoları.
- [x] Çoklu sekme ve hızlı sekme kapatma senaryoları.
- [x] Pencere yeniden boyutlandırma testi.
- [x] Lint, typecheck, unit test ve production build çalıştır.
- [x] Electron güvenlik rehberine göre son kontrol yap.

## 9. Dokümantasyon ve GitHub teslimi
- [x] README kurulum, geliştirme ve build talimatlarını tamamla.
- [x] Mimari kararları ve IPC API sözleşmesini belgele.
- [x] Güvenlik kararlarını ve bilinen sınırlamaları yaz.
- [x] `.env`/secret veya yerel kullanıcı verisi commit edilmediğini kontrol et.
- [x] GitHub deposunu oluştur/uzak adresi yapılandır. (`https://github.com/iismaili/Context-Browser.git`, branch: `feat/electron-core`)
- [x] Küçük ve anlamlı commitlerle değişiklikleri kaydet.
- [ ] Temiz klondan kurulum ve çalıştırma testi yap.
- [x] Aşama 1 kabul ölçütlerinin tamamını kontrol et.
- [x] Aşama 1 teslimini GitHub'a push et.
- [x] Ortaklara devir notu ekle: mimari, çalıştırma, mevcut API, bilinen eksikler.

## Aşama 1 dışında — yapılmayacaklar
- [ ] Obsidian benzeri not uygulaması / vault / not editörü.
- [ ] Web sayfalarından içerik çıkarma, kalıcı sayfa arşivi.
- [ ] Bağlam grafiği, backlink, etiket ve not ilişkileri.
- [ ] Tam metin veya anlamsal arama, embedding, vektör veritabanı.
- [ ] RAG, LLM/AI asistanı, özetleme veya sohbet.
- [ ] Kullanıcı hesabı, bulut, senkronizasyon veya ekip paylaşımı.
- [ ] Tarayıcı eklenti mağazası, reklam engelleyici, parola yöneticisi.
- [ ] Otomatik güncelleme/yayınlama altyapısı (ayrı karar verilmedikçe).
