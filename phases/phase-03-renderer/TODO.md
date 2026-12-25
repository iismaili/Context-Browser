# Renderer görev sırası

## R01 — Sözleşme ve durum yönetimi
- [x] Mevcut devir notunu ve gerçek DTO tiplerini incele.
- [x] İstekleri ortak doğrulayıcılarla kontrol eden dar bridge adaptörü oluştur.
- [x] Başarı, hata, boş sonuç, iptal, sekme yaşam döngüsü ve eski yanıt kontrolünü kapsayan oturum yönetimi oluştur.
- [x] Deterministik motor ile renderer sözleşme testlerini yaz.
- [ ] Gerçek preload/IPC üzerinden uçtan uca arama — **BLOCKED**: main/preload entegrasyonu ve ekip IPC sözleşmesinin kesinleşmesi bekleniyor.

## R02 — Arama kullanıcı arayüzü
- [ ] Mevcut tarayıcı kontrollerini koruyarak arama modu, yükleme, iptal ve hata durumlarını tasarla.
- [ ] Arama oturumlarını mevcut sekme açma/kapatma/aktivasyon yaşam döngüsüne bağla.
- [ ] Native WebContentsView yerleşimiyle arayüzün çakışmamasını main ekibiyle doğrula.

## R03 — Bağlam haritası ve kaynaklar
- [ ] Düğüm ve sonuç filtreleme; erişilebilir klavye kontrolleri.
- [ ] Güvenli kaynak açma ve düğümden türetilmiş arama.

## R04 — Geçmiş ve ayarlar
- [ ] Çapraz bağlantı sayfalama.
- [ ] Sağlayıcı test durumları, kota ve cache paneli; kesinleşen IPC sözleşmesine göre.
- [ ] SQLite geçmişi ile entegrasyon — **BLOCKED**: ilgili ekip altyapısı.

## R05 — Teslim
- [ ] UI erişilebilirlik, performans ve güvenlik kontrolleri.
- [ ] Gerçek Electron üzerinden uçtan uca test.
- [ ] Ekip incelemesi için feature dalında PR; main'e kendiliğinden merge yok.
