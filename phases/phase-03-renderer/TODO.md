# Renderer görev sırası

## R01 — Sözleşme ve durum yönetimi
- [x] Mevcut devir notunu ve gerçek DTO tiplerini incele.
- [x] İstekleri ortak doğrulayıcılarla kontrol eden dar bridge adaptörü oluştur.
- [x] Başarı, hata, boş sonuç, iptal, sekme yaşam döngüsü ve eski yanıt kontrolünü kapsayan oturum yönetimi oluştur.
- [x] Deterministik motor ile renderer sözleşme testlerini yaz.
- [ ] Gerçek preload/IPC üzerinden uçtan uca arama — **BLOCKED**: main/preload entegrasyonu ve ekip IPC sözleşmesinin kesinleşmesi bekleniyor.

## R02 — Arama kullanıcı arayüzü
- [x] Mevcut tarayıcı kontrollerini koruyarak kompakt arama modu, yükleme, iptal, boş sonuç ve hata/tekrar deneme durumlarını geliştir.
- [x] Arama oturumlarını mevcut sekme açma/kapatma/aktivasyon yaşam döngüsüne bağla.
- [x] Ortak tam ekran sonuç bileşenleri, grafik odaklı bağlam görünümü, kaynak listesi, duyarlı açık/koyu tema ve offline önizleme hazırla.
- [x] Birim testleri, Chromium arayüz önizlemesi ve kompakt panelin bridge durumlarını doğrula.
- [ ] Tam ekran sonuç yüzeyini native WebContentsView yerleşimi ve gerçek IPC ile bütünleştir — **BLOCKED**: main/preload ekibiyle sözleşme ve yerleşim doğrulaması bekleniyor.

## R03 — Bağlam haritası ve kaynaklar
- [x] Düğüm ve kaynak metin filtreleri; seçilebilir düğümler, gerçek ortak kaynak bağlantıları ve erişilebilir klavye kontrolleri.
- [x] Güvenli kaynak açma adaptörü ve düğümden türetilmiş arama; sekmeye özel geri dönüş ve sınırlandırılmış keşif geçmişi.
- [x] Offline interaktif harita, iki seviyeli örnek keşif, birim testleri ve Chromium doğrulaması.
- [ ] Tam görsel haritayı ve gerçek alt arama çağrılarını native Electron yüzeyine bağla — **BLOCKED**: R02 için de geçerli main/preload ve yerleşim bağımlılığı.

## R02/R03 — Graph Studio tasarım revizyonu

- [x] Kart ağırlıklı sonuç düzenini sorgu, bağlam ve kaynak noktalarından oluşan bağlantılı bilgi ağına dönüştür.
- [x] Gerçek kaynak üyeliklerini çiz; aynı kaynağı birden fazla bağlama tek düğümle bağla.
- [x] Yakınlaştırma, uzaklaştırma, kaydırma, düğüm sürükleme, ortalama ve düzen sıfırlama ekle.
- [x] Özgün koyu/açık renk paleti, kaynak ayrıntı paneli ve mobil bağlam seçicisi.
- [x] Model testleri, TypeScript, lint, format ve derleme kontrolleri.
- [ ] Tam ekran grafiğin gerçek Electron/IPC entegrasyonu — **BLOCKED**: mevcut ekip bağımlılığı devam ediyor.

## R04 — Geçmiş ve ayarlar
- [x] `history.crossLinks` üzerinden doğrulanmış imleçli sayfalama; önceki/sonraki sayfa, boş/hata/bekleme durumları, döngü ve geç yanıt kontrolü.
- [x] Oturum içi sınırlı araştırma geçmişi, harita ve bilinen hedef kavramı yeni arama çağrısı olmadan açma.
- [x] `settings.testConnection` üzerinden altı sağlayıcının yapılandırma, bağlantı, gecikme, yedek mod ve yanıtla gelen kota durumları.
- [x] Cache paneli; deterministik motor ölçümlerinin açıkça etiketlenmiş offline önizlemesi ve üretimde eksik bağlantı durumu.
- [ ] Canlı çapraz bağlantı/sağlayıcı testleri — **BLOCKED**: gerçek main/preload IPC bağları bekleniyor.
- [ ] Canlı cache istatistikleri, cache temizleme ve bağımsız kota sorgulama — **BLOCKED**: bu işlemlerin preload/IPC sözleşmesi kesinleşmedi.
- [ ] Kalıcı SQLite geçmişi, kayıtlı haritaları kimlikle getirme ve sağlayıcı yapılandırma değişiklikleri — **BLOCKED**: ilgili ekip altyapısı ve yetkilendirilmiş sözleşme.

## R05 — Teslim
- [x] Renderer yanıt projeksiyonu, istek kapsamı, süre sınırı, geç yanıt ve URL/girdi güvenliği; regresyon testleri.
- [x] SVG çizim iş yükü azaltma, sınırlı/WeakMap metin indeksi, geçersiz grafik koordinatı ve gizli düğümlerin erişilebilirlik kontrolü.
- [x] Kilitli bağımlılık taraması, üretim boyut bütçeleri, CSP ve demo/sourcemap izolasyonu.
- [x] Gerçek Electron native kabuk testi: preload/IPC, sekmeler, navigasyon, sandbox ve kapanış; kapanışta native view yaşam döngüsü ve geç layout IPC düzeltmesi.
- [x] TypeScript, Vitest, ESLint, Prettier, üretim build ve offline önizleme doğrulaması; ekip devir notu.
- [ ] Gerçek motor araması, çapraz bağlantı/ayarlar ve SQLite ile tam Electron uçtan uca test — **BLOCKED**: ilgili IPC/yerleşim/SQLite sözleşmeleri bekleniyor.
- [ ] Feature dalını GitHub'a aktarma ve ekip PR incelemesi — **BLOCKED**: uzak dal bağlantısı ve açık aktarım onayı gerekir; main'e kendiliğinden merge yok.
