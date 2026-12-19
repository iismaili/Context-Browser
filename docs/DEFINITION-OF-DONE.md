# Aşama 1 — Definition of Done

## Fonksiyonel
- Uygulama açılır ve kapanır.
- İlk sekme oluşturulur.
- Birden fazla sekme açılır, aktif sekme değişir, sıralanır ve sekme kapatılır.
- Adres çubuğundan HTTP(S) sayfasına gidilir.
- Geri, ileri ve yenile kontrolleri çalışır.
- Sayfa başlığı ve yükleme göstergesi güncellenir.
- Aktif `WebContentsView` pencerenin doğru alanına yerleşir; pencere yeniden boyutlandığında bounds güncellenir.

## Güvenlik
- Renderer ayrıcalıklı API'lere doğrudan erişemez.
- Preload API'si dar kapsamlıdır.
- IPC doğrulaması ve navigasyon politikası test edilmiştir.
- Popup, tehlikeli URL şeması ve beklenmeyen navigasyon senaryoları kontrol edilmiştir.

## Mühendislik
- TypeScript strict, lint, typecheck ve testler geçer.
- Lockfile depoya eklenir.
- README kurulum/çalıştırma adımlarını içerir.
- Mimari ve güvenlik kararları belgelenir.
- Bilinen sorunlar ve sonraki aşamaya devredilecek arayüzler yazılır.

## Teslim
- [ ] Temiz klonda kurulum doğrulandı.
- [x] Aşama 1 TODO listesi güncellendi.
- [x] Git commit geçmişi anlamlı ve küçük commitlerden oluşuyor.
- [x] GitHub'a push edildi. (`feat/electron-core`)
- [x] Ortaklar için kısa devir notu hazırlandı.
