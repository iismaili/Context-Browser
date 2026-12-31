# PR #13 denemesi

Yerel dal `codex/pr13-selective` temel olarak `877c608` kullanıyor. Asıl çalışma klasöründeki `4743c2d` aynı dosya ağacına sahip. Yusuf’un `751e252` sürümünden Türkçe sözcük varyantları, takip parametrelerinden bağımsız kaynak kimliği, TF-IDF ağırlıkları, ortak kaynak bağlantıları ve ölçüm araçları taşındı. Mevcut konu adları, çift sorgu, sayfa analiz servisi ve arayüz korundu. Yeni bir IPC yetkisi veya dış servis eklenmedi. Adres kimliği gezinme adresini değiştirmez.

## Deneme ve geri dönüş

Bu klasörde `sh scripts/try-pr13.sh` çalıştırın. Deneme sürümü kalıcı bir ayrı profil kullanır. İlk açılışta kurulum kontrolünü seçin. Kurulu sürümü önceden açmak gerekmez. Ayrı bir kopyada önce npm ci ve npm run build:release gerekir.

## Bartın'da ne yenir?

İlk denemede tam ifade eşleşmeleri alternatif sorgu sonuçlarını geriye itti. Yöresel mutfak kayboldu. Çift sorguda önce mevcut konu sıralamasına göre en fazla 20 benzersiz kaynak seçiliyor, ardından yeni puanlama uygulanıyor. İzmir örneği bu davranışı sınar.

Son karşılaştırmada iki sorgunun 64 ve 41 ham kaydı bir defa alınarak iki sürüme aynı yanıtlar verildi. İkisinde de 18 alan adından aynı 20 URL, 7 dal ve sıfır ortak dal bağlantısı çıktı. İlk beş içinde restoran veya mekân başlıklı sayfa sayısı 0'dan 3'e yükseldi. Bu gözlem genel doğruluğu ölçmez.

| Dal | Eski | Deneme |
| --- | ---: | ---: |
| Yöresel mutfak | 5 | 5 |
| Restoranlar ve mekânlar | 4 | 4 |
| Neyi meşhur | 4 | 4 |
| Yemek tarifleri | 2 | 2 |
| Yerel ürünler ve hediyelikler | 1 | 1 |
| Hizmet ve şirketler | 1 | 1 |
| Diğer sonuçlar | 3 | 3 |

Ayrı canlı Electron koşusunda ilk sonuçlar 1,37 sn, grafik 1,43 sn, ayıklama sonrası gözlem 12,1 sn sürdü. Üç sayfa gizlendi. Restoran dalı tıklamadan yaklaşık 14,2 sn sonra 2 sayfadan 8 cevap gösterdi. Görünen sekiz etiket de nelerimeshur.com kaynağındandı. Çakraz ve Mugada Sahili işletme adı değil. Sayfa yanıtlarının tür kontrolü hâlâ gerekli. Ölçümler tek koşudan, yerel servis önbellekleri temizlenmedi.

## Kontroller

- npm run release:check — 306 test, tip, lint, biçim, derleme ve paket içeriği kontrolü geçti.
- CONTEXT_BROWSER_QA_HEADLESS=1 CONTEXT_BROWSER_SERVICES=off npm run test:electron — yerel arayüz ve entegrasyon geçti.
- Node 24 ile npm run test:search-quality — 19 test geçti. Sentetik köprü örneği, uygulamanın belge olarak sınıflandırdığı /doc/ yerine nötr /p/ yolunu kullanıyor. Canlı ölçüm aracı mevcut 8888 portuna uyarlandı.

## Dal yanıtları ve yayıncı çeşitliliği

0739510 sürümünde konu, modelin sorusuna parantez içinde ekleniyordu. Bir listedeki ilişkisiz adlar ve kısa arama özetleri cevap olabiliyordu. Yeni akışta özgün soru ve dal ayrı verilir. Yer kapsamı kontrolünden geçen adayların her biri kendi adı ve alıntısıyla değerlendirilir. Modelin açıkça onaylamadığı adlar ve sayfada bulunmayan adlar elenir. Belirli bir dalda arama özeti tek başına isim üretmez. Bu tercih erişilemeyen sayfalardaki geçerli isimleri de dışarıda bırakabilir. Önbellek anahtarı yenilendi. Sayfa silme eski ve yeni sürümü kapsar.

SearXNG, özel adı ayrıştırabildiğinde ve yayıncı tekrarları bulunduğunda en fazla bir ek arama yapabilir. Arama terimleri kullanıcının yazdığı ad ve mevcut dal başlığından gelir. Sayfa metinleri gönderilmez. Ek isteğin süresi en fazla 3,5 saniyedir. Başarısızlık halinde ilk liste korunur. Yeni adaylar aynı konuya ait olmalı ve başlıkta aranan adı taşımalıdır. En fazla üç sonuç değişir. Farklı siteler okuma sırasında önce gelir. Farklı alan adları bağımsız doğrulama garantisi vermez.

Deneme başlatıcısı mevcut servis yöneticisini kullanır. Kurulu tarayıcıyla çakışmaması için yanıt motoru 18767 portunda ve deneme profiline ait önbellekle çalışır. Kurulu tarayıcı ve IPC sözleşmesi değişmez.

Genel alaka filtresinin dar başlıkları kaybetmesini önlemek için aynı daldaki iki farklı sitede soru başlıkta geçiyorsa ve en az biri ilgili sayıldıysa, aranan adı ve dalın ilk sözcüğünün kökünü başlıkta birlikte taşıyan sonuçlar tekrar okumaya alınır. Bu sezgisel işlem bir doğruluk garantisi değildir.

Son canlı Bartın denemesinde yeni profil ve boş yanıt önbelleği kullanıldı. İlk 20 kaynak 3,35 sn, 7 dal 3,41 sn, ayıklama sonrası gözlem 12,66 sn sürdü. Restoranlar ve mekânlar seçildikten 34,96 sn sonra altı site üzerinden 14 isim gösterildi. Dört isim nelerimeshur.com, on isim menuburada.com sayfasından geldi. Diğer dört sitenin özetlerinden aday alınmadı. Çakraz, Mugada Sahili ve meşhur lezzet durakları görünmedi. Amasra Sofrası ve Ağlayan Ağaç Cafe de elendi. İşletmelerin faal olduğu veya her ismin iki sitede geçtiği doğrulanmadı. Canlı aramalarda sayfalar değişebildiğinden süre ve kapsam önceki denemeyle birebir kıyaslanamaz.

Deneme dalında 309 uygulama testi, 121 Python testi, release:check ve başsız Electron kontrolleri geçti.

## Aşamalı sonuçlar ve siteler arası ad karşılaştırması

Önceki sürümde her sayfa tamamlandığında grafiğe cevaplar ekleniyor, aynı yayıncının farklı sayfaları ayrı kaynak sayılabiliyordu. Okuma sırasında artık taranan sayfa sayısı, cevap sayısı ve birden fazla sitede eşleşen ad sayısı güncellenir. Eşleşen adlar öne taşınır. Kaynakları incelemek için grafiğin üstündeki ada tıklanabilir. Yeni arama isteği, IPC kanalı veya kalıcı veri alanı eklenmedi.

Karşılaştırma, dal için okunmuş sayfalardan modelin kabul ettiği adlarla sınırlı. Türkçe büyük/küçük harf, boşluk ve noktalama farkları giderilir. Yakın yazımlar grafikte gruplanabilir ama tek başına eşleşme oluşturmaz. Arama özeti, aynı alan adı, görülen ana alanın alt alanı ve adın kendisinden en az 32 karakter uzun aynı normalize alıntı yeni destek sayılmaz. Farklı alan adları bağımsız yayıncı veya aynı fiziksel işletme garantisi vermez. Adres, güncel faaliyet ve özellikler doğrulanmaz.

### Canlı ölçüm

SearXNG, Qwen 2.5 7B, ayrı Electron profili ve boş cevap önbelleği ile “Bartın'da ne yenir?” arandı. İlk 20 sonuç 1,83 sn, sekiz dal 1,90 sn, genel ayıklama sonrası gözlem 14,66 sn sürdü. Ayıklama tamamlandıktan sonra restoran dalına tıklandı. İlk dört ad 9,36 sn içinde göründü. Altı sayfanın değerlendirmesi 35,18 sn sürdü. nelerimeshur.com dört, menuburada.com on ad üretti. İki sitede birden eşleşen ad bulunmadı. Önceki 34,96 sn ölçümü ayrı bir canlı koşudur. İlk cevabın önceki süresi kaydedilmedi.

Kontrollü testte ilk sayfanın cevabı diğer sayfa beklenirken görüldü. İkinci site aynı adı verince eşleşme sayısı ve sıralama değişti. Özetler, alt alan adları, uzun kopya alıntılar ve benzer yazımlar ayrıca sınandı.

## Aday bazlı otonom doğrulama

Önceki karşılaştırma sadece ilk altı sayfada çıkarılan adları görebiliyordu. Seçilen konunun ilk 20 adından tek siteye dayananlar artık ayrı araştırılabiliyor. [GPT Researcher](https://github.com/assafelovic/gpt-researcher) paralel görevleri, [STORM](https://github.com/stanford-oval/storm) takip sorularını değerlendirmek için incelendi. Bu projelerden kod veya bağımlılık alınmadı.

### Sözleşme ve sınırlar

- Mevcut cevap isteğine isteğe bağlı aday sırası eklendi. Arayüz araştırılacak adresi veya arama metnini belirlemez. Ana süreç harita, düğüm ve kaynak üyeliğini kontrol eder. Yerel cevap servisi /verify için adayı sayfanın kayıtlı cevaplarından bulur. Eski istek biçimi çalışır.
- Otomatik ek sorgular 127.0.0.1 üzerinde 8888 portundaki SearXNG için etkin. Adayın adı ile sorgu kapsamı arama motorlarına gidebilir. Alıntılar yerel modelde işlenir. En fazla üç eşzamanlı aday ve aday başına en çok üç farklı ek yayıncı denenir. Engellenen adresler ve ilk yayıncı yönlendirmelerde de elenir. Yayıncı karşılaştırması alan adı parçalarını kullanan bir kestirimdir.
- Adın ikinci sayfada bulunması, tür ve kapsamın modelce desteklenmesi ve açık çelişki görülmemesi aranır. Eşleşme aynı şubeyi, hizmet durumunu veya işletmenin faal olduğunu kanıtlamaz. Eşleşme bulunamaması yanlışlık anlamına gelmez.
- Okuma ve doğrulama ilerlemesi ayrı gösterilir. Yeni düğümler kısa süre içinde belirir. Azaltılmış hareket tercihi bu efekti kapatır. Kontrol sonucunu görmek için üstteki isimlere tıklanabilir.

### Canlı Bartın ölçümü

Ayrı Electron profili ve boş yanıt önbelleği, Qwen 2.5 7B. İlk 20 sonuç 1,83 sn, altı dal 1,91 sn, ayıklama sonrası gözlem 10,14 sn. Bundan sonra restoran dalı açıldı. Dal tıklamasından itibaren ilk dört ad 8,36 sn, on adayın kontrolüne geçiş 33,15 sn, ilk eşleşme 37,86 sn, tamamlanma 54,45 sn. İlerleme örneklemesi yaklaşık yarım saniye aralıklı. Önceki denemelerdeki arama havuzu farklıydı. Bu koşu genel bir doğruluk veya performans ölçütü değildir.

- Günbatımı Balık Restoran — [Nerdeyiyelim](https://nerdeyiyelim.com/m/R3rqpOPZzx1VIYMChqjO)
- Türkan Hanımın Yeri — [İlçemde](https://ilcemde.com/kafe/bartin/amasra/turkan-hanimin-yeri/)
- Pizza House Bartın — [Yemekle](https://www.yemekle.com/en/bartin/kopru/restoran/pizza-house-bartin-kemer-kopru-bartin)
- Ece Cafeterya — [Restaurant Guru](https://restaurantguru.com/Ece-Cafeterya-Bartin)

## Tek kelimelik sorgularda yayın çeşitliliği

İlk arama tek kelimeyse başlığında hem arama sözcüğü hem dal terimi bulunan gruplar incelenir. Aynı sitenin tekrar ettiği sayfaların yerini farklı sitelerden sonuçlar alabilir. SearXNG üzerinde sorgu ve hazır kategori adıyla en fazla bir ek istek yapılır. Süre sınırı üç saniyedir. Arama başarısız olursa ilk liste korunur. Ek sitelerin ana sayfaları önceliklidir. Genel sınır 20 sonuç olarak korunur. Ad çıkarılmayan Haberler gibi gruplar da bu aramaya katılır.

Alaka filtresi tek kelimelik aramada başlığında hem konu hem dalı taşıyan sayfaları ve adresi ile başlığı sorguyla eşleşen ana sayfaları korur. Dar sorgularda bu koruma uygulanmaz. Sayfaların aynı ada sahip farklı konuları ele alma ihtimali vardır.

Canlı Electron denemesinde “bartın” sorgusu 1,40 saniyede ilk grafiği verdi. 10,84 saniyede filtreleme bitti. 20 sonuçtan 18 tanesi görünür kaldı. Haberler dalında altı farklı site korundu. Yayıncı listesi arama sağlayıcısına göre değişebilir. Tüm yerel yayıncıların bulunacağı garanti edilmez.

### Dal araştırması

Ana grafiği değiştirmeden dalın kendi kaynaklarını bulmak için mevcut türetilmiş arama isteğine isteğe bağlı bir `branch` bayrağı eklenir. Ana süreç sorgu ve etiketi kayıtlı haritadan alır. Arka plan işlemi ayrı önbellek kullanır ve geçmişe yazılmaz. Dal seçimi arama hizmetine konu ve dal adından üretilen sorgular gönderir.

Bağlam grafiği her konuda en fazla üç farklı siteyi öne çıkarır. Sonuç grafiği tüm ilk sonuçları korur. Dala tıklanınca mevcut siteler hemen görünür. SearXNG, dalın adına göre iki veya üç paralel sorgu çalıştırır. Her isteğin süresi en fazla 3,5 saniyedir. Başarılı yanıtlar ilk sitelerle birleştirilir. Yeni arama en fazla 20 site getirir. Birleşim 20’yi aşarsa ikinci sayfa açılabilir. Adresler www öneki çıkarıldıktan sonra ana makine adına göre tekilleştirilir. Aynı yayıncının farklı alan adları ayrı sayılabilir. Sonuçlar açık harita için bellekte tutulur. Okunan yanıtlar varsa Yanıtlar düğmesiyle açılır.

Canlı Electron denemesinde yeni profilde “bartın” araması 1,423 saniyede ilk bağlam grafiğini verdi. Haberler önizlemesinde üç site vardı. Dala tıkladıktan 29 ms sonra yedi site, 652 ms sonra 20 farklı site göründü. Yeniden açılması 40 ms sürdü. Bu süreler grafik verisinin gelmesini ölçer. Ana aramanın alaka kontrolü ve animasyonlar daha sonra bitebilir. Arama hizmetinin önbelleği sıfırlanmadı. Önceki denemede ilk grafik 5,949 saniye sürdü. Başlık ve alan adlarına göre 10 yerel yayın adayı görüldü. Diğer sonuçlar ulusal yayınları, haber derlemelerini ve bir dernek sayfasını da içerir. Yayıncı kimlikleri bağımsız doğrulanmadı.

Ayrı bir Electron denemesinde 25 yapay site ile 20 + 5 sayfalama ve geri dönüş kontrol edildi. İzmir ve Konya birim testleri farklı konu, kısmi hata, tekrarlanan alan adı ve kamu duyurularını kapsar.

## Tek tıklamalı kurulum

Kurulum için yalnızca yerel bir pencere ve ona ait sınırlı komutlar kullanılır. Ana tarayıcının ve ziyaret edilen sitelerin yetkileri değişmez. Kurulacak sürümleri, yolları ve indirme adreslerini ana süreç belirler. Hazır programlar korunur. Yeni araçlar profil altında hazırlanır. Başarıdan sonra hizmet tanımları yenilenir. Bu sayede kurulumdan sonra tarayıcıyı yeniden başlatmak gerekmez.

Fedora x86-64 denemesinde SearXNG arşivi gerçek bağlantıdan alındı. Temiz profil testi iptal ve yeniden deneme sonrasında tamamlandı. Ayrı arama sunucusunda “bartın” sorgusu 48 ham sonuç verdi. Ollama 0.40.26 arşivi 525.987.840 baytta kesildi ve aynı noktadan devam etti. İki arşiv de uygulamanın bütünlük denetiminden geçti. Yeni Ollama sunucusunda Qwen 2.5 7B’nin ana katmanı yerel kopyadan kullanıldı, kalan katmanlar indirildi ve model listede doğrulandı. Tam modelin sıfırdan indirildiği bir test yapılmadı.

325 test ve Electron kontrolleri geçti. RPM dosyası kurulu uygulama değiştirilmeden ayrı dizine çıkarıldı. İlk denemede açılış ekranından hemen sonra otomatik kapatma beklemede kaldı. Pencere geçişinin ardından kapatıldığında ilk ve sonraki çalıştırma başarıyla tamamlandı. İkinci açılışta yalnızca ana pencere görüldü. Temiz Fedora makinesinde sistem paketi kurulumu ayrıca sınanmalıdır.

Bağlam grafiğinde bir dal seçildiğinde arama konusu üstte, seçilen dal ortada ve o sayfadaki siteler iki yanda görünür. Üst düğüm veya **Tüm konular** ana grafiğe döner. Kartlar **Sonuç grafiği** görünümünde kalır.
