# Context Browser

Arama sonuçlarını konulara ayıran, seçilen dalları derinlemesine araştırıp sayfaları yerelde okuyan ve **kaynaklı cevaplar** üreten masaüstü araştırma tarayıcısı.

Yapay zekâ modeli kendi bilgisayarında çalışır; okunan sayfalar, sorular ve araştırma notları bulut servislerine gönderilmez.

**[📖 Kullanım Rehberi](docs/KULLANIM-REHBERI.md)** · [Özellikler](#-özellikler) · [Sistem Gereksinimleri](#-sistem-gereksinimleri) · [Kurulum](#-kurulum) · [Yerel Servisler](#-yerel-servisler) · [Geliştirme](#-geliştirme) · [Mimari](docs/ARCHITECTURE.md) · [Güvenlik](docs/SECURITY.md)

---

## ✨ Özellikler

- **Bağlam grafiği ve dal araştırması:** Arama sonuçlarını konulara ayırır. Bir konuya tıkladığında ana grafiği bozmadan ilgili dal için bağımsız site aramaları yapar, sayfaları okur ve kanıtlı cevapları grafiğe ekler.
- **Doğrulanmış sayfa yanıtları:** Aday cevapları doğrudan sayfa metnine göre doğrular, ek kaynaklara karşı çapraz kontrol yapar ve kademeli kanıt ilerlemesini gösterir.
- **Kaynaklı özet ve soru-cevap:** Okunan sayfaları kaynak numaralarıyla özetler; haritaya sorduğun sorulara alıntılı yanıt verir.
- **Karşılaştırma tablosu:** 2–4 seçeneği ortak ölçütler altında, her değerin kaynağıyla yan yana karşılaştırır.
- **Araştırma defteri ve PDF raporu:** Önemli cevapları, alıntıları ve notları kaynak adresleriyle saklar; tek tıkla PDF rapor veya grafik görseli dışa aktarır.
- **Alakasız sayfa eleme:** Konu dışı sonuçları gizler, gerektiğinde tek tıkla geri getirir.
- **Okuma modu (`F9`):** Web sayfalarını betiksiz, sade okuma görünümünde açar.
- **Günlük tarayıcı araçları:** Sekmeler, yer imleri, indirmeler, sayfa içi arama (`Ctrl + F`), yakınlaştırma, klavye kısayolları (`F1`) ve oturum geri yükleme.
- **Kurulum sihirbazı (Windows, macOS, Linux):** Eksik yerel bileşenleri (SearXNG, Ollama, yanıt motoru paketleri ve Qwen 2.5 7B) SHA-256 doğrulaması ve kaldığı yerden devam etme desteğiyle otomatik kurar.

---

## 📋 Sistem Gereksinimleri

Context Browser Windows, macOS ve Linux için paketlenir. Günlük kullanımda **Fedora Linux (`x86_64`)** üzerinde denenmiştir; diğer sistemlerde kurulum ve açılış GitHub Actions ile otomatik denenir.

### Donanım Gereksinimleri

| Bileşen | Minimum (Yalnızca Tarayıcı) | Önerilen (Yerel Yapay Zekâ ile Tam Kullanım) |
| --- | --- | --- |
| **İşletim Sistemi** | Windows 10/11 (x64), macOS (Apple veya Intel), Linux (`x86_64`) | Güncel sürüm |
| **İşlemci (CPU)** | 4 çekirdekli | 8+ çekirdekli modern işlemci |
| **Bellek (RAM)** | 4 GB | **16 GB+** (GPU yoksa model RAM üzerinde ~6–8 GB kullanır) |
| **Ekran Kartı (GPU)** | Gerekli değil | **6 GB+ VRAM** NVIDIA (CUDA) veya AMD (ROCm) GPU, ya da Apple işlemci *(önerilir; CPU ile de çalışır ancak yanıtlar daha yavaştır)* |
| **Boş Disk Alanı** | ~500 MB | **En az 12 GB** *(Ollama ~1,76 GB arşiv + Qwen 2.5 7B ~4,7 GB model + SearXNG ve çalışma önbelleği)* |
| **İnternet** | Web araması için | İlk kurulum için **Windows/Linux'ta ~7 GB, macOS'ta ~5 GB indirme** (GitHub, PyPI ve Ollama kayıt servisine erişim) |

### Yazılım Gereksinimleri

#### 1. Hazır Kurulum Dosyası ile Kurulum

Önceden kurulması gereken bir şey yoktur; Python dahil gereken her şeyi [kurulum sihirbazı](#kurulum-sihirbazı) hazırlar. Linux paketleri `curl` gibi sistem araçlarını kendisi ister (AppImage'da `curl` kurulu olmalıdır).

#### 2. Kaynak Koddan Derleme ve Geliştirme

Şunlar gerekir:

| Araç | Sürüm / Not |
| --- | --- |
| **Node.js & npm** | `>= 22.12.0` *(önerilen **Node.js 24 LTS**, `.nvmrc` içinde tanımlı)* |
| **Python** | `3.12` *(SearXNG kurulumu için)* ve `python3` *(cevap motoru için)* |
| **Sistem Araçları** | `git`, `curl`, `openssl`, `poppler-utils` |
| **RPM Paketleme (isteğe bağlı)** | `rpm-build` (`npm run package:rpm` için) |
| **Yerel Model Çalıştırıcı** | [Ollama](https://ollama.com) ve `qwen2.5:7b` modeli (`ollama pull qwen2.5:7b`) |

> **Fedora'da geliştirme bağımlılıklarını tek komutla kurmak için:**
>
> ```bash
> sudo dnf install nodejs npm git curl openssl poppler-utils python3 python3.12 \
>   python3-beautifulsoup4 python3-numpy python-pip-wheel tar zstd rpm-build
> ```

---

## 🚀 Kurulum

### Yöntem A — Hazır Kurulum Dosyası (Önerilen)

[Sürümler sayfasından](https://github.com/iismaili/Context-Browser/releases) sistemine uygun dosyayı indir ve kur:

| Sistem | Dosya | İlk açılışta |
| --- | --- | --- |
| Windows 10/11 (x64) | `…-win-x64.exe` | "Windows bilgisayarınızı korudu" çıkarsa **Ek bilgi → Yine de çalıştır** |
| macOS, Apple işlemci | `…-mac-arm64.dmg` | Uygulamalar klasörüne sürükle. Açılmazsa Sistem Ayarları → Gizlilik ve Güvenlik → **Yine de Aç** |
| macOS, Intel işlemci | `…-mac-x64.dmg` | Aynı |
| Ubuntu, Debian | `…-linux-amd64.deb` | `sudo apt install ./dosya.deb` |
| Fedora | `context-browser-….rpm` | `sudo dnf install ./dosya.rpm` |
| Diğer Linux | `…-linux-x86_64.AppImage` | Çalıştırma izni ver ve aç; sistemde `curl` olmalı |

Sayfada henüz bir sürüm yoksa dosyayı [kendin üretebilirsin](#kurulum-dosyası-üretme). Uyarılar, paketler ücretli bir geliştirici sertifikasıyla imzalanmadığı için çıkar.

### Kurulum sihirbazı

Uygulama ilk açıldığında araştırma için gereken araçları denetler. **İndir ve kur** düğmesi eksikleri sırayla kurar:

1. **SearXNG** (web araması) ve kendi Python ortamı
2. **Ollama** (modeli çalıştıran program)
3. **Yanıt motorunun** Python paketleri
4. **Qwen 2.5 7B** modeli (4,7 GB)

Bunlar olmadan araştırma çalışmadığı için ilk kurulum atlanamaz; **Çık** uygulamayı kapatır, sonraki açılışta sihirbaz geri gelir. Zaten kurulu olanlar korunur ve yeniden indirilmez.

- Windows ve Linux'ta yaklaşık 7 GB, macOS'ta 5 GB indirilir. En az 12 GB boş alan ve 8 GB bellek önerilir.
- Bilgisayarında Python kurulu olması gerekmez; sihirbaz kendi kopyasını kullanır, sistemindekini değiştirmez.
- **Durdur** ile kesebilir, **Tekrar dene** ile sürdürebilirsin. Büyük dosyalar kaldığı yerden devam eder.
- Araçlar kullanıcı verisi klasöründeki `components-v1` altına, model Ollama'nın kendi deposuna kurulur. Yönetici izni istenmez.
- Sürümler sabittir; SearXNG, Ollama ve kurulum aracı arşivleri SHA-256 ile doğrulanır. GitHub, PyPI ve Ollama adreslerine erişim gerekir.

### Kurulum dosyası üretme

Her sistemin dosyası o sistemde üretilir ve `out/installers/` altına yazılır:

```bash
git clone https://github.com/iismaili/Context-Browser.git
cd Context-Browser
npm install
npx install-electron          # Electron ikilisi otomatik inmediyse
npm run package
```

Fedora RPM'i için (`rpm-build` gerekir):

```bash
npm run package:rpm
sudo dnf install ./out/context-browser-*.rpm
```

`v0.7.0` gibi bir etiket gönderilince GitHub Actions üç sistemde de kurulumu dener, dosyaları üretir ve taslak bir sürüme ekler; Fedora RPM'i buna dahil değildir.

> - **Güncelleme:** Yeni paketi kurduktan sonra çalışan uygulamayı kapatıp yeniden açın.
> - **Kaldırma:** Geçmiş, defter ve yer imleri kullanıcı verisi klasöründe korunur (Linux'ta `~/.config/Context Browser`).

---

### Yöntem B — Kaynak Koddan Geliştirme Modunda Çalıştırma

#### 1. Bağımlılıkları kur

```bash
npm install
npx install-electron          # Electron ikilisi inmediyse
```

#### 2. Arama (SearXNG), cevap motoru ve yapay zekâ modelini hazırla

Bu adım bir kez yapılır. Yapılmazsa uygulama yalnızca web tarayıcısı olarak çalışır; yerel arama ve sayfa yanıtları devre dışı kalır.

```bash
# Cevap motoru (Python sanal ortamı)
python3 -m venv engine/.venv
engine/.venv/bin/pip install -r engine/requirements.txt

# Yerel arama motoru (SearXNG)
git clone https://github.com/searxng/searxng.git ~/.local/share/context-ai-searxng
git -C ~/.local/share/context-ai-searxng checkout 520f91e
sed -i 's/^DEFAULT_IMPERSONATE = "chrome"/DEFAULT_IMPERSONATE = "none"/' \
  ~/.local/share/context-ai-searxng/searx/network/client.py
python3.12 -m venv ~/.local/share/context-ai-searxng/.venv
~/.local/share/context-ai-searxng/.venv/bin/pip install \
  -r ~/.local/share/context-ai-searxng/requirements.txt \
  -r ~/.local/share/context-ai-searxng/requirements-server.txt
mkdir -p ~/.config/context-ai-searxng
sed "s/CHANGE_ME/$(openssl rand -hex 32)/" packaging/searxng-settings.yml \
  > ~/.config/context-ai-searxng/settings.yml

# Ortam ayarları ve yerel model
cp .env.example .env
ollama pull qwen2.5:7b
```

> `ollama pull` sırasında Ollama çalışıyor olmalıdır. Ollama `11529` portunda çalışıyorsa komutun başına `OLLAMA_HOST=127.0.0.1:11529` ekleyin.

#### 3. Uygulamayı başlat

```bash
npm run dev
```

---

## 🧭 Hızlı Kullanım

1. Üstteki birleşik adres/arama çubuğuna bir konu veya soru yazıp `Enter`'a basın (URL yazarsanız doğrudan site açılır).
2. **Bağlam grafiği** görünümüne geçin; bir konuya tıklayın veya **Tüm konuları oku** düğmesini kullanın.
3. Cevabın kaynağına veya özetteki referans numarasına tıklayarak ilgili alıntıyı sayfa içinde görün.
4. Önemli bulguları **Deftere ekle** ile kaydedin, **Raporu kaydet** ile PDF çıktısı alın.

**Temel kısayollar:** `F1` Kısayol listesi · `F9` Okuma modu · `Ctrl + F` Sayfada ara · `Ctrl + D` Yer imi

Tüm özellikler, veri konumları ve sorun giderme adımları için **[Kullanım Rehberi](docs/KULLANIM-REHBERI.md)** belgesine bakın.

---

## ⚙️ Yerel Servisler ve Ortam Değişkenleri

Araştırma özellikleri bu bilgisayarda yalnızca yerel arayüz (`127.0.0.1`) üzerinden çalışan üç servisi kullanır. Uygulama bu servisleri açılışta başlatır, çökerse yeniden başlatır ve kapanırken durdurur. Zaten çalışan bir servis varsa onu kullanır ve kapatmaz. Durumlarını **Kontrol merkezi → Ayarlar → Yerel servisler** ekranından izleyebilirsiniz.

| Servis | Yerel Adres | Nerede Aranır |
| --- | --- | --- |
| **Arama (SearXNG)** | `http://127.0.0.1:8888` | Profil `components-v1/search` veya `~/.local/share/context-ai-searxng` (`~/.config/context-ai-searxng/settings.yml`) |
| **Model (Ollama)** | `http://127.0.0.1:11529` *(yalnız `11434` açıksa o)* | Profil `components-v1/model/bin/ollama`, `PATH`, `~/.local/bin`, `/usr/local/bin`, `/usr/bin` |
| **Cevap Motoru** | `http://127.0.0.1:8767` *(önizlemede `18767`)* | Kurulu paketin içi (`/opt/context-browser/resources/engine`); geliştirmede `./engine` |

### Ortam Değişkenleri (`.env`)

`.env` dosyası yalnızca `npm run dev` ve `npm start` ile okunur ve git'e eklenmez. Boş bırakılırsa varsayılan yerel adresler kullanılır.

| Değişken | Açıklama |
| --- | --- |
| `CONTEXT_BROWSER_SERVICES=off` | Uygulama yerel servisleri otomatik başlatmaz |
| `CONTEXT_BROWSER_SEARXNG_ORIGIN` | Harici SearXNG adresi (JSON çıktısı açık, HTTPS veya loopback HTTP) |
| `CONTEXT_BROWSER_ANSWERS_ORIGIN` | Harici yerel cevap motoru adresi (loopback HTTP) |
| `CONTEXT_BROWSER_SEARXNG_DIR` | Özel SearXNG kurulum klasörü |
| `CONTEXT_BROWSER_ENGINE_DIR` | Özel Python cevap motoru klasörü |
| `CONTEXT_BROWSER_BRAVE_API_KEY` | SearXNG yanıt vermezse yedek Brave Search API anahtarı |
| `CONTEXT_BROWSER_SERPAPI_API_KEY` | SearXNG ve Brave yanıt vermezse yedek SerpApi anahtarı |
| `CONTEXT_BROWSER_LOG_LEVEL` | Günlük düzeyi (`error` \| `warn` \| `info` \| `debug`) |

---

## 🛠️ Geliştirme

| Komut | Açıklama |
| --- | --- |
| `npm run dev` | `main`, `preload` ve `renderer` derler; Electron'u geliştirme modunda başlatır |
| `npm run build` | `dist/` altına derleme üretir (`npm run build:release` ile üretim derlemesi) |
| `npm start` | Derler ve Electron uygulamasını başlatır |
| `npm run package` | Bu sistemin kurulum dosyasını `out/installers/` altında üretir |
| `npm run test:setup` | İlk kurulumu boş profilde gerçekten yapar; ~2 GB indirir (`-- --no-model` Ollama'yı atlar) |
| `npm run package:rpm` | Kurulabilir Fedora RPM paketini `out/` altında üretir |
| `npm run typecheck` | TypeScript `strict` tip kontrolü |
| `npm run lint` | ESLint kontrolü |
| `npm run format` / `format:check` | Prettier biçimlendirme / kontrolü |
| `npm test` | Vitest birim ve güvenlik testleri |
| `npm run test:electron` | Gerçek Electron ile yerel uçtan uca test *(başsız ortamda `CONTEXT_BROWSER_QA_HEADLESS=1`)* |
| `npm run test:search-quality` | Arama sıralaması ve kaynak köprüleri kalite testleri |
| `npm run release:check` | Tip, test, lint, biçim, üretim derlemesi ve paket doğrulamasının tümü |
| `npm run preview:build` | Örnek verili, tek dosyalık çevrimdışı arayüz önizlemesi üretir |

### Proje Yapısı

- `src/main/`: Pencere, sekme yöneticisi, gezinme politikası, okuma modu ve IPC uçları
- `src/main/context-engine/`: Arama sağlayıcıları, kaynak kalitesi, kümeleme, önbellek, kota ve benzerlik
- `src/main/context-integration/`: IPC entegrasyonu, SQLite geçmişi, araştırma defteri ve sayfa cevapları
- `src/main/services/`: Yerel servis bulucu, gözetmen (`supervisor`) ve kurulum sihirbazı
- `src/preload/`: Renderer'a sunulan dar kapsamlı, tipli `window.contextBrowser` API'si
- `src/renderer/`: Sekme şeridi, birleşik adres/arama çubuğu, bağlam grafiği ve kurulum ekranı
- `src/shared/`: Ortak IPC sözleşmeleri ve girdi doğrulayıcıları
- `engine/`: Sayfaları okuyan Python cevap motoru ve deneyleri ([engine/README.md](engine/README.md))
- `packaging/`: `electron-builder` ayarı, RPM tanımı (`.spec`), masaüstü kısayolu, simge ve SearXNG yapılandırması
- `tests/`: Birim, güvenlik, arama kalitesi ve kurulum testleri
- `docs/`, `phases/`: Kullanım rehberi, mimari, güvenlik ve aşama dokümanları

### Aşamalar ve Ekip

| Aşama | Kapsam | Sorumlu | Belge |
| --- | --- | --- | --- |
| 1 | Electron çekirdeği, güvenli IPC, adres çubuğu, `WebContentsView` sekmeleri | İsmail Şaban Yıldırım | [Devir notu](phases/phase-01-foundation/HANDOFF.md) |
| 2 | Arama sağlayıcıları, bağlam kümeleme, önbellek/kota, yerel araştırma motoru ve paketleme | Muharrem Ünal | [Devir notu](phases/phase-02-context-engine/HANDOFF.md) |
| 3 | Graph Studio arayüzü, birleşik adres/arama çubuğu, SQLite geçmişi ve arama kalitesi | Yusuf Emin Kavak | [Görevler](phases/phase-03-renderer/TODO.md) |

---

## ⚠️ Bilinen Sınırlamalar

- Cevaplar, özetler ve tablolar yerel modelle üretilir; kaynak doğrulaması hatayı azaltır ancak sıfırlamaz.
- Bazı siteler otomatik okumayı engelleyebilir; sayfa değiştiyse alıntıya kaydırma çalışmayabilir.
- Alakasız sayfa elemesi yalnızca ilk 20 sonuca bakar; cevap motoru kapalıysa sayfa gizlenmez.
- Geçmiş (40 harita), defter (500 kayıt), yer imleri (200) ve açık sekmeler (30) kullanıcı profil klasöründe şifresiz tutulur.
- Yer imlerinde klasörleme ve içe/dışa aktarma henüz yoktur.
- İndirme sürerken pencere kapatılırsa uygulama uyarı verir; kapatılan indirme yarım kalır.
- Yalnızca `http(s)` adresleri açılır; kamera, mikrofon, konum ve bildirim izinleri engellenir.
- Pencere boyutu hatırlanır, ekrandaki konumu hatırlanmaz.
- Kota sayacı oturum bazlıdır; harici sağlayıcıların gerçek kullanım/fatura bilgisini yansıtmaz.
- Üretimde kümeleme yerel TF-IDF ile yapılır; bulut LLM ve Ollama kümeleyicileri kodda bulunur ancak varsayılan akışta bağlı değildir.
- Tarayıcı eklentisi, kullanıcı hesabı, cihazlar arası eşitleme ve otomatik güncelleme yoktur.
