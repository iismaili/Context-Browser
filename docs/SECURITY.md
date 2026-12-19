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

- Dosya indirmeleri (`will-download`) ve uzak site izin istekleri (kamera, mikrofon, konum vb.) bu aşamada tamamen engellenmiştir; sonraki aşamalarda kullanıcı onaylı indirme/izin akışı tasarlanmalıdır.
- Uzak web sayfaları için yalnızca Chromium'un varsayılan güvenlik korumaları ve URL/popup politikası aktiftir; reklam engelleyici, sertifika yönetim ekranı veya içerik filtreleme kapsam dışıdır.
- Yerel UI `file://` üzerinden allowlist ile yüklenir; üretim paketlemesinde (`electron-builder` / `electron-forge`) paket bütünlüğü ve kod imzalama (code signing) sonraki dağıtım aşamasında eklenmelidir.
