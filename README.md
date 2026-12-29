# Context Browser — Aşama 1

**Sorumlu:** İsmail Şaban Yıldırım  
**Takvim:** Hafta 2–4  
**Teslim:** Chromium tabanlı masaüstü tarayıcı kabuğu  
**Kapsam:** Electron çekirdeği, güvenli IPC (`contextBridge`), adres çubuğu ve `WebContentsView` tabanlı sekmeler.

> Bu depo/branch yalnızca Aşama 1'i gerçekleştirir. Obsidian benzeri not/bağlam sistemi, anlamsal arama, RAG, indeksleme, AI entegrasyonu, kullanıcı hesapları, senkronizasyon ve diğer ekiplerin sonraki aşamaları bu kapsamın dışındadır.

## Gereksinimler

- **Node.js:** `>= 22.12.0` (önerilen: Node.js 24 LTS; `.nvmrc` içinde `24` tanımlıdır).
- **Paket yöneticisi:** `npm` (`package-lock.json` ile sabitlenmiş sürümler).
- **Electron:** `45.8.2` (Chromium ve `WebContentsView` Electron ile birlikte gelir; ayrı Chromium build/fork yapılmaz).

## Kurulum ve Çalıştırma

```bash
# 1. Bağımlılıkları kur
npm install

# 2. (İlk kez çalıştırmada gerekli ise) Electron ikilisini indir
npx install-electron

# 3. Geliştirme modunda derle ve uygulamayı başlat
npm run dev
```

İsteğe bağlı ortam değişkenleri için `.env.example` dosyasını inceleyin (gerçek sır/token içermez).

## Komutlar

| Komut | Açıklama |
| --- | --- |
| `npm run dev` | `main`, `preload`, `renderer` çıktılarını derler ve Electron uygulamasını geliştirme modunda başlatır. |
| `npm run build` | `dist/` altına derleme üretir (`NODE_ENV=production npm run build` ile production build). |
| `npm start` | Derler ve Electron uygulamasını başlatır. |
| `npm run typecheck` | TypeScript `strict` tip denetimini çalıştırır. |
| `npm run lint` | ESLint kurallarını kontrol eder. |
| `npm run format` | Prettier ile kod biçimlendirmesini uygular. |
| `npm run format:check` | Prettier biçim kontrolünü çalıştırır. |
| `npm test` | Vitest birim ve güvenlik testlerini çalıştırır. |
| `npm run quality:search -- demo` | R14 sentetik kalite ölçümünü çalıştırır (Node 24). |
| `npm run quality:search -- demo-r15` | R13/R15 Türkçe ek varyantı sentetik karşılaştırması (Node 24). |
| `npm run test:search-quality` | R14 bağımsız kalite değerlendirme testlerini çalıştırır (Node 24). |

Renderer geliştirme dalı: [R14 kalite incelemesi](phases/phase-03-renderer/R14-QUALITY-REVIEW.md), [R15 sıralama ve bağlam optimizasyonu](phases/phase-03-renderer/R15-CONTEXT-OPTIMIZATION.md).

## Klavye Kısayolları

- `Ctrl/Cmd + T`: Yeni sekme aç
- `Ctrl/Cmd + W`: Aktif sekmeyi kapat
- `Ctrl/Cmd + L`: Adres çubuğuna odaklan
- `Ctrl/Cmd + R` veya `F5`: Aktif sekmeyi yenile
- `Alt + Sol` / `Alt + Sağ`: Geri / İleri
- Sekme odağında `Sol/Sağ/Home/End`: Sekmeler arasında gezin
- Sekme odağında `Alt + Shift + Sol/Sağ`: Sekmeyi sola/sağa taşı (sıralama; fare ile sürükle-bırak da desteklenir)

## Bilinen Sınırlamalar (Aşama 1)

- Adres çubuğu yalnızca geçerli `http://` ve `https://` URL'lerini (veya `example.com` gibi geçerli alan adlarını `https://` ön ekiyle) kabul eder; serbest metin arama sorguları desteklenmez.
- Dosya indirmeleri (`will-download`) ve uzak sayfa izin istekleri (kamera, mikrofon, konum, bildirim vb.) Aşama 1'de güvenlik nedeniyle varsayılan olarak engellenir.
- Sekme geçmişi/oturumu uygulama kapandığında kalıcı olarak saklanmaz (`context-browser-web` izole oturum bölümü kullanılır).
- Yer imleri, eklenti desteği, not/bağlam sistemi ve otomatik güncelleme bu aşamanın kapsamı dışındadır.

## Aşama 1 kabul ölçütleri

- [x] Uygulama temiz kurulumdan geliştirme modunda açılıyor.
- [x] Renderer, Node.js/Electron ayrıcalıklarına doğrudan erişemiyor.
- [x] Renderer ile main arasındaki tüm yetkili iletişim dar kapsamlı preload API'si üzerinden yapılıyor.
- [x] Yeni sekme açma, sekme değiştirme, kapatma ve sıralama çalışıyor.
- [x] Adres çubuğu URL'yi doğrulayıp güvenli biçimde gezinme başlatıyor.
- [x] Sekme başlığı ve yükleme durumu arayüze aktarılıyor.
- [x] Sekme kapatıldığında ilgili `WebContentsView` ve listener'lar temizleniyor.
- [x] Temel güvenlik kontrolleri ve testler geçiyor.
- [x] README, mimari notlar ve bilinen sınırlamalar yazılmış.
- [x] GitHub'a Aşama 1 teslimi olarak push edilmiş (`feat/electron-core`).

## Klasörler

- `src/main/`: Ana pencere, `WebContentsView` sekme yöneticisi, URL/navigasyon politikası ve IPC handler'ları.
- `src/preload/`: `contextBridge` üzerinden sunulan dar kapsamlı `window.contextBrowser` API'si.
- `src/renderer/`: Sekme şeridi, adres çubuğu ve gezinme kontrollerini içeren izole uygulama arayüzü.
- `src/shared/`: Ortak IPC sözleşmeleri, argüman doğrulayıcıları ve güvenli loglama araçları.
- `tests/`: URL doğrulama, navigasyon/popup politikası, IPC doğrulama/yetkilendirme ve `TabManager` yaşam döngüsü testleri.
- `phases/phase-01-foundation/`: Aşama 1'in TODO listesi ve ortaklara devir notu.
- `docs/`: Mimari kararlar, güvenlik kontrol listesi ve Definition of Done.
- `AGENTS.md`: Ajan için depo çalışma kuralları.
