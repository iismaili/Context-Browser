# Mimari — Aşama 1

## Hedef

Electron (`45.8.2`) üzerinde Chromium tabanlı masaüstü tarayıcı kabuğu. Chromium motoru Electron tarafından sağlanır; bu aşamada ayrı Chromium fork'u derlemek veya motoru özelleştirmek hedef değildir.

## Uygulama Kimliği ve Pencere Ayarları

- **Ürün adı:** `Context Browser`
- **Uygulama kimliği:** `com.contextbrowser.desktop`
- **Varsayılan pencere boyutu:** `1280x800` (minimum `800x600`)
- **Derleme altyapısı:** TypeScript (`strict`) + `esbuild` + vanilla HTML/CSS/TypeScript arayüzü + Vitest + ESLint + Prettier

## Süreç Ayrımı ve Güven Sınırları

- **Main (`src/main/`):** Ana `BrowserWindow` ve tüm `WebContentsView` sekmelerinin tek sahibidir. Navigasyon politikası, sekme yaşam döngüsü, pencere boyutlandırma (`bounds`), oturum izin/indirme kontrolü ve IPC doğrulaması burada yürütülür.
- **Preload (`src/preload/`):** `sandbox: true` ve `contextIsolation: true` altında yalnızca `electron` modülünü kullanarak `contextBridge.exposeInMainWorld('contextBrowser', ...)` ile dondurulmuş (`Object.freeze`) dar kapsamlı API'yi açar.
- **Renderer (`src/renderer/`):** Yalnızca yerel `dist/renderer/index.html` dosyasına sabitlenmiş uygulama arayüzüdür (sekme şeridi, adres çubuğu, geri/ileri/yenile kontrolleri). İş mantığı tutmaz; tüm komutları `window.contextBrowser` üzerinden main'e iletir.
- **WebContentsView (`src/main/browser/electron-tab-adapter.ts`):** Her sekmenin uzak web içeriği ayrı bir `WebContentsView` içinde ve ayrı bir oturum bölümünde (`context-browser-web`) çalışır. Uzak sayfalara hiçbir preload enjekte edilmez; `nodeIntegration: false`, `contextIsolation: true`, `sandbox: true`, `webSecurity: true`, `webviewTag: false` ayarları zorunludur.

## Klasör Düzeni

```text
src/
  main/
    index.ts                       # Uygulama giriş noktası ve global koruyucular
    window.ts                      # Ana BrowserWindow, CSP ve yaşam döngüsü
    browser/
      url.ts                       # Tek merkezli URL parse/doğrulama modülü
      navigation-policy.ts         # will-navigate, will-redirect, popup ve webview politikası
      tab-manager.ts               # Runtime-bağımsız sekme yaşam döngüsü ve bounds yönetimi
      electron-tab-adapter.ts      # WebContentsView ve tab session (izin/indirme) adaptörü
    ipc/
      channels.ts                  # Sabit IPC kanal allowlist yeniden dışa aktarımı
      handlers.ts                  # Sender doğrulamalı ve argüman kontrollü ipcMain.handle kayıtları
  preload/
    index.ts                       # contextBridge.exposeInMainWorld('contextBrowser', ...)
    browser-api.ts                 # Dar kapsamlı, tipli, dondurulmuş köprü API fabrikası
  renderer/
    index.html                     # Katı CSP'li tarayıcı kabuğu HTML'i
    src/
      main.ts                      # UI olayları, erişilebilirlik ve IPC senkronizasyonu
      styles/
        main.css                   # light-dark() adaptif stil, odak ve erişilebilirlik kuralları
  shared/
    ipc-contracts.ts               # Ortak kanal sabitleri ve TypeScript sözleşme tipleri
    validation.ts                  # Main tarafında kullanılan katı çalışma zamanı doğrulayıcıları
    logger.ts                      # Sorgu parametresi ve yerel yol sızdırmayan log aracı
```

## IPC Sözleşmesi (`src/shared/ipc-contracts.ts`)

Tüm kanallar sabit `IPC_INVOKE_CHANNELS` ve `IPC_EVENT_CHANNELS` allowlist'i ile sınırlıdır. Renderer keyfi kanal adı gönderemez. Her `ipcMain.handle` çağrısı önce `event.sender.id` ve `event.senderFrame.url` doğrulamasından, ardından `src/shared/validation.ts` argüman kontrolünden geçer.

### `window.contextBrowser.tabs`

- `create(url?: string): Promise<IpcResult<TabSnapshot>>`
- `close(tabId: string): Promise<IpcResult<TabsStateSnapshot>>`
- `activate(tabId: string): Promise<IpcResult<TabsStateSnapshot>>`
- `reorder(tabId: string, toIndex: number): Promise<IpcResult<TabsStateSnapshot>>`
- `getAll(): Promise<IpcResult<TabsStateSnapshot>>`
- `navigate(tabId: string, url: string): Promise<IpcResult<TabSnapshot>>`
- `goBack(tabId: string): Promise<IpcResult<TabSnapshot>>`
- `goForward(tabId: string): Promise<IpcResult<TabSnapshot>>`
- `reload(tabId: string): Promise<IpcResult<TabSnapshot>>`
- `onUpdated(callback: (state: TabsStateSnapshot) => void): () => void` (unsubscribe döndürür)

### `window.contextBrowser.layout`

- `setChromeHeight(height: number): Promise<IpcResult<{ height: number }>>` (48–240 px aralığında doğrulanır)

## Sekme Modeli

Her sekme main süreçte `tab_<crypto.randomUUID()>` biçiminde benzersiz kimlikle oluşturulur; renderer kendi kimliğini üretemez. Renderer'a yalnızca `TabSnapshot` (`id`, `url`, `title`, `isLoading`, `canGoBack`, `canGoForward`, `loadError`) aktarılır. Sekme kapatıldığında tüm `webContents` ve navigasyon politikası listener'ları kaldırılır, view pencereden sökülür ve `webContents.close({ waitForBeforeUnload: false })` ile kaynak serbest bırakılır.

## URL ve Navigasyon Kararı

- Yalnızca `http:` ve `https:` protokollerine izin verilir. `javascript:`, `data:`, `file:`, `ftp:`, `about:`, `chrome:`, `blob:` ve bilinmeyen şemalar reddedilir.
- URL içinde gömülü kimlik bilgisi (`user:pass@host`) reddedilir.
- Kullanıcı yalnızca alan adı girerse (`example.com` veya `example.com/path`) `https://` eklenip `new URL()` ile doğrulanır. Boşluk içeren veya geçerli host olmayan arama metinleri Aşama 1'de arama motoruna yönlendirilmez, kullanıcıya açık doğrulama hatası gösterilir.
- Uzak sayfalardan gelen `window.open` / popup istekleri hiçbir zaman yerel `BrowserWindow` açmaz (`action: 'deny'`); yalnızca geçerli `http(s):` popup URL'leri kontrollü yeni sekmeye dönüştürülür (en fazla `MAX_TABS = 50`).
