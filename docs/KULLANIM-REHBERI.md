# Context Browser kullanım rehberi

Bu rehber uygulamayı kullananlar içindir. Kurulum ve geliştirme bilgisi [README](../README.md) dosyasındadır.

**İçindekiler**

1. [Başlangıç: ilk araştırman](#1-başlangıç-ilk-araştırman)
2. [Ekranı tanı](#2-ekranı-tanı)
3. [Grafikte gezinme](#3-grafikte-gezinme)
4. [Sayfaları okutma ve özet](#4-sayfaları-okutma-ve-özet)
5. [Haritaya soru sorma](#5-haritaya-soru-sorma)
6. [Karşılaştırma tablosu](#6-karşılaştırma-tablosu)
7. [Alakasız sayfalar ve site tercihleri](#7-alakasız-sayfalar-ve-site-tercihleri)
8. [Araştırma defteri](#8-araştırma-defteri)
9. [Rapor, resim ve PDF](#9-rapor-resim-ve-pdf)
10. [Okuma modu](#10-okuma-modu)
11. [Günlük gezinme](#11-günlük-gezinme)
12. [Kontrol merkezi](#12-kontrol-merkezi)
13. [Klavye kısayolları](#13-klavye-kısayolları)
14. [Verilerin nerede durur](#14-verilerin-nerede-durur)
15. [Sorun giderme](#15-sorun-giderme)

## 1. Başlangıç: ilk araştırman

Uygulamayı ilk kez açtığında kurulum sihirbazı gelir. **İndir ve kur** düğmesine bas ve bitmesini bekle; ayrıntılar [README](../README.md#kurulum-sihirbazı) içinde.

1. Üstteki kutuya bir konu veya soru yaz, örneğin `bartında ne yenir`, ve `Enter`'a bas.
2. Sonuçlar grafik olarak açılır. Konulara ayrılmış hali için **Bağlam grafiği** düğmesine bas.
3. Bir konuya tıkla. O konunun sayfaları okunur, bulunan cevaplar konunun çevresine eklenir.
4. **Tüm konuları oku** düğmesine bas. Okuma bitince kaynaklı bir özet yazılır.
5. İşine yarayan cevabın yanındaki **Deftere ekle** düğmesiyle onu sakla.

Aynı kutuya bir site adresi (`example.com`) yazarsan arama yapılmaz, sayfa açılır.

> Cevap, özet, soru ve tablo bilgisayarındaki yapay zekâ modeliyle hazırlanır ve yanılabilir. Önemli bir bilgiyi kullanmadan önce kaynağına tıkla.

## 2. Ekranı tanı

Üst çubukta soldan sağa:

| Öğe | Ne yapar |
| --- | --- |
| Geri, ileri, yenile | Araştırmada yenile düğmesi aramayı baştan yapar |
| Adres ve arama kutusu | Yazarken açık sekmelerden, yer imlerinden ve eski aramalardan öneri gösterir |
| Kitap | [Okuma modunu](#10-okuma-modu) açar |
| Yıldız | Sayfayı yer imlerine ekler |
| Grafik / Web | Araştırma grafiği ile web sayfası arasında geçiş yapar |
| Kontrol merkezi | Görünüm, geçmiş, defter, ayarlar ve kısayollar |

Yeni sekmede yer imlerin ve son aramaların görünür.

## 3. Grafikte gezinme

- Arama **Sonuç grafiği** ile açılır; bütün kaynakları konusuz gösterir. **Bağlam grafiği** onları konulara ayırır. Okuma, özet ve cevap düğmeleri yalnız bağlam grafiğinde görünür.
- Sürükleyerek kaydır, tekerlekle yakınlaştır. **Ortala** grafiği ekrana sığdırır, **Düzeni sıfırla** yerini değiştirdiğin düğümleri geri koyar.
- **Büyüt** grafiği pencereye yayar, `Esc` küçültür.
- Kaynağa tıklayınca sayfa yeni sekmede açılır. **Yan yana** açıksa grafiğin sağında açılır; oradaki **Tam boy** sayfayı büyütür, **Kapat** yalnız bölmeyi kapatır, sekme kalır.
- **Sonuçlarda filtrele…** kutusu kaynakları daraltır (`Ctrl + F`).
- Bir konu seçiliyken **Bu bağlamı araştır** o konu için yeni bir arama başlatır. **Tüm bağlamlar** ilk görünüme döner.

## 4. Sayfaları okutma ve özet

**Tek konu:** Konuya tıkla. En fazla 6 sayfası sırayla okunur ve cevaplar dal olarak eklenir. "Nedir", "neden", "nasıl" gibi sorularda soruyu yanıtlayan cümleler de konunun üstünde listelenir.

**Aday kontrolü** — Yerel SearXNG (127.0.0.1, port 8888) açıkken seçtiğin dalda ilk 20 cevaptan tek sitede bulunanlar ayrıca araştırılır. Aday adı ve arama kapsamı SearXNG üzerinden dış arama motorlarına gönderilebilir. Alıntıları yerel model karşılaştırır. Aynı anda en fazla üç aday araştırılır. Dalı terk edince yeni kontroller durur, başlamış istekler tamamlanabilir. Dalı yeniden açarak devam edebilirsin.

İlerleme çubuğu önce sayfaları, sonra kontrol edilen adayları sayar. Birden fazla sitede geçen bir ada tıklarsan ek kaynağın adresini ve metnini görebilirsin. Eşleşme, adın ve kapsamın başka bir sitede de desteklendiğini gösterir. Güncel faaliyet, açık adres ve şube kimliği ayrıca kontrol edilmelidir.

**Hepsi:** **Tüm konuları oku** bütün konuları sırayla okur. İlk okuma birkaç dakika sürebilir; **Okumayı durdur** ile kesilir.

- **Öne çıkanlar**, en az iki farklı sayfada geçen cevaplardır. Tıklayınca geçtiği sayfalar listelenir.
- **Okunamayanları yeniden dene** yalnız açılamayan sayfaları tekrar okur. Bazı siteler okunmayı hep reddeder.
- **Cevapları kopyala** cevapları kaynak adresleriyle panoya yazar.

**Özet:** Tüm konular okununca kendiliğinden yazılır; **Özetle** düğmesiyle daha erken de isteyebilirsin. 3-5 cümledir ve altında sıradaki sorular önerilir. Kaynakla doğrulanamayan cümle gösterilmez. Cümlenin yanındaki numaraya tıklayınca sayfa o yerde açılır ve cümle işaretlenir. Özet uygulama kapanınca silinir; kalmasını istersen deftere ekle.

## 5. Haritaya soru sorma

Grafiğin üstündeki **Bu sayfalara soru sor…** kutusuna sorunu yaz. Görünen ilk 20 sayfa okunur ve yanıt, dayandığı alıntılarla gösterilir. Alıntıya tıklayınca sayfa o yerde açılır.

Yanıt sayfalarla doğrulanamazsa gösterilmez, yerine konuya en yakın bölümler verilir. Sorular saklanmaz; gerekli olanı deftere ekle.

## 6. Karşılaştırma tablosu

1. Soru kutusunun yanındaki **Karşılaştırma tablosu** düğmesine bas.
2. 2-4 seçeneği virgülle ayırarak yaz: `SSD, HDD`.
3. İstersen ölçütleri yaz: `fiyat, hız`. Boş bırakırsan ölçütler sayfalardan çıkarılır (en çok 8).
4. **Karşılaştır** düğmesine bas.

`SSD ile HDD farkı` gibi aramalarda form kendiliğinden açılır ve seçenekler dolu gelir. Her değerin kaynağı hücresindedir; `—` bakılan sayfalarda bulunamadı demektir. **Tabloyu kopyala** ile hesap tablosuna yapıştırabilir ya da deftere ekleyebilirsin.

## 7. Alakasız sayfalar ve site tercihleri

Arama bitince başka bir konuyu anlatan sayfalar gizlenir. Kaç sayfanın gizlendiği grafiğin üstünde yazar. **Göster** ile listeyi aç, yanlış gizleneni **Geri getir** ile, tümünü **Hepsini geri getir** ile döndür.

Bir siteyi kalıcı olarak ayarlamak için grafikte kaynağına sağ tıkla (klavyede `Shift + F10`):

- **Bu siteyi gösterme:** Site bu ve sonraki aramalarda gizlenir.
- **Öne al:** Site sonraki aramalarda da öne çıkar.

Tercihler Kontrol merkezi → Ayarlar → **Site tercihleri** bölümünden kaldırılır.

## 8. Araştırma defteri

Deftere iki yoldan kayıt eklenir:

- Grafikte cevap, yanıt, özet veya tablonun yanındaki **Deftere ekle** düğmesi.
- Web sayfasında metin seç, sağ tıkla, **Deftere ekle** (en çok 1.000 karakter).

Defter, Kontrol merkezi → **Defter** sayfasındadır. Kayıtlar aramaya göre gruplanır ve kaynak adresleriyle durur. Her kayda not yazabilir, **Defterde ara…** kutusuyla arayabilir, tümünü kopyalayabilir veya PDF olarak kaydedebilirsin.

Defter en çok 500 kayıt alır. Dolunca eski kayıtlar silinmez, yenisi eklenmez. Araştırma geçmişini silmek defteri silmez.

## 9. Rapor, resim ve PDF

| Ne istiyorsun | Nasıl |
| --- | --- |
| Konular, okunan cevaplar ve kaynaklar tek dosyada | Grafikte **Raporu kaydet** |
| Grafiğin tamamı PNG olarak | Grafikte **Resim olarak kaydet** |
| Açık web sayfası PDF olarak | `Ctrl + P` |
| Defterin tamamı | Defter sayfasında **PDF olarak kaydet** |

Raporun ve defterin dosya adını `.html` ile bitirirsen web sayfası olarak kaydedilir.

## 10. Okuma modu

`F9`'a veya kitap düğmesine bas. Menüler, reklamlar ve yorumlar kalkar; yazı, resim, tablo, kod ve formüller kalır. Sayfaya sağ tıklayıp **Okuma modunda aç** da diyebilirsin.

Üstte çıkan çubuktan yazı boyutunu (**A−**, **A+**), yazı tipini (**Tırnaklı**, **Düz**) ve rengi (**Otomatik**, **Açık**, **Sepya**, **Koyu**) seç. Seçimin hatırlanır. `F9` ile çık.

Ana sayfa gibi yazısı olmayan sayfalarda açılmaz. Bazı sayfalarda parça eksik veya fazla olabilir. Ücretli veya kapalı içeriği açmaz.

## 11. Günlük gezinme

- **Sekmeler:** Sürükleyerek sırala. Sağ tık menüsünde çoğaltma, sesi kapatma ve toplu kapatma vardır. Orta tık sekmeyi kapatır. Açık sekmeler sonraki açılışta geri gelir.
- **Bağlantılar:** `Ctrl` + tıklama veya orta tık bağlantıyı arka planda açar. Üstüne gelince gerçek adresi adres çubuğunun sağında görünür.
- **Seçili metin:** Sağ tık menüsünden o metin için bağlam araması başlatılır.
- **Sayfada arama:** `Ctrl + F`; sonraki eşleşme `Enter`, önceki `Shift + Enter`.
- **Yer imleri:** `Ctrl + D` ile ekle. Yeni sekmede görünür, `×` ile kaldırılır. En çok 200 tanedir.
- **İndirmeler:** Kayıt yeri her seferinde sorulur. İlerleme üst çubukta görünür; bitince **Klasörde göster** çıkar.
- **"Güvenli değil" işareti:** Sayfa şifresiz (`http`) açılmıştır; parola veya kart bilgisi girme. İşaretin olmaması sitenin güvenilir olduğunu göstermez.
- **İzinler:** Siteler kamera, mikrofon, konum ve bildirim kullanamaz.

## 12. Kontrol merkezi

| Sayfa | İçinde ne var |
| --- | --- |
| Görünüm | Koyu veya açık tema |
| Geçmiş | Son 40 araştırma; yeniden açılır, aranır, tek tek veya topluca silinir |
| Defter | [Araştırma defteri](#8-araştırma-defteri) |
| Ayarlar | Yerel servislerin durumu, site tercihleri, site verilerini silme, motor ayarları |
| Kısayollar | Kısayol listesi (`F1`) |

## 13. Klavye kısayolları

Kısayollar web sayfası odaktayken de çalışır. macOS'ta `Ctrl` yerine `Cmd` kullanılır.

| Tuş | İşlev |
| --- | --- |
| **Sekmeler** | |
| `Ctrl + T` / `Ctrl + W` | Yeni sekme / sekmeyi kapat |
| `Ctrl + Shift + T` | Son kapatılan sekmeyi aç |
| `Ctrl + Tab` / `Ctrl + Shift + Tab` | Sonraki / önceki sekme |
| `Ctrl + 1…8`, `Ctrl + 9` | O sıradaki sekme, son sekme |
| Sekme odaktayken `Sol`, `Sağ`, `Home`, `End` | Sekmeler arasında gezin |
| Sekme odaktayken `Alt + Shift + Sol/Sağ` | Sekmeyi taşı |
| **Sayfa** | |
| `Ctrl + L` | Adres kutusuna geç |
| `Ctrl + F` | Sayfada ara; araştırmada sonuçları filtrele |
| `Ctrl + R` veya `F5` | Yenile; araştırmada aramayı baştan yap |
| `Ctrl + D` | Yer imine ekle veya kaldır |
| `Ctrl + P` | Web sayfasını PDF olarak kaydet |
| `Alt + Sol` / `Alt + Sağ` | Geri / ileri |
| `F9` | Okuma modu |
| **Görünüm** | |
| `Ctrl + +`, `Ctrl + -`, `Ctrl + 0` | Yakınlaştır, uzaklaştır, sıfırla (`Ctrl` + tekerlek de olur) |
| `F11` | Tam ekran |
| `Esc` | Büyütülmüş grafiği küçült |
| `F1` | Kısayol listesi |

## 14. Verilerin nerede durur

Hesap veya eşitleme yoktur. Veriler bilgisayarında **şifresiz** durur: Linux'ta `~/.config/Context Browser`, Windows'ta `%APPDATA%\Context Browser`, macOS'ta `~/Library/Application Support/Context Browser`.

| Veri | Süre | Nasıl silinir |
| --- | --- | --- |
| Araştırma geçmişi | Son 40 harita | Kontrol merkezi → Geçmiş |
| Okunan sayfaların cevapları ve metinleri | 7 gün | İlgili araştırmayı geçmişten silince; cevap motoru açık olmalı |
| Defter | Sen silene kadar | Kontrol merkezi → Defter |
| Yer imleri | Sen silene kadar | Yeni sekmede `×` |
| Site girişleri ve çerezler | Sen silene kadar | Ayarlar → **Site verilerini sil**; bütün sitelerden çıkış yapılır |
| Açık sekmeler | Sonraki açılışa kadar | Sekmeleri kapat |

**Dışarı ne gider?** Arama sorgun, bilgisayarındaki SearXNG üzerinden arama motorlarına gider. Bir konu okunurken sayfalar kendi sitelerinden indirilir. Sayfa metinleri ve soruların yalnız bilgisayarındaki modele verilir. Adres kutusundaki öneriler için hiçbir yere istek gönderilmez.

## 15. Sorun giderme

Önce Kontrol merkezi → Ayarlar → **Yerel servisler** bölümüne bak. Üç satır da "Çalışıyor" olmalı.

| Belirti | Ne yapmalı |
| --- | --- |
| Arama sonuç getirmiyor | İnternetini ve "Arama (SearXNG)" satırını denetle, **Yeniden başlat** düğmesine bas |
| **Tüm konuları oku** veya **Özetle** görünmüyor | **Bağlam grafiği** düğmesine bas ve **Tüm bağlamlar** görünümüne dön |
| Konuya tıklayınca cevap gelmiyor | "Yapay zekâ modeli (Ollama)" ve "Cevap motoru" satırlarını denetle |
| Bir servis "Kurulu değil" diyor | Tarayıcıyı yeniden açıp **İndir ve kur** düğmesine bas. [Kurulum rehberi](../README.md#kurulum) |
| Servis açık ama model hazır değil | Modeli indir: `ollama pull qwen2.5:7b` (4,7 GB) |
| Okuma çok yavaş | Hız bilgisayarına bağlıdır. Tüm konular yerine tek konu okut; okunan sayfalar 7 gün hatırlanır |
| Sonuçlar konuyla ilgisiz | Soruyu daha açık yaz, alakasız siteyi sağ tıkla gizle |
| Alıntıya tıklayınca sayfa baştan açılıyor | Sayfa değişmiş ya da site bunu engelliyor olabilir; `Ctrl + F` ile ara |
| Güncelledim ama yenilikler yok | Uygulamayı tamamen kapatıp yeniden aç |
