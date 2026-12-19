# Ortaklara Devir Notu — Aşama 1

## Teslim edilen
Aşama 1 sonunda Electron (`45.8.2`) tabanlı temel tarayıcı kabuğu; dar kapsamlı ve tipli güvenli IPC köprüsü (`window.contextBrowser`); doğrulamalı adres çubuğu; `WebContentsView` tabanlı sekme yönetimi (oluşturma, aktif etme, sıralama, kapatma, bounds ve kaynak temizliği).

## Ortakların devralacağı sözleşmeler
- `window.contextBrowser.tabs.create(url?)` / `close(tabId)` / `activate(tabId)` / `reorder(tabId, toIndex)` / `getAll()`
- `window.contextBrowser.tabs.navigate(tabId, url)` / `goBack(tabId)` / `goForward(tabId)` / `reload(tabId)`
- `window.contextBrowser.tabs.onUpdated(callback)` (unsubscribe fonksiyonu döndürür; sekme listesi, başlık, URL, yükleme ve hata durumlarını aktarır)
- `window.contextBrowser.layout.setChromeHeight(height)` (tarayıcı üst çubuk yüksekliğini main süreçteki `WebContentsView` yerleşimine bildirir)
- Renderer yalnızca `window.contextBrowser` preload API'sini kullanır; `ipcRenderer` ve Node.js erişimi kapalıdır.

## Devir bilgileri
- [x] GitHub repo URL: `https://github.com/iismaili/Context-Browser.git` (branch: `feat/electron-core`)
- [x] Son commit: `feat/electron-core` üzerinde Aşama 1 teslim commitleri (`git log -n 6 --oneline`)
- [x] Node.js sürümü: `>= 22.12.0` (doğrulanan: `v24.16.0` LTS, `.nvmrc`: `24`)
- [x] Paket yöneticisi: `npm` (`package-lock.json` ile kilitli)
- [x] Kurulum/çalıştırma komutları: `npm install`, `npx install-electron`, `npm run dev`, `npm run build`, `npm run typecheck`, `npm run lint`, `npm run format:check`, `npm test`
- [x] IPC API sözleşmesi konumu: `src/shared/ipc-contracts.ts` (doğrulayıcılar: `src/shared/validation.ts`, main handler'lar: `src/main/ipc/handlers.ts`, preload köprüsü: `src/preload/browser-api.ts`)
- [x] Bilinen eksikler / sınırlamalar: Arama sorgusu yönlendirmesi yok (yalnızca geçerli `http:`/`https:` URL kabul edilir); dosya indirme ve uzak sayfa izinleri Aşama 1'de engelli; oturum/sekme kalıcılığı ve yer imleri sonraki aşamalara bırakıldı.
- [x] Test/build sonucu: `typecheck` (0 hata), `lint` (0 hata), `format:check` (geçti), `vitest` (5 dosya / 26 test geçti), `NODE_ENV=production npm run build` (başarılı), `npm audit` (0 açık).

Bu devir notu, sonraki aşamaların kapsamını belirlemez; yalnızca Aşama 1'in sağladığı teknik tabanı açıklar.
