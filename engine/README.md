# Context AI

FunctionGemma araç seçimini yerelde yapar. Yalnızca web_search seçildiğinde özgün sorgu varsayılan olarak yerel SearXNG üzerinden Bing, Seznam, Mwmbl, DuckDuckGo ve Brave motorlarına gönderilir.
Deneyler Python 3.12 ortamında çalışır.

## CUDA kontrolü

Proje dizininde GPU erişimi olan bir terminalden çalıştırın.

```bash
.venv/bin/python evaluation/check_cuda.py
```

Kontrol NVIDIA sürücüsü üzerinden ilk GPU'ya küçük bir veri yazıp geri okur.
Python standart kütüphanesi yeterlidir.

## Canlı arama

SearXNG kurulu sürümü 520f91e. Context Browser açılınca SearXNG, Ollama ve cevap motorunu kendisi başlatır. Tarayıcı olmadan çalışırken kullanıcı servisi oturum açıldığında otomatik başlamaz. Başlatmak için `systemctl --user start context-ai-searxng`, durdurmak için `systemctl --user stop context-ai-searxng` kullanın. Yerel adres http://127.0.0.1:8888. Ayarlar ~/.config/context-ai-searxng/settings.yml dosyasındadır. Tarayıcı taklidi bağlantı zaman aşımına yol açtığı için ~/.local/share/context-ai-searxng/searx/network/client.py içinde DEFAULT_IMPERSONATE değeri "none" seçildi.

Ollama kapalıysa bir terminalde `ollama serve` çalıştırın. Proje dizininde:

```bash
.venv/bin/python research.py "bartında ne yenir"
.venv/bin/python research.py --provider news "bartında ne yenir"
.venv/bin/python evaluation/test_bartin.py
```

Yerel model `functiongemma:270m` kullanılır. Özel bir Ollama portu için CONTEXT_AI_PORT değerini ayarlayın. İlk komut SearXNG sıralamasını korur. İkinci komut sorguyu Google Haberler RSS servisine gönderir ve başlıkları eşleşen sözcük sayısına göre sıralar. İkisi de yalnızca arama sonuçlarını işler. Son komut yerel araç seçimini sınar.

## Kaynaklı grafik deneyi

Yerel Ollama üzerinde qwen2.5:7b kullanılır. Veri dosyası name, url ve text alanları olan JSON nesnelerinin listesidir. Başka bir deney için dosyayı, soruyu, odak ifadesini ve çıktı yollarını değiştirin.

```bash
.venv/bin/python evaluation/bartin_evidence.py datasets/bartin-local.json "Bartın'da ne yenir?" "Amasra Salatası" evaluation/bartin-auto-raw.json
.venv/bin/python evaluation/verify_graph.py evaluation/bartin-auto-raw.json evaluation/bartin-auto.json
.venv/bin/python evaluation/bartin_review.py evaluation/bartin-auto.json
.venv/bin/python evaluation/test_verify_graph.py
```

İlk adım kaynak başına aday üretir. İkinci adım cümle eşleşmesini kontrol eder ve her ilişkiyi aynı modelle yeniden değerlendirir. Sonuçlardaki support, aynı metnin kopyaları çıkarıldıktan sonra kalan farklı sunucu adı sayısıdır. Farklı sunucular bağımsız kanıt garantisi vermez. Tek kaynaklı adaylar grafikte ayrı açılır. Bir iddianın metinde yer alması gerçekte doğru olduğunu kanıtlamaz.

Türkçe ek denetimi sınırlıdır. İlişki grupları geneldir ve her ilişkiyi kapsamaz. Ana sorgu ile ikinci odak dışarıdan verilir. Eski bartin-reviewed dosyaları elle incelenmiş önceki deneye aittir. Yeni deney bunları okumaz.

## MiniLM ve EmbeddingGemma karşılaştırması

Python ortamında transformers 4.57.6 ve sentencepiece 0.2.3, Ollama'da embeddinggemma kullanılır. models/minilm-xnli dizinindeki MoritzLaurer/multilingual-MiniLMv2-L6-mnli-xnli sürümü 0a71e92a985b6e1ad1828cf67ce9c459639c1dca.

```bash
.venv/bin/python evaluation/semantic_check.py evaluation/bartin-auto-raw.json evaluation/bartin-auto.json evaluation/bartin-semantic.json
.venv/bin/python evaluation/bartin_review.py evaluation/bartin-semantic.json
```

Aynı kayıttan üretilmiş ham ve doğrulanmış raporları kullanın. Alt dalda Qwen kabulüne ek olarak MiniLM destek skoru en az 0,75 olmalıdır. Ana sorgu Qwen sonucunu korur. Ad benzerliği 0,75 ve üzerindeki çiftler incelemeye ayrılır. Eşikler deneyseldir.

## Genel HTML ayrıştırıcısı

`evaluation/html_structure.py` içindeki `blocks(html)` statik HTML metninden sıralı
`tag`, `title` ve `text` alanlarını döndürür. Sayfa kodu çalıştırılmaz. Başlıca
içerik alanı semantik işaretler, metin uzunluğu ve tekrarlanan kardeş öğelerle
seçilir. Çok sütunlu sayfalarda başka bölümler atlanabilir. JavaScript ile
yüklenen içerik için oluşturulmuş DOM gerekir. CSS dosyaları yorumlanmaz.

Yerel Ollama üzerinde qwen2.5:7b çalışırken proje kökünde dört UTF-8 HTML
kaydını datasets/bartin-local.json sırasıyla verin. Varsayılan port 11434,
özel port için CONTEXT_AI_PORT kullanın.

```bash
.venv/bin/python -B evaluation/bartin_html.py /tmp/context-bartin-{0..3}.html
(cd evaluation && ../.venv/bin/python -B -m unittest test_html_structure test_verify_graph)
```

Deney eski model yanıtlarını okumaz. Çıktılar evaluation/bartin-general.raw.json,
bartin-general.json ve bartin-general.html dosyalarına yazılır. Önceki
bartin-html dosyaları karşılaştırma için korunur. Ayrıştırıcı konu bağımsızdır.
Soru, odak ve sınıflandırma komutları Bartın deneyine aittir.

## Kaynaklara göre rol seçimi

`evaluation/resolve_roles.py` içindeki `resolve` işlevine bloklar ve adaylar,
kaynak URL'leri, düzeylere göre konular ve birbirini dışlayan rol tanımları
verilir. Yeni bir konuda aday çıkarımı ile rol listesini çağıran kod sağlar.
Türkçe ad eşleştirme yaklaşık çalışır. Soru içinde geçen adlar ve öz ilişkiler
elenebilir. Çok uzun kanıtlar (3500 karakter üstü) incelemeye bırakılır.

Her aday için ilk sınıflandırma yalnızca metin ve rol tanımlarını görür.
Birden fazla öneri veya yeni bir sınıf varsa ikinci okuma tek adaya odaklanır.
Aynı sunucu adının www varyantları tek oy verir. Kendi içinde farklı roller
bildiren sunucu çekimser kalır. Geçerli oyların yarısından fazlasını alamayan
adlar grafiğe girmez. Tek kaynaklı sonuçlar ayrıca gösterilir. Bu işlem
sınıflandırma uyuşmazlıklarını ele alır. Yayınların birbirinden bağımsızlığını
ve içeriğin gerçekliğini doğrulamaz.

Önceki deneyin bartin-general.json dosyası kaynak listesi ve konu için kullanılır.
İlk komut güncel dört HTML kaydından adayları tekrar çıkarır. İkinci komut
bu adayları değerlendirir. İki komut da yerel Qwen bağlantısı gerektirir.

```bash
.venv/bin/python -B evaluation/bartin_html.py --collect /tmp/context-bartin-{0..3}.html
.venv/bin/python -B evaluation/resolve_roles.py
(cd evaluation && ../.venv/bin/python -B -m unittest test_resolve_roles test_html_structure test_verify_graph)
```

Çıktılar evaluation/bartin-resolved.raw.json, bartin-resolved.json ve
bartin-resolved.html dosyalarındadır. JSON içindeki audit dizisi kanıtları
ve ikinci okuma gerekçelerini, conflicts ise yayın oyları arasındaki farkları içerir.

## Kategori keşfi ve kavram birleştirme

Yerel Ollama üzerinde embeddinggemma ve qwen2.5:7b ile çalışır. İlk dosya
önceki sınıflandırma raporu, yanındaki .raw.json ise başlık bloklarının kaydıdır.
Soru, odak ve kaynaklar rapordan alınır. Yeni web araması yapılmaz.

```bash
.venv/bin/python -B evaluation/discover.py evaluation/bartin-resolved.json evaluation/bartin-discovered.json
(cd evaluation && ../.venv/bin/python -B -m unittest test_discover test_resolve_roles test_html_structure test_verify_graph)
```

EmbeddingGemma ad vektörlerinin ortalama kosinüs yakınlığı ve ortak sözcükler
ile aday kümeler bulunur. Eşikler deneyseldir. Qwen başlık önerir. Türkçe
çoğul eki ve yazım denetimleri yaklaşık çalışır. Küçük gruplarda ve ayrıntı
dalında mevcut roller korunur. Liste başlıkları çoğunluk rolüne göre toplanır,
bu yüzden işletme ve ürün ayrımı yanılabilir. Güvenilir bir başlık bulunamayan
öğeler Diğer altında kalır.

Birleştirme için aynı düzey ve rol, uyumlu ad yapısı ve her ad çifti için
model onayı gerekir. Farklı yazımlarda aynı şey kastediliyor olsa bile bu
koşullar sağlanmayabilir. Özgün ad ve kanıtlar originals, model kararları
decisions alanında saklanır. Aynı sunucu adının www biçimi bir kez sayılır.
Ad (Fatih) biçimindeki parantez, model konum olduğunu onaylarsa place alanına
taşınır ve özgün yazım originals içinde kalır. Konumları farklı aynı adlar
birleştirilmez. Müzesi ve Müzeleri gibi tekil ve çoğul biçimler aday çift olur,
son kararı yine model verir.
context_parent yalnızca görsel gruplama içindir. Kaynak desteğini artırmaz.
HTML çıktısında birden çok kaynakla desteklenen adaylar ayrıca özetlenir.

## Kaynakta belirtilen kategoriler

`evaluation/source_categories.py` yalnızca ana düzeydeki Diğer kayıtlarına
bakıp özgün adları sütunlarla eşleştirir. Çelişkili sütunlarda kategori
değişmez. Kategori kanıtı yayın sayısına eklenmez. Çok satırlı hücrelerde
en fazla dört ardışık satır denenir. Hücre sınırlarını ve satır kaymalarını
PDF görüntüsünden denetleyin. Aynı adı taşıyan farklı kavramlar olabileceği
için sadece konuyla ilgili tabloları verin.

Deney için DergiPark 2297995 dosyasını discovery-paper.pdf, NASA ve Python
sayfalarını discovery-nasa.html ve discovery-python.html adıyla /tmp altına
kaydedin. İlk adım pdfplumber bulunan bir Python ortamı kullanır.

```bash
python3 - <<'PY'
import json, pdfplumber
with pdfplumber.open('/tmp/discovery-paper.pdf') as f:
    table = f.pages[3].extract_tables({'snap_tolerance': 8})[0]
with open('/tmp/discovery-columns.json', 'w') as out:
    json.dump([dict(table=table, url='https://dergipark.org.tr/tr/download/article-file/2297995#page=4')], out)
PY
.venv/bin/python -B evaluation/source_categories.py evaluation/bartin-discovered.json /tmp/discovery-columns.json evaluation/bartin-enriched.json --page https://science.nasa.gov/solar-system/planets/ /tmp/discovery-nasa.html --page https://docs.python.org/tr/3/tutorial/index.html /tmp/discovery-python.html
(cd evaluation && ../.venv/bin/python -B -m unittest test_source_categories test_discover test_resolve_roles test_html_structure test_verify_graph)
```

İsteğe bağlı --page örnekleri başlık ve numaralı liste hiyerarşisini sınar.
Bunlar JSON çıktısındaki outlines alanındadır. Ana grafiğe eklenmez.

## Otonom araştırma deneyi

SearXNG (127.0.0.1:8888) ve Ollama (qwen2.5:7b ve embeddinggemma)
çalışırken proje kökünde aşağıdaki komutları kullanın. Özel Ollama portunu
CONTEXT_AI_PORT ile seçin. curl ve PDF için pdftotext gerekir.

```bash
.venv/bin/python -B evaluation/autonomous.py "Bartın'da ne yenir?" /tmp/deney.json
.venv/bin/python -B evaluation/autonomous.py "Bartın'da ne yenir?" /tmp/deney.json --resume
(cd evaluation && ../.venv/bin/python -B -m unittest test_autonomous test_source_categories test_discover test_resolve_roles test_html_structure test_verify_graph)
```

İlk komut yeni bir arama yapar. İkinci komut aynı soruyla yerel .state.json
kaydını kullanır. Tekrar arama yapmadan son sınıflandırmayı çalıştırır.
Çıktı dosyasıyla aynı isimde HTML grafik ve ara kayıt yazılır.
Ara kayıt kaynak metinlerini içerir. Yalnız güvenilir yerel kayıtlarla devam edin.

Soru ve türetilen sorgular SearXNG motorları ile Google Haberler RSS'e
gönderilir. Yerel model sorguları önerir. İlk turda en fazla beş ifade,
ikinci turda iki ifade denenir. Her turda en fazla 12 doğrudan sonuç ve
5 yayıncı arşivi incelenir. Haber başlıkları yayıncı site haritasındaki
bağlantılarla karşılaştırılır. HTTP ve HTTPS hedefleri için her yönlendirmede
genel IPv4 adresi denetlenir ve bağlantı bu adrese sabitlenir. Sayfa sınırı
5 MB, PDF metin sınırı 10 sayfadır. JavaScript çalıştırılmaz. Ağ hataları,
robot denetimleri ve eksik arşivler kapsamı azaltır.

Birden çok alan adında geçen ilk en yüksek destekli yanıt ikinci sorgudur.
Eşitlikte ilk bulunan seçilir. En fazla altı ilgili sayfa ayrıntı çıkarımına
girer. Ana yanıtlar tek tek denetlenir: her aday için kabul, ret veya belirsiz
kararı ve sabit bir gerekçe reviews alanına yazılır. Soruda İstanbul'da gibi
ekli bir özel ad varsa ve sayfa başlığı veya adresi bunu taşımıyorsa, adayın
geçtiği metin taşımalıdır. Yoksa aday belirsiz kalır. Alt dalda roller
genel bir listeden seçilir. Kaynaklar aynı içeriği kopyalamış olabilir.
Çelişki çözümü yalnız rol uyuşmazlıklarını kapsar. Tek kaynaklı ayrıntılar
inceleme bölümündedir. İki turlu bu deney genel doğruluk garantisi vermez.

evaluation/autonomous-live.json ve .html gerçek deneme çıktılarıdır.
search ve reviews alanlarında sorgular, aday durumları ve model kararları,
relation_audit içinde ayrıntıların metin kanıtları bulunur.

## Uyarlanabilir araştırma

```bash
.venv/bin/python -B evaluation/adaptive.py "Bartın'da ne yenir?" /tmp/ilk.json --limit 4
.venv/bin/python -B evaluation/adaptive.py "Bartın'da ne yenir?" /tmp/tekrar.json --limit 4
(cd evaluation && ../.venv/bin/python -B -m unittest test_adaptive test_autonomous test_source_categories test_discover test_resolve_roles test_html_structure test_verify_graph)
```

Otonom deneydeki servisler kullanılır. Her koşu bir JSON raporu ve aynı adlı
HTML üretir. Arama ve model istekleri gerekmeyen tam önbellek isabetinde
servislere bağlanılmaz. HTML'de ok işareti araştırılan dallara gider.
Grafikte numaralar kaynağa bağlanır. Tek yayınlı sonuçlar ayrıca açılır.

Varsayılan dal bütçesi 3 (--limit 0–10), en fazla derinlik 2 (--depth 0–4),
hedef iki farklı sunucuda geçen 4 ayrıntıdır (--target 1–30).
Önce aynı seviyedeki adaylar yayın sayısı ve ad uzunluğu ile sıralanır.
Bu bir tıklama tahmin modeli değildir. Eksik kanıtta destekli alt kavramlar,
rol anlaşmazlığında doğrudan tartışmalı adlar sıraya alınır. Her dalda
en fazla altı farklı sunucu okunur. Okunabilir sayfa bulunamazsa ana dalın
birleştirilmiş başka bir adıyla bir ek arama yapılabilir. Dal bütçesi HTTP
isteği sayısını belirtmez. Alt sorgu başlık ile birlikte gönderilir.
Bu sorguların sonuçları ebeveynin rol kararını otomatik değiştirmez.

Yerel SQLite önbelleği --cache dizininde (varsayılan .research-cache)
sorgu ve sayfa metinlerini, model çıktılarını ve grafiği saklar.
Veriler şifrelenmez. Başka kullanıcılarla paylaşmayın. --ttl saniye cinsinden
varsayılan 86400, en fazla 604800. Önceki 7 günden eski kayıtlar açılışta
ayıklanır. Sonuç bulunup sayfa okunamadığında yeniden deneme süresi 600
saniyeyle sınırlanır. --refresh okumayı atlar ve başarılı sonuçları yeniler.
--ttl 0 veri tekrar kullanımını ve yeni kayıt yazımını kapatır.
Model ağırlığı veya komutlar değiştiğinde --refresh kullanın.
Süre ölçümü sorgu ve model işlemlerini kapsar, Python başlangıcını ve
çıktı dosyalarının yazılmasını kapsamaz.

## Aşamalı grafik ve arka planda çalışma

Uyarlanabilir araştırmayla aynı servisleri ve önbelleği kullanır. Aşağıdaki
komut terminale işlem numarasını döndürür. Çalışma sürerken /tmp/canli.html
dosyasını yerel tarayıcıda açın. Aynı çıktı yoluna eşzamanlı iki iş başlatmayın.

```bash
.venv/bin/python -B evaluation/progressive.py "Bartın'da ne yenir?" /tmp/canli.json --background
(cd evaluation && ../.venv/bin/python -B -m unittest test_progressive test_adaptive test_autonomous test_source_categories test_discover test_resolve_roles test_html_structure test_verify_graph)
```

--background kullanılmazsa işlem ön planda çalışır ve aşamaları terminale yazar.
--limit varsayılan 4 dal, --cache varsayılan .research-cache dizinidir.
Önbelleksiz ölçüm için daha önce kullanılmamış bir --cache dizini seçin.
--background yerel bir alt süreç kullanır. Sunucuyu kendisi başlatmaz.
Günlük .log dosyasındadır ve kaynak bilgileri içerebilir.

Arama ile yerel sorgu planlaması birlikte başlar. Her ara HTML dosyası
atomik olarak değiştirilir. Sonuç sayfası bir saniye arayla yeniden yüklenir.
Açılmış bölümler geri kapanabilir. Geçici adaylar tür denetiminde elenebilir.
Başarı veya yakalanan hata sonrası sayfa yenilemesi durur. Yarım kalan
araştırmada .events.json içindeki son aşama durum bilgisi verir.
Son HTML'nin altındaki zaman çizelgesi önemli aşamaları gösterir.
Ölçüm işçi başlatılıp Python modülleri yüklendikten sonra başlar. HTML'nin
diske yazılma anını ölçer. Süreç başlatma, tarayıcı yenilemesi ve boyama
süresi dahil değildir. Nihai JSON içindeki timeline ve .events.json
aynı olayları içerir. Canlı deneyde kullanılan arama sorguları search
alanına, önbellek kullanımı stats alanına kaydedilir.

## Düğüm görünümü

Yerel test ekranı başlangıçta evaluation/tree-bartin.html dosyasını gösterir.
Kaynak verisi progressive-bartin.json kaydıdır. Yeni araştırmalar aynı
graph_view.py çizicisini kullanır. Ana ekranda çok yayınlı sonuçlar ayrı
düğümlerdir. Tek yayınlı adaylar kategori düğümlerinden incelenir.
Alt araştırmalar kendi üst kavramlarının altında yer alır. Kaynak adları
bağlantıdır. Birden fazla yayında eşleşmeyen ayrıntılar açılır bölümde kalır.

### Adlandırılmış işletme ve kurum listeleri

Aşamalı araştırmada yerel model kuruluş adaylarını kaynak metnine göre yeniden değerlendirir.
Aynı pasajda kısa bir Türkçe çoğul başlıktan sonra en az iki ayrı onaylanmış
“Ad: açıklama” kaydı varsa, başlığın son sözcüğü ana dal olur. Bu kayıtlar
odak kavramına doğrudan bağlanmaz. JSON çıktısında entity_lists alanı
adayları ve kaynaklarını tutar. Tek yayın bağımsız doğrulama sayılmaz.
Farklı başlık ve liste biçimleri gözden kaçabilir.

### Konu düğümlerinin açıklamaları

Ana konuların context alanı, yapılandırılmış verilerin yanında açıklama
cümlelerini de inceler. Türkçe ilişki ifadeleriyle seçilen en fazla on
cümle için yerel model kısa yanıt üretir. Odak adı cümleden çıkarıldıktan
sonra yanıtın hâlâ metinde geçmesi gerekir. Tek kaynaklı açıklamalar
kaynak sayısı ve bağlantıyla gösterilir. Bu, bağımsız doğrulama değildir.
İlişki türleri sınırlıdır ve her ifade biçimi yakalanmayabilir.

### Serbest ilişki başlıkları ve alt ağaçlar

open_relations.py ana dal başına altı, ayrı konu başına dokuz cümleye
kadar değerlendirir. Yerel model hedefleri önerir, kaynak cümlesindeki
doğrudan ilişkiyi tekrar okur ve kabul edilen değerler için Türkçe
başlıklar üretir. Önceki dar sorular ana dallarda eksik değerleri tamamlar.
Bu denetim bağımsız kaynak doğrulaması değildir.

Odak adının içinde geçen ve kaynak cümlesinde ayrıca bulunan özel adlar
araştırma sırasına eklenebilir. Derinlik ve dal bütçesi izin verirse ad
ayrı bir arama sorgusu olarak gönderilir. Sonuç varsa → alt ağaca, ↗
kaynağa gider. Alt ağaç önceden hazırlanır. Başlık ve kapsam, kaynaklara
ve modelin çıkarımlarına göre değişebilir.

### Tıklayarak araştırma

Yerel test ekranında ilk grafiğin otomatik hazırlık bütçesi ile etkileşimli
gezinme ayrıdır. Konu düğmeleri aynı kökenden gelen ve oturum belirteci
taşıyan POST ile bir araştırma açar. Kaynak bağlantıları yayına gider.
Her tıklama yeni bir sayfa açar. Geri ve Ana ağaç bağlantıları vardır.
Geçmiş test sunucusu yeniden başlatılana kadar geçerlidir.

Sabit gezinme derinliği yoktur. Her seferinde tek çalışan süreç konu için
en fazla beş farklı yayın adayını inceler. Yetersiz metin bulunursa ikinci
arama denenir. Alt alan adları ve kopya cümleler ayıklanır. Alan adı
çeşitliliği editoryal bağımsızlık garantisi vermez. Kaynaklar bir gün
önbellekte tutulabilir. İlk grafiğin önbelleksiz seçeneği oturuma özel
ayrı bir önbellekle başlar. Bir kaynağın bulunması her bilginin birden
fazla kez doğrulandığı anlamına gelmez. Kullanıcı ayrıca düğüm adlarının
arama hizmetlerine iletildiğini dikkate almalıdır.

### Cevap kalitesi sınavı

evaluation/exam.py, 36 sabit soruyu dondurulmuş sayfalar üzerinde yanıtlar.
Sayfalar değişmediği için iki çalıştırma arasındaki fark koddan gelir.
Model yanıtları isteme göre saklanır; yeni çalıştırma yalnız değişen
istemleri sorar. Ayrılmış (holdout) 12 soru ayar yaparken kullanılmaz.

```bash
.venv/bin/python -B evaluation/exam.py collect
CONTEXT_AI_PORT=11529 .venv/bin/python -B evaluation/exam.py run yeni
.venv/bin/python -B evaluation/exam.py report once yeni
```

Alakasız sayfaları eleme (evaluation/relevance.py, `POST /relevance`) ayrı
ölçülür. Her soru kendi 3 sayfası ve komşu soruların 7 sayfasıyla sorulur;
etiketler evaluation/exam/relevance.json içindedir:

```bash
CONTEXT_AI_PORT=11529 .venv/bin/python -B evaluation/exam.py sift ayar
CONTEXT_AI_PORT=11529 .venv/bin/python -B evaluation/exam.py sift ayrılmış
```

Sonuçlar modele beşer beşer verilir; onar verildiğinde model daha çok
karıştırdı. 10 sonuç yaklaşık 5 saniye sürer. Hepsi alakasız görünürse hiçbiri
elenmez.

Haritaya sorulan sorular (evaluation/page_question.py, `POST /ask`)
evaluation/exam/asked.json ile ölçülür: 60 sorunun yanıtı sayfalarda yazar,
27 sorununki yazmaz. İkinci grupta doğru davranış yanıt vermemektir:

```bash
CONTEXT_AI_PORT=11529 .venv/bin/python -B evaluation/exam.py ask ayar
CONTEXT_AI_PORT=11529 .venv/bin/python -B evaluation/exam.py ask ayrılmış
CONTEXT_AI_PORT=11529 .venv/bin/python -B evaluation/exam.py ask son
```

Kod soruya en yakın 8 bölümü seçer, model bilginin geçtiği cümleyi kopyalayıp
yanıtı yazar, kod sayı, birim, ad ve sözcükleri kaynakla karşılaştırır.
Modele önce "yanıt var mı" diye sormak ve sonucu modele denetletmek denendi;
ikisinde de bilgi yazdığı halde hayır dedi. Okunan sayfa metinleri bir hafta saklanır ve
`DELETE /answers` ile silinir. Soru saklanmaz.

Karşılaştırma tablosu (evaluation/comparison.py, `POST /compare`) 2-4 seçenek
ve en çok 8 ölçüt alır; ölçüt verilmezse sayfalardan çıkarır. Sayfalardaki hazır
tabloları kod okur. Kalan hücrelerde kod cümleleri seçeneklere göre böler, model
yalnız ölçüte uyan parçanın numarasını seçer, kod parçanın ölçütü andığını
denetler. Hücrede sayfanın kendi sözü durur, uygun parça yoksa boş kalır.
Değeri modele kopyalatmak denendi: yavaştı ve sözcükleri bozuyordu. Bilinen
sınırlar: cümlenin öznesi seçeneğin adını içeren başka bir şey olabilir
("elektrikli motor"), ölçütle aynı kökten bir sözcük yanıltabilir.

Doğru ve yanlış işaretleri evaluation/exam/judgements.json içindedir. Yeni
bir cevap işaretlenmemişse rapor onu "incelenmemiş" sayar. Sayfa kopyaları
ve çalıştırma çıktıları git dışında tutulur.
