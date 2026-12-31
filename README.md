# Context Browser

Arama sonuçlarını konulara ayıran, sayfaları okuyup kaynaklı cevap çıkaran masaüstü tarayıcı. Yapay zekâ modeli kendi bilgisayarında çalışır; okunan sayfalar ve sorular bulut hizmetine gönderilmez.

**[📖 Kullanım rehberi](docs/KULLANIM-REHBERI.md)** · [Kurulum](#kurulum) · [Geliştirme](#geliştirme) · [Mimari](docs/ARCHITECTURE.md) · [Güvenlik](docs/SECURITY.md)

## Neler yapar

- **Bağlam grafiği:** Sonuçları konulara ayırır, konuya tıklayınca sayfalarını okuyup cevapları ekler.
- **Kaynaklı özet ve soru:** Okunan sayfaları özetler, haritaya sorduğun soruyu alıntıyla yanıtlar.
- **Karşılaştırma tablosu:** 2-4 seçeneği aynı ölçütlerle, her değerin kaynağıyla yan yana koyar.
- **Araştırma defteri:** Cevapları, alıntıları ve notlarını kaynak adresleriyle saklar.
- **Alakasız sayfa eleme:** Başka konuyu anlatan sonuçları gizler, istersen geri getirir.
- **Okuma modu:** Sayfanın yalnız yazısını gösterir.
- **Günlük tarayıcı özellikleri:** Sekmeler, yer imleri, indirmeler, sayfada arama, PDF ve oturum geri yükleme.

## Kullanım

1. Üstteki kutuya bir konu veya soru yaz, `Enter`'a bas. Site adresi yazarsan sayfa açılır.
2. **Bağlam grafiği** görünümüne geç; bir konuya tıkla ya da **Tüm konuları oku** düğmesine bas.
3. Cevabın kaynağına veya özetteki numaraya tıklayıp sayfadaki yerini gör.
4. Gerekli olanları **Deftere ekle** ile sakla, **Raporu kaydet** ile PDF al.

En sık gereken tuşlar: `F1` kısayol listesi, `F9` okuma modu, `Ctrl + F` arama, `Ctrl + D` yer imi.

Bütün özellikler, kısayollar, verilerin nerede durduğu ve sorun giderme **[kullanım rehberinde](docs/KULLANIM-REHBERI.md)** anlatılır.

## Kurulum

Uygulama Fedora Linux üzerinde denenmiştir. Windows ve macOS test edilmemiştir.

### Fedora paketini indirdiysen

Fedora x86-64 paketini kurup Context Browser’ı aç. **İndir ve kur** düğmesi eksik SearXNG ve Ollama bileşenlerini, ardından gerekirse Qwen 2.5 7B modelini indirir. Yanıt motoru RPM içindedir. Tam kurulum için yaklaşık 6,5 GB internet trafiği ve 11 GB boş alan planla. Başarılı kontrolden sonra **Başla** düğmesine bas. Sonraki açılışlarda hizmetler otomatik başlar.

- İndirme sırasında geçerli dosya veya model katmanının miktarını görürsün. Paketlerin hazırlandığı sırada bulunan paket sayısı gösterilir.
- **Durdur** ile kesebilir, **Tekrar dene** ile devam edebilirsin. Hazır programlar korunur. Küçük arama arşivi yarım kaldıysa yeniden başlar. Ollama arşivinde sunucunun desteklediği ölçüde kaldığı yerden devam edilir. Model katmanlarını Ollama yönetir.
- **Şimdilik geç** ile doğrudan web adreslerini açabilirsin. Eksikler varsa sonraki açılışta sihirbaz geri gelir.
- Uygulama profilinin `components-v1` klasöründeki araçlar yalnızca o profile aittir. Model Ollama’nın model deposunda saklanır. Özel hizmet adreslerine kurulum yapılmaz.
- SearXNG için GitHub ve PyPI, Ollama için GitHub, model için Ollama kayıt hizmetine erişim gerekir. Sürümü sabitlenmiş iki uygulama arşivi SHA-256 ile doğrulanır. Ağ hatasında bağlantını kontrol edip tekrar dene. Başlatma sorunlarında Kontrol merkezi → Ayarlar → Yerel servisler bölümüne bak.

### Kaynak koddan kurulum için gereksinimler

- **Node.js** `>= 22.12.0` (önerilen 24 LTS, `.nvmrc` içinde tanımlı) ve `npm`
- **Python 3.12**, `git`, `curl`, `openssl`; PDF okumak için `poppler-utils`
- **[Ollama](https://ollama.com)** ve 4,7 GB'lık `qwen2.5:7b` modeli

### 1. Uygulama

```bash
npm install
npx install-electron   # Electron ikilisi inmediyse
```

### 2. Arama, cevap motoru ve model

Bu adım bir kez yapılır. Yapılmazsa uygulama web tarayıcısı olarak açılır, ama arama ve cevaplar çalışmaz.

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

`ollama pull` için Ollama açık olmalıdır. Ollama 11529 portunda çalışıyorsa komutun başına `OLLAMA_HOST=127.0.0.1:11529` ekle.

### 3. Çalıştır

```bash
npm run dev
```

### Kurulum paketi (Fedora)

```bash
npm run package:rpm
sudo dnf install ./out/context-browser-*.rpm
```

Paket Electron'u ve cevap motorunu içerir. SearXNG, Ollama ve model ilk açılış sihirbazında kurulabilir. Paket imzalı değildir. Güncellemeden sonra uygulamayı kapatıp yeniden aç. Kaldırmak için `sudo dnf remove context-browser`; geçmiş ve yer imleri `~/.config/Context Browser` altında kalır.

## Yerel servisler

Araştırma bu bilgisayardaki üç programı kullanır. Uygulama açılırken bunları başlatır, çökerse yeniden başlatır ve kapanırken durdurur. Zaten çalışan bir program varsa onu kullanır ve kapatmaz. Durumları Kontrol merkezi → Ayarlar → "Yerel servisler" bölümündedir.

| Servis | Adres | Nerede aranır |
| --- | --- | --- |
| Arama (SearXNG) | `127.0.0.1:8888` | `~/.local/share/context-ai-searxng`, ayarı `~/.config/context-ai-searxng/settings.yml` |
| Model (Ollama) | `127.0.0.1:11529`; yalnız `11434` açıksa o | `PATH`, `~/.local/bin`, `/usr/local/bin`, `/usr/bin` |
| Cevap motoru | `127.0.0.1:8767` | Kurulu uygulamanın içinde; geliştirmede bu depodaki `engine` klasörü |

### Ayarlar

`.env` dosyasından veya süreç ortamından okunur. `.env` yalnız `npm run dev` ve `npm start` ile yüklenir ve git'e eklenmez. Adresler boş bırakılırsa yukarıdaki yerel adresler kullanılır.

| Değişken | Etkisi |
| --- | --- |
| `CONTEXT_BROWSER_SERVICES=off` | Uygulama hiçbir program başlatmaz |
| `CONTEXT_BROWSER_SEARXNG_ORIGIN` | Başka bir SearXNG (JSON çıktısı açık, HTTPS veya loopback HTTP); uygulama kendi SearXNG'sini başlatmaz |
| `CONTEXT_BROWSER_ANSWERS_ORIGIN` | Başka bir yerel cevap motoru; uygulama model ve motoru başlatmaz |
| `CONTEXT_BROWSER_SEARXNG_DIR`, `CONTEXT_BROWSER_ENGINE_DIR` | Programların klasörü farklıysa |
| `CONTEXT_BROWSER_BRAVE_API_KEY`, `CONTEXT_BROWSER_SERPAPI_API_KEY` | SearXNG yanıt vermezse sırayla denenir |

## Geliştirme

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

### Klasörler

- `src/main/`: Pencere, sekme yöneticisi, gezinme politikası, okuma modu ve IPC uçları.
- `src/main/context-engine/`: Arama sağlayıcıları, kümeleme, önbellek, kota ve benzerlik.
- `src/main/context-integration/`: Motorun IPC'ye bağlanması, SQLite geçmişi, defter ve sayfa cevapları.
- `src/main/services/`: Yerel servisleri bulan, başlatan ve izleyen kod.
- `src/preload/`: Arayüze sunulan dar kapsamlı `window.contextBrowser` API'si.
- `src/renderer/`: Sekme şeridi, adres/arama çubuğu ve grafik arayüzü.
- `src/shared/`: Ortak IPC sözleşmeleri ve doğrulayıcılar.
- `engine/`: Sayfaları okuyan Python cevap motoru ve deneyleri ([README](engine/README.md)).
- `packaging/`: RPM tanımı, simge ve SearXNG ayarı.
- `tests/`: Birim ve güvenlik testleri.
- `docs/`, `phases/`: Rehber, mimari, güvenlik ve aşama belgeleri.
- `AGENTS.md`: Yapay zekâ ajanları için depo kuralları.

### Aşamalar ve ekip

| Aşama | Kapsam | Sorumlu | Belge |
| --- | --- | --- | --- |
| 1 | Electron çekirdeği, güvenli IPC, adres çubuğu, `WebContentsView` sekmeleri | İsmail Şaban Yıldırım | [Devir notu](phases/phase-01-foundation/HANDOFF.md) |
| 2 | Arama sağlayıcıları, bağlam kümeleme, önbellek ve kota, haritalar arası benzerlik | Muharrem Ünal | [Devir notu](phases/phase-02-context-engine/HANDOFF.md) |
| 3 | Graph Studio arayüzü, birleşik adres/arama çubuğu, SQLite geçmişi | Yusuf Emin Kavak | [Görevler](phases/phase-03-renderer/TODO.md) |

## Bilinen sınırlamalar

- Cevaplar, özetler ve tablolar yerel modelle hazırlanır. Kaynakla karşılaştırma hatayı azaltır, sıfırlamaz.
- Bazı siteler okunmayı reddeder. Alıntıya kaydırma da sayfa değiştiyse veya site engelliyorsa çalışmaz.
- Alakasız sayfa elemesi yalnız ilk 20 sonuca bakar; cevap motoru kapalıysa hiçbir sayfa gizlenmez.
- Geçmiş (40 harita), defter (500 kayıt), yer imleri (200) ve açık sekmeler (30) kullanıcı verisi klasöründe şifresiz tutulur.
- Yer imlerinde klasör ve içe/dışa aktarma yoktur.
- İndirme sürerken pencere kapatılırsa uygulama sorar; kapatılan indirme yarım kalır.
- Yalnız `http(s)` adresleri açılır. Kamera, mikrofon, konum ve bildirim istekleri engellenir.
- Pencerenin boyutu hatırlanır, ekrandaki yeri hatırlanmaz.
- Kota sayacı oturum içidir; sağlayıcının gerçek kullanımını veya faturasını göstermez.
- Üretimde kümeleme yerel TF-IDF ile yapılır; bulut LLM ve Ollama kümeleyicileri kodda bulunur ama bağlı değildir.
- Eklenti desteği, kullanıcı hesabı, eşitleme ve otomatik güncelleme yoktur.
