# R14 — Ölçülebilir arama kalitesi ve bağlam kabulü

29 Aralık 2026 · Hedef: `feat/renderer-context-ui` · Temel: GitHub PR #10, `cc552a5` (R13).

> R15 notu: Bu belge R14 yöntemini ve teslim kanıtını tarihsel olarak korur. R15 yeni yakalamalara üçüncü sıralamayı ekler, eski puan dosyalarını okumaya devam eder. [R15 ayrıntıları](R15-CONTEXT-OPTIMIZATION.md).

## Kapsam

R13 sıralamasının aynı sağlayıcı yanıtı üzerindeki etkisini ölçen bağımsız, isteğe
bağlı bir geliştirici QA aracı. Üretim motoru, grafik, IPC, SQLite, tasarım ve
tema değiştirilmez. Yeni bağımlılık, ücretli servis, model veya API anahtarı yok.
Araç mevcut üretim normalleştiricisini, URL kimliğini, TF-IDF kümeleyicisini ve
harita sözleşmesi doğrulayıcısını doğrudan kullanır.

## Yöntem

- Her sorgu için tek aday kümesi alınır (ilk 100 sağlayıcı girdisi).
- Aynı küme, mevcut R13 kimlik/filtreleme/20 kaynak sınırıyla iki kez işlenir:
  sorgu puanı olmadan sağlayıcı sırası ve R13 sorguyla yeniden sıralama.
  Bu karşılaştırma tarihsel R12 uygulamasının birebir yeniden çalıştırılması
  değildir; özellikle sıralama etkisini izole eder.
- Her iki listenin ilk 10 benzersiz kaynağının birleşimi, sıra bilgisi içermeyen
  `review.json` dosyasına yazılır. Kaynak kimliği başına tek ilgi etiketi,
  farklı başlık/özet varyantları birlikte gösterilir.
- `comparison.json` ayrı dosyada sıra ve harita istatistiklerini tutar.
  İnceleme sırasında bu dosyaya bakmayın veya üzerinde değişiklik yapmayın.
- P@10: ilk 10 içindeki en az kısmen ilgili kaynak sayısı / 10; kısa listede
  eksik yerler sıfır kabul edilir. nDCG@10: 0/1/2 dereceli, üst sıraları
  ağırlıklandıran ölçüm; ideal sıra yalnız ortak değerlendirme havuzuna göre
  hesaplanır. İlgili belge yoksa nDCG null; ortalamada bu sorgu hariç tutulur.
- Gerçek R13 grafiğinde kaynak kapsaması, bağlam sayısı, paylaşılan kaynaklar
  ve harita bütünlüğü kontrol edilir. Her iki bağlamla ilişkili ortak kaynak
  ayrı değerlendirilir. Köprü isabeti = geçerli köprü / tüm değerlendirilen
  köprüler; köprü yoksa null, toplam oran tüm sorgulardaki köprülerden hesaplanır.
- Eksik etiket, geçersiz derece, çakışan kimlik veya uyuşmayan oturumda puan
  üretilmez. Canlı sonuçlara otomatik ilgi etiketi verilmez.

## Güvenlik ve gizlilik

Canlı yakalama ancak açık `capture --live` ile başlar; üç sabit genel sorgu
(güneş enerjisi batarya depolama, Jaguar, Electron browser documentation)
yalnız `http://127.0.0.1:8080/search` adresine iletilir. SearXNG bunları
yapılandırılmış dış arama sağlayıcılarına iletebilir. Araç doğrudan dış
adresten sayfa çekmez; çerez, kimlik bilgisi, proxy, yönlendirme yok.
8 saniye istek süresi, 2 MiB yanıt sınırı, JSON kontrolü vardır.
Üç sorgu başarıyla alınmadan oturum kaydedilmez.

Yerel sonuç dosyaları Git dışında `quality-review/session-*` altına kaydedilir.
POSIX'te yeni dosya izinleri 0600, yeni ana dizin 0700. Windows'ta dosya
erişimi işletim sistemi ACL'lerine tabidir. URL'nin sorgu ve fragment bölümü
inceleme gösteriminden çıkarılır; başlık, özet, yol ve sonuç kimlikleri
yine de web içeriği içerir. Bunlar anonimleştirme garantisi değildir; ham
dosyaları paylaşmayın veya commit etmeyin. Yalnız toplu puan çıktısını paylaşın.
URL'nin çıkarılan kısmı içerik ayırt ediyorsa etiketlemeden önce dikkat edin.

## Yerel kullanım (R14 onaylanıp feature dalına aktarıldıktan sonra)

Node 24 LTS gerekir (bu yeni gereksinim yalnız QA komutları içindir; uygulamanın
minimum Node sürümü değişmez). Bu araç bağımlılık kurmadan çalışabilir.
Var olan `release:check` komutunun Node 22 uyumluluğunu bozmamak için R14
testi ayrı çağrılır.

```powershell
git status --short
git switch feat/renderer-context-ui
git pull --ff-only
node --version
npm run quality:search -- demo
npm run test:search-quality
npm run check:searxng
npm run quality:search -- capture --live
```

Yerel değişiklik varsa önce güvenle saklayın. Docker SearXNG çalışıyor ve JSON
çıktısı etkin olmalıdır. Komutun verdiği oturum yolundaki `review.json` dosyasını
bir metin editöründe açın. Yalnız `grade` alanlarını değiştirin:

| Öğe | 0 | 1 | 2 |
| --- | --- | --- | --- |
| documents | İlgisiz | Kısmen ilgili | Doğrudan ilgili |
| bridges | İki bağlamı birden desteklemiyor | Her iki bağlamla açık ilişkili | Kullanılmaz |

Emin olunmayanları inceleyin; değerlendirme tamamlanmadan null bırakabilirsiniz.
İnceleme tamamlanınca komutun verdiği gerçek oturum dizinini kullanın:

```powershell
npm run quality:search -- score "quality-review/session-XXXXXX"
```

Bu komut yalnız yerel dosya okur ve toplu ölçümleri JSON olarak verir.
Ayrıca normal ürün kabulü için `npm ci`, `npm run release:check` ve
`npm run test:searxng` (açık canlı test) uygulanmalıdır.

## Çalışma ortamı kontrolü

- Yeni R14 Node testleri: 16/16. Ölçümler, eksik/uyuşmayan etiketler, köprü
  etiketleri, üretim kümeleyicisi, havuz, URL gösterimi, limit, özel oturum,
  loopback HTTP fixture, yönlendirme ve açık canlı yakalama denetimleri.
- R13 odaklı TypeScript senaryoları: 14/14 (geçici Node test kayıt adaptörü;
  tam Vitest değildir).
- R10/R12 bağımsız kurulum testleri: 13/13.
- Sentetik 12 adaylı demo: P@10 0,50 → 0,70; nDCG@10 0,438 → 1,000.
  12/12 kaynak kapsaması, 6 bağlam, 0 köprü. Demo gerçek kalite kanıtı
  değildir; gerçek köprü davranışı ayrıca sentetik köprü fixture'ında sınanır.
- Gerçek SearXNG kalite puanı: henüz yok; bulutta Docker/yerel servis yok.
- Tam Vitest/TypeScript/ESLint/Prettier/build/native Electron ve hedef Windows
  kabulü: bekliyor; bu ortamda çevrimdışı bağımlılık kurulumu başarısız oldu.
- GitHub R14 aktarımı: kullanıcı onayıyla PR #11, `9b891db`; staging ZIP 104/104 dosya eşleşti.

Üç sorguluk küçük pilot, kaynak doğruluğu veya güvenilirliği garantisi vermez.
Etiketler insan değerlendirmesidir; araç etiket körlüğünü zorlayan bir güvenlik
mekanizması veya değiştirilemez delil deposu değildir. Canlı ölçüm sonuçlarına
göre R15 kapsamı, gerekirse sıralama ağırlıkları ve bağlam eşikleri belirlenebilir.
