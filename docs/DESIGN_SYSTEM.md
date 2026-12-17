# Tasarım sistemi ve kullanıcı deneyimi
Belge Bölüm 10: lacivert #183454, petrol #0E747C. Aşağıdaki değerler öneri; kontrastı tema bazında test et.
## Tokenlar
- semantic CSS vars: --bg, --surface, --surface-raised, --text, --muted, --border, --primary, --accent, --focus, --danger, --success. Light: #F5F7FA bg, #FFFFFF surface, #142334 text; dark: #111B29 bg, #1B2A3B surface, #F1F5F9 text. Primary renkler belgeye göre; koyu temada erişilebilir açık tonlar türet. Normal metin ve etkileşim etiketi ≥4.5:1; çizgi/ikon/focus ≥3:1 hedef. Tema sistem/manuel, flicker yok.
- 4/8/12/16/24/32 boşluk; radius 6/10/14; 14–16 px UI, 18–22 başlık; sistem font, TR/EN karakterler; monospace URL gerektiğinde. Tıklama alanı ideal ≥44 px, yoğun araçlarda ≥32 px ve klavye desteği. Focus 2 px belirgin; hover tek sinyal değil. Reduced motion'da dekoratif animasyon yok.
- UI: Button/IconButton, Input/Search, Tabs, Breadcrumb, Splitter, Tooltip, Dialog, Toast, Status, Skeleton, Error, Empty, ResultCard, TagChip, TreeItem, Toggle, DataTable. Her variant disabled/pending/focus/error. Görsel ağırlık: harita ve kaynaklar; gereksiz dekorasyon yok.
## Masaüstü wireframe (önerilen)
```
[sekme A ×][sekme B ×][+]             [Geçmiş] [Ayarlar]
[← → ↻ ⌂] [adres/arama....................] [Kaydet] [SEO/GEO*]
[breadcrumb: kök > bağlam > alt harita]             [durum]
+-----------------------------------+-----------------------+
| HARİTA (ana alan)                 | Seçili bağlam         |
| merkez → 5–8 düğüm                 | Kaynak / URL / özet   |
| + / − / sığdır / liste / sıfırla  | Alt harita oluştur   |
+-----------------------------------+-----------------------+
[sağlayıcı / fallback / cache / hata / güvenlik durumu]
```
* SEO/GEO yalnız enabled ve geçerli web sekmesi; ana harita modunda bilgilendirici yardım. Split view: sol 320–480 px harita, sonuçlar ve breadcrumb, divider, sağ native web slot. SEO paneli açılınca native view küçülür veya SEO full-view olur; modal/panel açılışında native view örtüşme planı zorunlu.
- History: sol arama, etiket, kayıt listesi; sağ ağaç + ilişkiler ve liste. Settings: sağlayıcı, model, limit, görünüm, gizlilik, veri yönetimi, erişilebilirlik. SEO: genel bakış/teknik SEO/GEO/içerik/bulgular; kaynak, ölçüm zamanı, belirsiz veri.
- Geniş >=1440: 3 bölge; 1100–1439 dengeli; 800–1099: sonuç drawer veya alternatif liste; 640–799: tek kolon, tek aktif panel; min pencere 640x480 öneri, ekip onayı. %150 metin, 125/150/200% ekran ölçeği, çoklu monitör; horizontal overflow yalnız kontrollü grafik/tabloda. Mobil uygulama kapsam dışı.
## Akış ve durum
İlk açılış: sağlayıcı ve dış veri özeti -> arama (kılavuz olmadan) -> düğüm -> kaynak aç. Klavye: Ctrl/Cmd+L adres, Ctrl/Cmd+T yeni sekme, Ctrl/Cmd+W sekme, Ctrl/Cmd+Shift+T ancak restore güvenli ve destekliyse; Tab/oklar graf/list, Enter sonuç; ayrı Alt Harita butonu. Escape diyalog kapat; focus geri dönsün. Web sayfası focus ile uygulama shortcut çatışmasını ekip test eder. İlk sorgu boş/error/offline/rate limit/fallback/partial/timeout açık ve action sunar. Sonuç metni plain text; URL host açık, güvensiz şema reddi. Destructive eylemde kapsam ve onay. Toast tek bilgi kanalı değil; ekran okuyucu live region.
