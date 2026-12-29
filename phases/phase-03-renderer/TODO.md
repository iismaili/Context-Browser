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
- [x] R06/R07 feature dalına aktarım: PR #4, a8cee4b.
- [ ] Ekip IPC/SQLite sözleşme incelemesi.
- [ ] Dış sağlayıcı yapılandırması ve canlı test; dağıtım platformu QA.

Ayrıntı: [R06-INTEGRATION.md](R06-INTEGRATION.md).

## R07 — Graph-first arama
- [x] Açılış ekranı merkez arama formu ve grafik yüzeyi.
- [x] Kaynakların birincil sonuç grafiği; başlık, alan adı ve tek tıklamayla güvenli kaynak açma.
- [x] Koyu/açık tema, filtre, ikinci bağlam grafiği, yakınlaştırma ve kaydırma.
- [x] 0–20 kaynak geometrisi, native 20 kaynak ve tema smoke testleri.
- [x] R07 feature dalına aktarım: PR #4, a8cee4b.
- [ ] Dış sağlayıcıyla canlı kabul.

Ayrıntı: [R07-GRAPH-FIRST.md](R07-GRAPH-FIRST.md).

## R08 — Birleşik adres ve arama çubuğu
- [x] Sekmelerin altında tek satır gezinme, birleşik adres/arama alanı, grafik geçişi ve kontrol merkezi.
- [x] URL/sorgu ayrımı, tehlikeli protokol reddi ve sekme kapsamı.
- [x] Ayrı kontrol merkezi: araştırmaya dönüş, geçmiş, sağlayıcı ayarları ve kalıcı tema tercihi.
- [x] Grafik başlangıcı ve kaynak açma; web/grafik yüzeyine dönüş, yeni sekme ve tema kalıcılığı native QA.
- [x] Kullanıcı tasarım onayı ve R08 feature dalına aktarım: PR #5, 2cc6597; 89/89 kaynak dosyası staging ZIP doğrulaması.
- [ ] Dış arama sağlayıcılarıyla canlı kabul testi.

Ayrıntı: [R08-UNIFIED-TOOLBAR.md](R08-UNIFIED-TOOLBAR.md).

## R09 — Canlı sağlayıcı kabul hazırlığı

- [x] Varsayılan ağsız QA ile açık sağlayıcı seçimi gerektiren canlı kabul komutunu ayır.
- [x] Eksik/geçersiz sağlayıcı seçiminde istek göndermeden dur; yalnız seçilmiş sağlayıcıyı etkin bırak.
- [x] Native grafik, tek istek, cache hit ve SQLite tekrar açılışını yerel HTTP fixture ile doğrula.
- [ ] Kullanıcı/team tarafından seçilen gerçek sağlayıcı ile canlı kabul.
- [ ] Hedef Windows/macOS paket ve kurulum testi; ekip incelemesi.

Ayrıntı: [R09-PROVIDER-ACCEPTANCE.md](R09-PROVIDER-ACCEPTANCE.md).

- [x] R09 feature dalına aktarım: PR #7, 999b8b3; staging 92/92 eşleşti.

## R10 — SearXNG yerel operatör hazırlığı

- [x] Yerel, JSON etkin yapılandırma üretimi; rastgele secret, Git ignore, mevcut dosyayı koruma ve 3/3 izole Node testi.
- [ ] Docker kurulumu ve onaylı imaj digest'i kontrolü; gerçek yerel servis başlatma ve port izolasyonu — **KISMİ**: kullanıcı kendi bilgisayarında Docker ve SearXNG ekranının açıldığını bildirdi. Digest ve port izolasyon çıktıları ayrıca doğrulanmalı.
- [ ] Canlı R09 sağlayıcı kabulü; R10 full release:check ve hedef işletim sistemi paket/kurulum testi.
- [x] R10 kullanıcı onayıyla feature dalına aktarım: PR #8, eef6de1; staging 95/95 eşleşti.

Ayrıntı: [R10-SEARXNG-LOCAL.md](R10-SEARXNG-LOCAL.md).

## R11 — Gerçek arama

- [x] Kullanıcı, kendi bilgisayarında gerçek SearXNG sonuçlarının Context Browser grafiğinde göründüğünü bildirdi (manuel ürün kontrolü).
- [ ] `R09_PROVIDER_ACCEPTANCE_PASS` çıktısıyla otomatik canlı arama, cache ve SQLite kabulünü belgele.
- [ ] Hedef Windows/macOS paket kurulumu ve ekip sözleşme incelemesi.

## R12 — Yerel başlatma ve kabul kolaylığı

- [x] Manuel ortam değişkeni gerektirmeyen, yalnız loopback SearXNG kullanan başlatma komutu; mevcut IPC ve grafik mimarisi korunur.
- [x] Sorgusuz yerel HTTP erişim kontrolü, 3 saniye sınırı, redirect reddi, diğer arama sağlayıcılarının child process ortamından çıkarılması.
- [x] Açık opt-in canlı kabul komutu; mevcut R09 native testi kullanılır.
- [x] Yeni 10/10 + R10 3/3 bağımsız Node testi; `release:check` bu testleri de içerir.
- [ ] Tüm bağımlılıklarla release:check ve hedef Windows'ta gerçek başlatma/kabul (bu çalışma ortamında npm paketi önbelleği ve Docker yok).
- [x] Kullanıcı incelemesi ve R12 feature dalına aktarım: PR #9, `cde6c0a`.

Ayrıntı: [R12-LOCAL-LAUNCH.md](R12-LOCAL-LAUNCH.md).

## R13 — Arama kalitesi ve bağlamsal bağlantılar

- [x] Doğrulanmış kaynaklarda sorguya göre yerel sıralama, 100 aday/20 sonuç sınırı ve temkinli URL kimliği.
- [x] TF-IDF kümelerinde etiket desteği, eşitlikte dengeli atama ve güçlü ortak kaynak köprüleri; mevcut grafik sözleşmesi korunur.
- [x] Haritalar arası ortak kaynak kimliğini aynı kuralla karşılaştır.
- [x] 14/14 odaklı Node TypeScript senaryosu ve 13/13 yerel başlatma testi (ayrıntılar teknik notta).
- [ ] Tam Vitest, typecheck, lint, format, release build ve native canlı kabul.
- [ ] Gerçek SearXNG aday kümesinde etiketli arama kalitesi karşılaştırması.
- [x] R13 kullanıcı onayıyla feature dalına aktarım: PR #10, `cc552a5`; staging 101/101 eşleşti.

Ayrıntı: [R13-SEARCH-QUALITY.md](R13-SEARCH-QUALITY.md).


## R14 — Arama kalitesi değerlendirme aracı

- [x] Aynı sağlayıcı havuzunda R13 yeniden sıralamasını sağlayıcı sırasıyla karşılaştıran bağımsız Node 24 QA aracı.
- [x] Sıra bilgisi içermeyen manuel ilgi etiketleri, P@10 ve nDCG@10.
- [x] Gerçek TF-IDF ortak kaynak ilişkileri, bütünlük ve ayrı köprü isabeti değerlendirmesi.
- [x] Açık opt-in, sabit genel sorgular, loopback, yanıt sınırı ve Git dışı yerel inceleme dosyaları.
- [x] 16/16 R14 Node testi, 14/14 R13 odaklı ve 13/13 yerel kurulum regresyonu.
- [ ] Gerçek SearXNG canlı yakalama ve insan etiketleme; tam release/native kontrolü.
- [x] R14 kullanıcı onayıyla feature dalına aktarım: PR #11, `9b891db`; staging 104/104 eşleşti.

Ayrıntı: [R14-QUALITY-REVIEW.md](R14-QUALITY-REVIEW.md).


## R15 — Sıralama ve bağlam optimizasyonu

- [x] Tam sözcük önceliği, kısıtlı Türkçe ek ve şapka varyantı kanıtı, birleşik alan kapsaması; R13 karşılaştırma seçeneği.
- [x] TF-IDF bağlamlarda gerçek kelime çiftleri, CTA gürültüsü dışlama, tek hesaplanan simetrik çift kanıtı ve benzersiz son etiket.
- [x] R14 ölçüm aracında şema 2 ile aynı havuzda sağlayıcı/R13/R15; eski şema 1 puanlama korunur.
- [x] 13 R15 + 14 R13 odaklı TypeScript, 19 QA ve 13 yerel kurulum Node testi; toplam 59/59.
- [ ] Gerçek SearXNG insan etiketli kalite karşılaştırması, tam release ve Windows native kabul.
- [ ] R15 kullanıcı incelemesi ve feature dalına aktarım onayı.

Ayrıntı: [R15-CONTEXT-OPTIMIZATION.md](R15-CONTEXT-OPTIMIZATION.md).
