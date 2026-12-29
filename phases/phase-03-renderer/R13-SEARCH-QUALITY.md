# R13 — Arama kalitesi ve bağlamsal bağlantılar

29 Aralık 2026 · Hedef: `feat/renderer-context-ui`

Temel: R12, GitHub PR #9, `cde6c0a1b313fbb00ab4b87672a7181b7eab9450`.

## Kapsam

Kullanıcının R13 isteği, mevcut arama motorunun sonuçlarını ve TF-IDF bağlam
ilişkilerini geliştirmeyi kapsar. Renderer tasarımı, iki tema, sekmeler, URL
açma güvenliği, IPC sözleşmeleri, geçmiş/SQLite şeması ve sağlayıcı
yapılandırması değiştirilmez. Yeni bağımlılık, model, API anahtarı veya dış
ağ bağlantısı eklenmez. Kök AGENTS.md'deki eski Aşama 1 sınırına karşın bu
dar motor geliştirmesi kullanıcının açık R13 kapsamındadır.

## Değişiklikler

- **Kaynak kimliği:** URL ayrıştırıcısının standart host/protokol
  normalizasyonu korunur. Yol, anlamlı sorgu parametrelerinin değerleri,
  sırası ve fragment korunur; yalnızca dokuz açık kampanya parametresi
  (`utm_source`, `utm_medium`, `utm_campaign`, `utm_term`, `utm_content`,
  `utm_id`, `gclid`, `fbclid`, `msclkid`) kaynak kimliği için yok sayılır.
  Asıl gezinme URL'si değiştirilmez. Aynı kimlik, geçmiş haritalarının ortak
  kaynak benzerliğinde de kullanılır.
- **Sıralama:** Brave, SearXNG ve SerpApi sonuçları güvenli HTTP(S) URL ve
  metin doğrulamasından sonra sorguya göre yeniden sıralanır. Başlık tam
  sözcük kapsamı %65, özet kapsamı %25, başlıkta çok sözcüklü ifade %10.
  Türkçe/İngilizce büyük-küçük harf ve I/İ/ı/i karşılaştırması, Unicode
  normalizasyonu ve yaygın bağlaçların dışlanması uygulanır. Eşit puanda
  sağlayıcı sırası korunur. Aynı kaynak için daha yüksek puanlı başlık/özet
  seçilir. Lexical eşleşme yoksa sonuç silinmez. Sağlayıcı başına en fazla
  ilk 100 aday işlenir, en fazla 20 benzersiz kaynak dönülür.
- **Bağlam kümeleri:** Birincil üyelikler korunarak eşit benzerliklerde daha
  küçük grup seçilir; küme etiketi için daha çok birincil üyede görülen
  ayırt edici terimler desteklenir.
- **Köprüler:** Kaynağın en fazla bir ikincil kümesi olabilir; iki farklı
  sorgu dışı ortak tekil terim, ikincil kosinüs benzerliği en az 0,35 ve
  birincile oranı en az %70 olmalıdır. Birincil grup çok kaynaklıysa
  birincil benzerlik en az 0,30 şarttır; tek üyeli grupta referans 1,0'dır.
  Yalnız özgün birincil üyelerle karşılaştırma yapılır; türetilmiş köprüler
  yeni köprülerin kanıtı olarak kullanılmaz. Az sonuçlu haritada (0–4)
  ikincil üyelik yapılmaz. Birincil gruptan etiket/özet başlıkları türetilir,
  toplam üye sayısı ikincil üyeleri de sayar. Mevcut ağ modeli aynı
  kaynağı tek nokta ve iki gerçek üyelik çizgisi olarak gösterir.
- Mevcut 5–8 bağlam hedefi, en fazla 20 kaynak, tam kapsama, IPC tipi ve
  çapraz bağlantı eşiği değiştirilmez. Kümeleme modeli LLM/Ollama seçilirse
  bu yeni ikincil üyelik kuralı uygulanmaz; sağlayıcı sıralaması yine geçerlidir.

## Kontroller

| Kontrol | Durum |
| --- | --- |
| Kaynak kalite/kimlik ve bağlamsal ilişki senaryoları | 14/14 geçti |
| R10/R12 yerel başlatma regresyonu | 13/13 geçti |
| Yeni köprü fixture'ı | 9 kaynak, 6 bağlam, örnek kaynak 1 düğüm / 2 çizgi |
| Jaguar mevcut fixture | 20 kaynak, 5–8 bağlam, tam kapsama |
| SearXNG adapter + motor + graph-model + cache | Sahte HTTP yanıtıyla geçti |
| Git patch kontrolü | Temiz R12 kaynak tabanında tekrar uygulanabilir |
| Tam Vitest / TypeScript / ESLint / Prettier / production build | Bekliyor |
| Native Electron / gerçek SearXNG kalite karşılaştırması | Bekliyor |
| GitHub R13 aktarımı | PR #10, cc552a5; 101/101 dosya eşleşti |

Yeni testler `tests/search-quality-r13.test.ts` dosyasındadır. Bunlar
Vitest için yazıldı; bu ortamda `npm ci --offline --ignore-scripts`
`ENOTCACHED` ile başarısız olduğundan, Node 24.24.0'ın TypeScript dönüştürmesi
ve yalnız test kayıt API'sini Node test runner'a yönlendiren geçici bir
çözümleyiciyle gerçek TypeScript kaynakları ve aynı 14 assertion senaryosu
çalıştırıldı. Bu sonuç tam Vitest, typecheck veya Electron kabulü değildir.
`npm run test:local-setup` ayrıca normal komutuyla 13/13 geçti.

## Kullanıcı ortamında kabul

R13 onaylanıp feature dalına aktarıldıktan sonra, yerel değişiklikler
yoksa Windows PowerShell'de proje dizininde:

```powershell
git status --short
git switch feat/renderer-context-ui
git pull --ff-only
npm ci
npm run release:check
npm run check:searxng
npm run start:searxng
```

`git status --short` çıktı verirse önce yerel değişiklikleri güvenle sakla;
üstlerine yazma. Docker'daki yerel SearXNG erişilebilir olmalıdır.

Uygulama açıldığında aşağıdaki sorgularla hem kaynak sırasını hem bağlam
üyeliklerini incele. R13 öncesi/sonrası kalite karşılaştırması için mümkünse
aynı anonimleştirilmiş sağlayıcı aday kümesi ve aynı manuel ilgi etiketleri
üzerinden ilk 10 sonuçtaki ilgili kaynak oranını ölç.

- `güneş enerjisi batarya depolama`: alakalı sonuçlar, ortak konu
  köprüleri ve kaynak tıklaması.
- `Jaguar`: çok anlamlı sonuçların ayrışması.
- `Türkçe yapay zeka`: karakterler ve başlık/özet ilişkisi.
- Az sonuçlu sorgu: uydurma kaynak veya bağlam olmaması.
- R09/R12 canlı kabul: `npm run test:searxng`
  (gerçek dış arama isteği ve native doğrulama; açıkça çalıştırılmalı).

## Sınırlar

Bu yöntem yerel sözcük benzerliği sezgisidir; doğruluk, güvenilirlik,
güncellik, spam tespiti, Türkçe kök bulma veya semantik eşanlamlılık
garantisi vermez. I/İ/ı/i normalizasyonu bazı farklı Türkçe kelimeleri
aynı kabul edebilir. Takip parametresi olarak kullanılan alan bir
sitede içeriği gerçekten değiştiriyorsa nadir bir yanlış birleştirme
olabilir; asıl URL korunur. Sağlayıcının ilk 100 aday dışındaki girdileri
sıralanmaz. Benzerliği sıfır olan birincil gruplar, mevcut düğüm sayısı
sınırına göre dağıtılır; bu dağıtım semantik kanıt değildir. İlk 10
gerçek sonuç için kalite artış oranı henüz ölçülmedi. Önceden saklanan
haritalar yeniden yazılmaz; R13 yeni aramalara uygulanır. Native kabul,
tip kontrolü ve bütün regresyonlar tamamlanmadan üretim onayı verilmez.
