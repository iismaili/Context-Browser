# Context Browser

Arama sonuçlarını etkileşimli bir bağlam grafiğinde gösteren, Electron tabanlı masaüstü tarayıcı.

| Aşama | Kapsam | Sorumlu | Belge |
| --- | --- | --- | --- |
| 1 | Electron çekirdeği, güvenli IPC, adres çubuğu, `WebContentsView` sekmeleri | İsmail Şaban Yıldırım | [Devir notu](phases/phase-01-foundation/HANDOFF.md) |
| 2 | Arama sağlayıcıları, bağlam kümeleme, önbellek ve kota, haritalar arası benzerlik | Muharrem Ünal | [Devir notu](phases/phase-02-context-engine/HANDOFF.md) |
| 3 | Graph Studio arayüzü, birleşik adres/arama çubuğu, SQLite geçmişi | Yusuf Emin Kavak | [Görevler](phases/phase-03-renderer/TODO.md) |

Not sistemi, RAG, kullanıcı hesapları ve senkronizasyon kapsam dışıdır. Üretimde kümeleme yerel TF-IDF ile yapılır; bulut LLM ve Ollama kümeleyicileri kodda bulunur ama bağlı değildir.

## Gereksinimler

- **Node.js:** `>= 22.12.0` (önerilen: Node.js 24 LTS; `.nvmrc` içinde `24` tanımlıdır).
- **Paket yöneticisi:** `npm` (`package-lock.json` ile sabitlenmiş sürümler).
- **Electron:** `45.8.2` (Chromium ve `WebContentsView` Electron ile birlikte gelir; ayrı Chromium build/fork yapılmaz).

## Kurulum ve Çalıştırma

```bash
# 1. Bağımlılıkları kur
npm install

# 2. (İlk kez çalıştırmada gerekli ise) Electron ikilisini indir
npx install-electron

# 3. Geliştirme modunda derle ve uygulamayı başlat
npm run dev
```

### Yerel servisler

Araştırma bu bilgisayardaki üç programı kullanır. Uygulama açılırken bunları başlatır, çökerse yeniden başlatır ve kapanırken durdurur. Zaten çalışan bir program varsa onu kullanır ve kapatmaz.

| Servis | Adres | Nerede aranır |
| --- | --- | --- |
| Arama (SearXNG) | `127.0.0.1:8888` | `~/.local/share/context-ai-searxng`, ayarı `~/.config/context-ai-searxng/settings.yml` |
| Model (Ollama) | `127.0.0.1:11529`; yalnız `11434` açıksa o | `PATH`, `~/.local/bin`, `/usr/local/bin`, `/usr/bin` |
| Cevap motoru | `127.0.0.1:8767` | Kurulu uygulamanın içinde; geliştirmede bu depodaki `engine` klasörü |

Durum ve "Yeniden başlat" düğmesi Kontrol merkezi → Ayarlar → "Yerel servisler" bölümündedir. Model bir kez indirilmelidir (4,7 GB): `ollama pull qwen2.5:7b`. Ollama 11529'da çalışıyorsa komutun başına `OLLAMA_HOST=127.0.0.1:11529` ekleyin.

İlk kurulum (Linux; `git`, `curl`, `openssl`, Python 3.12 ve PDF okumak için `poppler-utils` gerekir):

```bash
# Cevap motoru
python3 -m venv engine/.venv
engine/.venv/bin/pip install -r engine/requirements.txt

# Arama
git clone https://github.com/searxng/searxng.git ~/.local/share/context-ai-searxng
git -C ~/.local/share/context-ai-searxng checkout 520f91e
sed -i 's/^DEFAULT_IMPERSONATE = "chrome"/DEFAULT_IMPERSONATE = "none"/' ~/.local/share/context-ai-searxng/searx/network/client.py
python3 -m venv ~/.local/share/context-ai-searxng/.venv
~/.local/share/context-ai-searxng/.venv/bin/pip install -r ~/.local/share/context-ai-searxng/requirements.txt -r ~/.local/share/context-ai-searxng/requirements-server.txt
mkdir -p ~/.config/context-ai-searxng
sed "s/CHANGE_ME/$(openssl rand -hex 32)/" packaging/searxng-settings.yml > ~/.config/context-ai-searxng/settings.yml

# Uygulama ayarı ve model
cp .env.example .env
ollama pull qwen2.5:7b
```

`.env` içinde `CONTEXT_BROWSER_SEARXNG_ORIGIN` ve `CONTEXT_BROWSER_ANSWERS_ORIGIN` boş bırakılırsa uygulama yukarıdaki yerel adresleri kullanır.

Ayarlar `.env` dosyasından veya süreç ortamından okunur; `.env` yalnız `npm run dev` ve `npm start` ile yüklenir ve git'e eklenmez.

| Değişken | Etkisi |
| --- | --- |
| `CONTEXT_BROWSER_SERVICES=off` | Uygulama hiçbir program başlatmaz |
| `CONTEXT_BROWSER_SEARXNG_ORIGIN` | Başka bir SearXNG (JSON çıktısı açık, HTTPS veya loopback HTTP); uygulama kendi SearXNG'sini başlatmaz |
| `CONTEXT_BROWSER_ANSWERS_ORIGIN` | Başka bir yerel cevap motoru; uygulama model ve motoru başlatmaz |
| `CONTEXT_BROWSER_SEARXNG_DIR`, `CONTEXT_BROWSER_ENGINE_DIR` | Programların klasörü farklıysa |
| `CONTEXT_BROWSER_BRAVE_API_KEY`, `CONTEXT_BROWSER_SERPAPI_API_KEY` | SearXNG yanıt vermezse sırayla denenir |

### Cevaplar

Bağlam grafiğinde bir konuya tıklanınca o konunun en fazla 6 sayfası sırayla okunur ve bulunan adlar dal olarak eklenir. Sayfa metni yalnız yerel modele gider. Cevap motoru kapalıysa grafik cevapsız çalışmaya devam eder.

### Kurulum paketi (Fedora)

```bash
npm run package:rpm
```

`out/` altında, çift tıklanarak veya `sudo dnf install ./out/context-browser-*.rpm` ile kurulan bir paket üretir. Paket Electron'u ve cevap motorunu içerir; SearXNG, Ollama ve modeli içermez. Paket imzalı değildir. Kaldırmak için `sudo dnf remove context-browser`; geçmiş ve yer imleri `~/.config/Context Browser` altında kalır.

## Komutlar

| Komut | Açıklama |
| --- | --- |
| `npm run dev` | `main`, `preload`, `renderer` çıktılarını derler ve Electron uygulamasını geliştirme modunda başlatır. |
| `npm run build` | `dist/` altına derleme üretir (`NODE_ENV=production npm run build` ile production build). |
| `npm start` | Derler ve Electron uygulamasını başlatır. |
| `npm run package:rpm` | Kurulabilir Fedora paketini `out/` altında üretir. |
| `npm run typecheck` | TypeScript `strict` tip denetimini çalıştırır. |
| `npm run lint` | ESLint kurallarını kontrol eder. |
| `npm run format` | Prettier ile kod biçimlendirmesini uygular. |
| `npm run format:check` | Prettier biçim kontrolünü çalıştırır. |
| `npm test` | Vitest birim ve güvenlik testlerini çalıştırır. |
| `npm run test:electron` | Gerçek Electron ile yerel uçtan uca test (önce derleme gerekir; başsız ortamda `CONTEXT_BROWSER_QA_HEADLESS=1`). |
| `npm run release:check` | Tip, test, lint, biçim, üretim derlemesi ve sürüm denetimlerinin tümü. |
| `npm run preview:build` | Örnek verili, tek dosyalık çevrimdışı arayüz önizlemesi üretir. |

## Klavye Kısayolları

`Ctrl` ve `Alt` kısayolları, odak web sayfasındayken de çalışır.

- `Ctrl/Cmd + T`: Yeni sekme aç
- `Ctrl/Cmd + W`: Aktif sekmeyi kapat
- `Ctrl/Cmd + 1…8`: O sıradaki sekmeye geç, `9`: son sekme
- `Ctrl/Cmd + L`: Adres çubuğuna odaklan
- `Ctrl/Cmd + R` veya `F5`: Sayfayı yenile; araştırmada aramayı önbelleksiz yeniden yap
- `Alt + Sol` / `Alt + Sağ`: Geri / İleri
- Sekmeye sağ tık: Çoğalt, sesi kapat, diğerlerini veya sağdakileri kapat; orta tık sekmeyi kapatır
- `F1`: Kısayol listesini aç
- `Ctrl/Cmd + P`: Web sayfasını PDF olarak kaydet (araştırma için "Raporu kaydet" düğmesi kullanılır)
- `F9`: Okuma modunu aç veya kapat (yıldızın yanındaki kitap düğmesi ya da sayfada sağ tık da açar)
- `F11`: Tam ekran (sayfadaki videonun tam ekranından `Esc` ile çıkılır)
- `Ctrl/Cmd + D`: Sayfayı yer imlerine ekle veya kaldır
- `Ctrl/Cmd + F`: Sayfada ara (araştırma görünümünde sonuç filtresine odaklanır)
- `Ctrl/Cmd + Shift + T`: Son kapatılan sekmeyi aç
- `Ctrl + Tab` / `Ctrl + Shift + Tab`: Sonraki / önceki sekme
- `Ctrl/Cmd + +`, `-`, `0` veya `Ctrl + tekerlek`: Sayfayı yakınlaştır, uzaklaştır, sıfırla
- `Ctrl` + tıklama veya orta tık: Bağlantıyı arka plan sekmesinde aç
- Sekme odağında `Sol/Sağ/Home/End`: Sekmeler arasında gezin
- Sekme odağında `Alt + Shift + Sol/Sağ`: Sekmeyi sola/sağa taşı (sıralama; fare ile sürükle-bırak da desteklenir)

## Bilinen Sınırlamalar

- Adres çubuğunda `http(s)` adresleri ve alan adları sayfayı açar, diğer metinler grafik araması başlatır. Diğer protokoller reddedilir.
- Her indirmede kayıt yeri sorulur; ilerleme üst çubukta görünür, oradan iptal edilir veya klasöründe gösterilir. Dosyalar uygulama içinden açılmaz; indirme sürerken pencere kapatılırsa uygulama sorar; kapatılan indirme yarım kalır. Uzak sayfa izin istekleri (kamera, mikrofon, konum, bildirim vb.) engellenir; yalnız tam ekran açıktır.
- Açık web sekmelerinin adres ve başlıkları (en fazla 30) kullanıcı verisi dizinindeki `open-tabs.json` dosyasında şifresiz tutulur ve açılışta geri yüklenir.
- Site girişleri, çerezler ve site depolaması kullanıcı verisi dizininde kalıcıdır. Kontrol merkezi → Ayarlar → "Site verilerini sil" hepsini temizler. Yalnız oturumluk çerez kullanan siteler yine giriş ister.
- Son 40 araştırma haritası, uygulamanın kullanıcı verisi dizininde şifresiz bir SQLite dosyasında tutulur. Kontrol merkezi → Geçmiş sayfasından tek tek veya topluca silinir; silme, cevap servisinin o aramalar için sakladığı sayfa cevaplarını da kapsar (servis kapalıysa arayüz bildirir). Açık sekmeler ve ziyaret edilen sayfalar bu geçmişe dahil değildir.
- Pencere boyutu `window-state.json` dosyasında hatırlanır; pencerenin ekrandaki yeri hatırlanmaz.
- Adres çubuğundaki "Güvenli değil" yalnız sayfanın şifresiz (`http`) açıldığını gösterir. İşaretin olmaması sitenin güvenilir olduğu anlamına gelmez.
- Bağlantının üstüne gelince adresi, adres çubuğunun sağında görünür; sayfa betikleri tıklamada başka adrese yönlendirebilir.
- "Cevapları kopyala" seçili konunun, konu seçili değilse okunmuş tüm konuların cevaplarını ilk kaynak adresleriyle panoya yazar.
- "Okunamayanları yeniden dene" yalnız okunamayan sayfaları okur; okumayı reddeden siteler yine reddedebilir.
- Cevabın açıklaması sayfadan aynen alınan bir cümledir. Sayfa adı yalnız listeliyorsa açıklama gösterilmez. "Nedir", "neden", "nasıl" gibi sorularda ad yerine soruyu yanıtlayan cümleler de konunun üstünde listelenir; cümleyi yerel model seçer, yanılabilir.
- Bir arama bitince yerel model, sonuçların başlığına, adresine ve kısa özetine bakıp başka bir konuyu anlatanları gizler; gizlenen sayfa okunmaz ve özete girmez. Harita hemen açılır, eleme arkadan yapılır ve sayfa okuma onu bekler. Grafiğin üstündeki satırdan gizlenenler görülür, tek tek veya topluca geri getirilir. Seçim oturum boyunca saklanır. Cevap motoru kapalıysa ya da hepsi alakasız görünürse hiçbir sayfa gizlenmez; yalnız ilk 20 sonuca bakılır.
- **Karşılaştırma tablosu:** Soru kutusunun yanındaki düğme 2-4 seçeneği aynı ölçütler altında yan yana gösterir. "SSD ile HDD farkı" gibi aramalarda form açık ve seçenekler yazılı gelir. Ölçüt yazılmazsa sayfalardan çıkarılır (en çok 8). Değerler görünen ilk 20 sayfanın tablolarından ve cümlelerinden alınır; her hücrede kaynağı vardır, bulunamayan hücre "—" kalır. Tablo deftere eklenir veya hesap tablosuna yapıştırılmak üzere kopyalanır. Deftere eklenmeyen tablo saklanmaz.
- **Okuma modu:** Sayfanın yalnız yazısını, resimlerini, tablolarını, kodlarını ve formüllerini gösterir; menü, reklam ve yorumlar çıkarılır. Yazı boyutu (14-32), yazı tipi ve renk (otomatik, açık, sepya, koyu) üstteki çubuktan seçilir ve `reader-style.json` dosyasında hatırlanır. Sayfada arama, PDF, deftere ekleme ve bağlantılar okuma modunda da çalışır. Yazı sayfa yapısından tahmin edilir: eksik veya fazla parça kalabilir, ana sayfa gibi yazısı olmayan sayfalarda açılmaz. Yalnız sayfada görünen metni gösterir; kapalı bölümleri veya ücretli içeriği açmaz.
- **Araştırma defteri:** Haritadaki yanıt, cevap, cümle ve özetin yanındaki "Deftere ekle" düğmesi onu alıntıları ve sayfa adresleriyle saklar. Web sayfasında seçilen metin sağ tıkla eklenir (en çok 1.000 karakter). Kontrol merkezi → Defter sayfasında kayıtlar aramaya göre gruplanır; not yazılır, aranır, kopyalanır, PDF veya web sayfası olarak kaydedilir. Kayıtlar kullanıcı verisi dizininde şifresiz `research-notebook.sqlite` dosyasındadır; geçmişi silmek defteri silmez. En çok 500 kayıt tutulur, dolunca eskiler atılmaz, yeni kayıt reddedilir.
- Haritanın üstündeki kutudan görünen sayfalara soru sorulur. İlk 20 sayfanın metni okunur, yerel model yanıtı yazar, yanıttaki sayı, ad ve sözcükler sayfadaki cümleyle karşılaştırılır. Altındaki alıntıya tıklanınca sayfa o yerde açılır. Doğrulanamayan yanıt gösterilmez, yerine en yakın bölümler verilir. Gizlenen ve engellenen siteler kullanılmaz. Deftere eklenmeyen sorular saklanmaz; okunan sayfa metinleri bir hafta yerelde durur ve geçmişle birlikte silinir.
- "Özetle", okunan sayfalardan 3-5 cümlelik bir özet ve sıradaki soruları yazar; "Tüm konuları oku" bitince kendiliğinden çalışır. Her cümle, dayandığı alıntılarla önce kodla, sonra yerel modelle karşılaştırılır ve doğrulanamayan cümle gösterilmez. Az cümle kalırsa özet, kaynaklardan aynen alınan cümlelerle tamamlanır; bunlar önce henüz anılmamış sitelerden seçilir. Bütün bilgi tek siteden geldiyse özet de tek siteye dayanır. Bu denetim hatayı azaltır, sıfırlamaz: numaraya tıklayıp kaynağı görün. Az cevap bulunduysa arama özetleri de kullanılır. Özet yalnız açık oturumda tutulur.
- Bir cevabın kaynağına veya özetteki numaraya tıklayınca sayfa o cümleye kayar ve cümleyi işaretler. Sayfa değiştiyse ya da site bunu engelliyorsa sayfa baştan açılır.
- Grafikte bir kaynağa sağ tıklayınca (klavyede `Shift + F10`) site gizlenir veya öne alınır. Tercih sonraki aramalara da uygulanır, en fazla 200 site `site-preferences.json` dosyasında tutulur ve Kontrol merkezi → Ayarlar → "Site tercihleri" bölümünden geri alınır.
- "Yan yana" açıkken kaynaklar grafiğin sağında, tek bir sayfa sekmesinde açılır. Bölmeyi kapatmak o sekmeyi kapatmaz.
- "Resim olarak kaydet" grafiğin tamamını PNG olarak yazar; "Büyüt" grafiği pencereye yayar, `Esc` küçültür.
- Okunan sayfaların cevapları bu bilgisayarda 7 gün saklanır; aramayı yenilemek bunları silmez.
- Donan sayfada uygulama beklemeyi veya yeniden başlatmayı sorar.
- Kota sayacı oturum içidir; sağlayıcının gerçek kullanımını veya faturasını göstermez.
- Adres çubuğu önerileri açık sekmeler, yer imleri ve eski aramalardan üretilir; yazılan metin öneri için hiçbir yere gönderilmez.
- "Raporu kaydet", haritayı ve o ana kadar okunan cevapları PDF olarak yazar; dosya adı `.html` ile biterse web sayfası olarak kaydeder.
- "Tüm konuları oku" sayfaları sırayla okur ve ilk okumada birkaç dakika sürebilir (yerel model hızına bağlıdır; okunan sayfalar saklanır). "Öne çıkanlar" en az iki farklı sayfada geçen cevaplardır; tıklanınca geçtiği sayfalar listelenir. Yakın yazımlar ("Ispıt", "İsbut") ve sorudaki yer adı eklenmiş adlar tek cevap sayılır.
- Yer imleri (en fazla 200) klasörsüzdür ve kullanıcı verisi dizinindeki `bookmarks.json` dosyasında şifresiz tutulur. İçe/dışa aktarma yoktur.
- Eklenti desteği, not sistemi ve otomatik güncelleme yoktur. Windows/macOS ve imzalı kurulum paketi test edilmemiştir.

## Aşama 1 kabul ölçütleri

- [x] Uygulama temiz kurulumdan geliştirme modunda açılıyor.
- [x] Renderer, Node.js/Electron ayrıcalıklarına doğrudan erişemiyor.
- [x] Renderer ile main arasındaki tüm yetkili iletişim dar kapsamlı preload API'si üzerinden yapılıyor.
- [x] Yeni sekme açma, sekme değiştirme, kapatma ve sıralama çalışıyor.
- [x] Adres çubuğu URL'yi doğrulayıp güvenli biçimde gezinme başlatıyor.
- [x] Sekme başlığı ve yükleme durumu arayüze aktarılıyor.
- [x] Sekme kapatıldığında ilgili `WebContentsView` ve listener'lar temizleniyor.
- [x] Temel güvenlik kontrolleri ve testler geçiyor.
- [x] README, mimari notlar ve bilinen sınırlamalar yazılmış.
- [x] GitHub'a Aşama 1 teslimi olarak push edilmiş (`feat/electron-core`).

## Klasörler

- `src/main/`: Ana pencere, `WebContentsView` sekme yöneticisi, URL/navigasyon politikası ve IPC handler'ları.
- `src/main/context-engine/`: Arama sağlayıcıları, kümeleme, önbellek/kota ve benzerlik motoru.
- `src/main/context-integration/`: Motorun IPC'ye bağlanması ve SQLite geçmişi.
- `src/preload/`: `contextBridge` üzerinden sunulan dar kapsamlı `window.contextBrowser` API'si.
- `src/renderer/`: Sekme şeridi, birleşik adres/arama çubuğu ve Graph Studio arayüzü.
- `src/shared/`: Ortak IPC sözleşmeleri, argüman doğrulayıcıları ve güvenli loglama araçları.
- `tests/`: URL doğrulama, navigasyon/popup politikası, IPC doğrulama/yetkilendirme ve `TabManager` yaşam döngüsü, bağlam motoru ve arayüz testleri.
- `phases/`: Aşama görev listeleri ve devir notları.
- `docs/`: Mimari kararlar, güvenlik kontrol listesi ve Definition of Done.
- `AGENTS.md`: Ajan için depo çalışma kuralları.
