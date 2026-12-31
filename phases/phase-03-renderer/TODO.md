# Renderer görev sırası

## R01 — Sözleşme ve durum yönetimi
- [x] Mevcut devir notunu ve gerçek DTO tiplerini incele.
- [x] İstekleri ortak doğrulayıcılarla kontrol eden dar bridge adaptörü oluştur.
- [x] Başarı, hata, boş sonuç, iptal, sekme yaşam döngüsü ve eski yanıt kontrolünü kapsayan oturum yönetimi oluştur.
- [x] Deterministik motor ile renderer sözleşme testlerini yaz.
- [x] Gerçek preload/IPC üzerinden uçtan uca arama — **R06**: yerel entegrasyon ve native QA tamamlandı; ekip incelemesi bekliyor.

## R02 — Arama kullanıcı arayüzü
- [x] Mevcut tarayıcı kontrollerini koruyarak kompakt arama modu, yükleme, iptal, boş sonuç ve hata/tekrar deneme durumlarını geliştir.
- [x] Arama oturumlarını mevcut sekme açma/kapatma/aktivasyon yaşam döngüsüne bağla.
- [x] Ortak tam ekran sonuç bileşenleri, grafik odaklı bağlam görünümü, kaynak listesi, duyarlı açık/koyu tema ve offline önizleme hazırla.
- [x] Birim testleri, Chromium arayüz önizlemesi ve kompakt panelin bridge durumlarını doğrula.
- [x] Tam ekran sonuç yüzeyini native WebContentsView yerleşimi ve gerçek IPC ile bütünleştir — **R06**: native tam ekran yerleşim yerel olarak doğrulandı.

## R03 — Bağlam haritası ve kaynaklar
- [x] Düğüm ve kaynak metin filtreleri; seçilebilir düğümler, gerçek ortak kaynak bağlantıları ve erişilebilir klavye kontrolleri.
- [x] Güvenli kaynak açma adaptörü ve düğümden türetilmiş arama; sekmeye özel geri dönüş ve sınırlandırılmış keşif geçmişi.
- [x] Offline interaktif harita, iki seviyeli örnek keşif, birim testleri ve Chromium doğrulaması.
- [x] Tam görsel haritayı ve gerçek alt arama çağrılarını native Electron yüzeyine bağla — **R06**: alt arama ve native harita doğrulandı.

## R02/R03 — Graph Studio tasarım revizyonu

- [x] Kart ağırlıklı sonuç düzenini sorgu, bağlam ve kaynak noktalarından oluşan bağlantılı bilgi ağına dönüştür.
- [x] Gerçek kaynak üyeliklerini çiz; aynı kaynağı birden fazla bağlama tek düğümle bağla.
- [x] Yakınlaştırma, uzaklaştırma, kaydırma, düğüm sürükleme, ortalama ve düzen sıfırlama ekle.
- [x] Özgün koyu/açık renk paleti, kaynak ayrıntı paneli ve mobil bağlam seçicisi.
- [x] Model testleri, TypeScript, lint, format ve derleme kontrolleri.
- [x] Tam ekran grafiğin gerçek Electron/IPC entegrasyonu — **R06**: native QA geçti.

## R04 — Geçmiş ve ayarlar
- [x] `history.crossLinks` üzerinden doğrulanmış imleçli sayfalama; önceki/sonraki sayfa, boş/hata/bekleme durumları, döngü ve geç yanıt kontrolü.
- [x] Oturum içi sınırlı araştırma geçmişi, harita ve bilinen hedef kavramı yeni arama çağrısı olmadan açma.
- [x] `settings.testConnection` üzerinden altı sağlayıcının yapılandırma, bağlantı, gecikme, yedek mod ve yanıtla gelen kota durumları.
- [x] Cache paneli; deterministik motor ölçümlerinin açıkça etiketlenmiş offline önizlemesi ve üretimde eksik bağlantı durumu.
- [ ] Canlı çapraz bağlantı/sağlayıcı testleri — **R06**: gerçek IPC ve yerel HTTP fixture ile doğrulandı; canlı dış sağlayıcı bekliyor.
- [ ] Canlı cache istatistikleri, cache temizleme ve bağımsız kota sorgulama — **R06**: cache stats/clear bağlandı; bağımsız kalıcı kota sorgusu bekliyor.
- [ ] Kalıcı SQLite geçmişi, kayıtlı haritaları kimlikle getirme ve sağlayıcı yapılandırma değişiklikleri — **R06**: SQLite liste/map çözümü doğrulandı; canlı sağlayıcı yapılandırması ve ekip sözleşme incelemesi bekliyor.

## R05 — Teslim
- [x] Renderer yanıt projeksiyonu, istek kapsamı, süre sınırı, geç yanıt ve URL/girdi güvenliği; regresyon testleri.
- [x] SVG çizim iş yükü azaltma, sınırlı/WeakMap metin indeksi, geçersiz grafik koordinatı ve gizli düğümlerin erişilebilirlik kontrolü.
- [x] Kilitli bağımlılık taraması, üretim boyut bütçeleri, CSP ve demo/sourcemap izolasyonu.
- [x] Gerçek Electron native kabuk testi: preload/IPC, sekmeler, navigasyon, sandbox ve kapanış; kapanışta native view yaşam döngüsü ve geç layout IPC düzeltmesi.
- [x] TypeScript, Vitest, ESLint, Prettier, üretim build ve offline önizleme doğrulaması; ekip devir notu.
- [ ] Gerçek motor araması, çapraz bağlantı/ayarlar ve SQLite ile tam Electron uçtan uca test — **R06**: gerçek Electron yerel HTTP fixture ve SQLite QA geçti; dış servis testi bekliyor.
- [x] R05 GitHub feature dalı fb809f3 ve PR #3 merge (ef18a81) doğrulandı.

## R06 — Native entegrasyon
- [x] Main/preload arama, türetme, iptal, history ve test bağlantısı; yetkili sender/argüman doğrulamaları.
- [x] Native tam ekran Graph Studio ve web moduna dönüş.
- [x] SQLite son 40 harita, geçmiş geri yükleme ve bellek cache ölçüm/temizleme.
- [x] Yerel HTTP sağlayıcı fixture, gerçek Electron ve SQLite, negatif güvenlik testleri.
- [ ] Ekip IPC/SQLite incelemesi ve R06 feature dalına aktarım (açık push onayı).
- [x] Yerel SearXNG (`127.0.0.1:8888`) üzerinden canlı `search.run` (30 Aralık 2026).
- [ ] Brave ve SerpApi ile canlı test; dağıtım platformu QA.

Ayrıntı: [R06-INTEGRATION.md](R06-INTEGRATION.md).

## R07 — Graph-first arama
- [x] Açılış ekranı merkez arama formu ve grafik yüzeyi.
- [x] Kaynakların birincil sonuç grafiği; başlık, alan adı ve tek tıklamayla güvenli kaynak açma.
- [x] Koyu/açık tema, filtre, ikinci bağlam grafiği, yakınlaştırma ve kaydırma.
- [x] 0–20 kaynak geometrisi, native 20 kaynak ve tema smoke testleri.
- [ ] Ekip dalı aktarımı ve dış sağlayıcıyla canlı kabul.

Ayrıntı: [R07-GRAPH-FIRST.md](R07-GRAPH-FIRST.md).

## R08 — Birleşik adres ve arama çubuğu
- [x] Sekmelerin altında tek satır gezinme, birleşik adres/arama alanı, grafik geçişi ve kontrol merkezi.
- [x] URL/sorgu ayrımı, tehlikeli protokol reddi ve sekme kapsamı.
- [x] Ayrı kontrol merkezi: araştırmaya dönüş, geçmiş, sağlayıcı ayarları ve kalıcı tema tercihi.
- [x] Grafik başlangıcı ve kaynak açma; web/grafik yüzeyine dönüş, yeni sekme ve tema kalıcılığı native QA.
- [ ] Kullanıcı tasarım onayı ve R08 feature dalına aktarım.
- [ ] Dış arama sağlayıcılarıyla canlı kabul testi.

Ayrıntı: [R08-UNIFIED-TOOLBAR.md](R08-UNIFIED-TOOLBAR.md).

## PR #13 seçici deneme
- [x] Çift sorguyu koruyan sıralama, URL tekilleştirme, TF-IDF bağlantıları ve canlı Bartın denemesi [raporlandı](../../docs/PR13-TEST.md).
- [x] Dalın beklediği türle uyuşmayan sayfa yanıtlarını ve kaynak çeşitliliğini ayrıca değerlendir.
- [x] Dal okunurken siteler arası ad eşleşmelerini ve ilerlemeyi göster. İlk cevap ve tamamlanma sürelerini [kaydet](../../docs/PR13-TEST.md).
- [x] Aday bazlı yerel ek arama, ikinci kaynak kanıtı, hareket tercihlerine duyarlı düğüm geçişi ve ilerleme göstergesi [denendi](../../docs/PR13-TEST.md).
- [x] Kaynak ayıklama, okuma ve aday kontrolü için grafikte canlı durum şeridi, hareketli bağlantılar ve aktif düğüm halkası. Büyütülmüş görünüm ve azaltılmış hareket Electron'da kontrol edildi.
- [x] Tek kelimelik aramalarda tekrar eden siteleri çeşitlendir ve eşleşen konu sayfalarını koru. Haberler dalı canlı denemesi [raporlandı](../../docs/PR13-TEST.md).
- [x] Dal önizlemesi, seçimle bağımsız arama, site sayfalaması ve küçük etkinlik göstergesi [denendi](../../docs/PR13-TEST.md).
- [x] Bağlam dalı açıldığında ana sorgu, seçilen düğüm ve yeni bulunan siteleri aynı grafik düzeninde göster.
