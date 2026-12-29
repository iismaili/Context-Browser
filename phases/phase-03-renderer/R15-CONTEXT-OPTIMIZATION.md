# R15 — Sıralama ve bağlam optimizasyonu

29 Aralık 2026 · Hedef dal: `feat/renderer-context-ui`
Temel: R14, GitHub PR #11, `9b891db71dab26af128e54a588d181bd864ba779`.

## Kapsam

Mevcut yerel sıralama ve TF-IDF grafiğinde kontrollü kusur düzeltmeleri.
R14 canlı, insan etiketli sonuçlar henüz sunulmadığı için yeni ağırlık ve
eşiklerin gerçek web performansını iyileştirdiği varsayılmaz. R13 algoritması
QA karşılaştırması için aynen tutulur. Renderer tasarımı, sekmeler, koyu/açık
tema, sağlayıcı API'leri, IPC sözleşmeleri, SQLite, geçmiş ve dış LLM/Ollama
davranışı değiştirilmez. Yeni bağımlılık veya ağ hedefi eklenmez.

## R15 sıralaması

- Mevcut Unicode NFKC, Türkçe/İngilizce I normalizasyonu ve tam sözcük
  eşleşmesi korunur. Başlık/özetin asıl metni ve güvenli gezinme URL'si korunur.
- Kısıtlı zayıf kanıt: â/a, î/i, û/u ve seçili Türkçe bulunma/ayrılma/çoğul
  ekleri (da, de, ta, te, dan, den, tan, ten, nda, nde, ndan, nden, lar, ler,
  ları, leri). Gövde en az beş harf, bir ek adımı, tam token. Eşleşme
  puanı 0,55; tam token 1. Rakamlar/kısa tokenlarda ek eşleşmesi yapılmaz.
  Aynı sözcüğün tekrarı ek kanıt değildir.
- Ağırlıklar: başlık %60, özet %23, iki alanın sözcük kapsamı birleşimi
  %10, başlık tam ifadesi %7. İki alanın farklı sorgu terimlerini tamamlaması
  ödüllendirilir. Bu ağırlıklar kontrollü pilot varsayımlarıdır.
- Kimlik ve filtreleme kuralları, ilk 100 aday / 20 kaynak, eşitlikte
  sağlayıcı sırası ve sıfır eşleşmede sonucu koruma değişmez.
- Brave, SearXNG ve SerpApi üretim adaptörleri R15 sıralamasını kullanır.
  QA için isteğe bağlı iç fonksiyon parametresi R13 puanlayıcısını seçebilir.
  Kullanıcı/IPC üzerinden bu parametre açılmaz.

Bu basit bir biçimsel sezgidir, Türkçe NLP kök bulucu veya anlamsal arama
değildir. Ekler bazı farklı köklerde tesadüfen uyuşabilir; â/a gibi işaretler
anlam ayırabilir. Tam tokenun zayıf eşleşmeden fazla puanı vardır, ancak
alanlar arası toplam sıralama farklı olabilir. Güvenilirlik, doğruluk, güncellik,
spam tespiti ya da kapsamlı dil desteği iddiası yoktur.

## TF-IDF bağlam motoru

- Başlık iki kat ağırlıklı kalsa da başlık tekrarı ve başlık/özet sınırlarında
  gerçekte bulunmayan bigramlar üretilmez. Atılan sorgu, stopword ve
  altı buton/çağrı kelimesi (click, subscribe, tıklayın, okuyun, paylaşın,
  abone) üzerinden de yapay bigram kurulmaz.
- Sorgu sözcüklerini dışlama NFKC ve I/şapka katlamasına duyarlı; görüntülenen
  terimler özgün aksanlarını korur. Bu katlama yalnız sorgu dışlamada
  kullanılır. Sorgunun tüm çekim biçimleri dışlanmaz.
- Her kaynak çifti için kosinüs benzerliği ve iki bağımsız ortak unigram
  kanıtı bir kez hesaplanıp simetrik matriste paylaşılır. 20 sonuç ve 6 medoid
  için önceki seçim+atama tek başına 329 kosinüs çağrısı, yeni yöntemde tüm
  grafik için en fazla 190 çift (köprüler dahil). Bu yapısal hesap sayısı
  karşılaştırmasıdır; uçtan uca süre kazanımı iddiası değildir.
- Mevcut 5–8 bağlam kuralı, 0–4 az sonuç davranışı, tam kaynak kapsaması,
  en fazla bir ikincil üyelik, 0,35/0,30/%70 köprü eşikleri korunur.
  Sonradan eklenen köprüler yeni köprülerin kanıtı olmaz.
- Son kesilmiş etikette çakışma kontrol edilir, gerekirse sığan benzersiz
  son ek kullanılır. Geçmiş haritaları yeniden yazılmaz.

## R14 ölçüm aracının yeni sürümü

`npm run quality:search -- demo` önceki sentetik denemeyi sürdürür.
`npm run quality:search -- demo-r15` ekli sözcükleri kaçıran R13'e karşı
ayrı kontrollü fixture'ı çalıştırır.

Yeni canlı yakalama (`capture --live`) oturum şeması 2 kullanır ve aynı
aday kümesinde üç sıralama oluşturur: sağlayıcı sırası, dondurulmuş R13,
R15. İlk 10'ların birleşimi en fazla 30 kimliktir; manuel etiketler sırayı
görmeden girilir. Çıktı `provider`, `r13`, `r15` ve `graphVersion: r15`
içerir. Köprü etiketleri yalnız güncel R15 grafiğine aittir; eski R13
grafiği için doğrudan köprü isabeti ölçümü değildir. R14 eski şema 1
oturumları yeniden yakalama yapmadan puanlanabilir; onlarda R15 alanı
yoktur. Yeni canlı yakalamanın ağ ve gizlilik kuralları R14 ile aynıdır.

## Kontrollü sonuçlar

| Test | R13/R14 | R15 |
| --- | ---: | ---: |
| Ek varyantı fixture P@10 (13 aday, 3 ilgili kaynak) | 0,00 | 0,30 |
| Ek varyantı fixture nDCG@10 | 0,00 | 1,00 |
| CTA tekrar fixture'ında ilgisiz ortak kaynak (12 kaynak) | 12 | 0 |
| Aynı CTA fixture'ında kapsama | 12/12 | 12/12 |
| 20 kaynakta çift kosinüs çağrısı (yapısal üst sınır) | Seçim+atama 329 | Tümü 190 |

İlk iki satır, hedeflenen hatayı göstermek üzere düzenlenmiş sentetik
fixture'dır. Gerçek web arama kalite artışı değildir. CTA fixture'ı eski
R14 temiz kaynak ağacı ve yeni üretim motorunda aynı girişle çalıştırıldı.
Gerçek disiplinler arası enerji köprüsü mevcut R13 regresyonunda korunur.

## Kabul

| Kontrol | Durum |
| --- | --- |
| R15 odaklı TypeScript senaryoları | 13/13 başarılı |
| R13 odaklı TypeScript regresyonları | 14/14 başarılı |
| R14/R15 Node QA senaryoları | 19/19 başarılı (3 yeni) |
| R10/R12 Node kurulum regresyonları | 13/13 başarılı |
| Toplam çalıştırılan odaklı senaryolar | 59/59 |
| Tam release:check | Başlatıldı; tsc bulunmadığından durdu |
| Canlı SearXNG, gerçek kalite etiketleri, hedef Windows native kabul | Bekliyor |
| GitHub R15 aktarımı | Kullanıcı onayı bekliyor |

TypeScript senaryoları Vitest için yazılmıştır; buluttaki npm bağımlılıkları
eksik olduğundan Node 24 TypeScript dönüşümü ve geçici test kayıt adaptörüyle
gerçek kaynaklar çalıştırılmıştır. Bu, tam Vitest/typecheck/lint/format/build
ve Electron kabulü değildir.

R15 onaylandıktan ve geliştirme dalına aktarıldıktan sonra Windows'ta
temiz proje dizininde Node 24 ile:

```powershell
git status --short
git switch feat/renderer-context-ui
git pull --ff-only
npm ci
npm run release:check
npm run test:search-quality
npm run quality:search -- demo-r15
npm run check:searxng
npm run quality:search -- capture --live
```

Yerel değişiklikler varsa önce güvenle saklayın. İnsan etiketleme ve puanlama
adımları [R14 kalite incelemesi](R14-QUALITY-REVIEW.md) belgesindeki gibidir.
Yalnız toplu puan paylaşılır. Docker SearXNG gerçek hizmeti ve native
`npm run test:searxng` ayrıca doğrulanmalıdır. Gerçek ölçümlerin ardından
ağırlık ve bağlam eşiği değişiklikleri yeniden tartılmalıdır.
