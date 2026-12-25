# R07 — Öncelikli graph araması

Kullanıcı onayıyla R06'nın üzerine, liste merkezli sonuç ekranı yerine özgün bir
grafik merkezli arama deneyimi kuruldu.

- Uygulama açılırken tam grafik çalışma alanı, ortada arama formu.
- Arama sorgusu merkez düğüm; sağlayıcıdan dönen her kaynak (en fazla 20),
  kendine ait başlıklı düğüm ve merkez bağlantısı. Kaynak sırası korunur.
- Düğüm tıklaması veya klavyeyle aktivasyon, doğrulanmış kaynak URL'sini güvenli
  native sekmede açar. Önceki sekmedeki araştırmaya dönülebilir.
- Bağlam grafiği ikinci görünüm olarak korunur; filtre, alt arama, yakınlaştırma,
  kaydırma, sürükleme ve düzen sıfırlama çalışır.
- Koyu/açık tema seçimi yerel uygulama tercihinde saklanır.
- Offline HTML örnek veriler taşır; canlı arama veya web kaynak açma yetkisi yoktur.

## Sınırlar

Yeni bağımlılık veya yeni yetkili IPC kanalı eklenmedi. URL doğrulama,
sandbox, CSP ve süreç izolasyonu korunur. Yerel HTTP fixture ile gerçek
Electron arama ve kaynak sekmesi doğrulandı; dış servis kimlik bilgileri,
canlı arama sağlayıcıları ve imzalı dağıtım paketleri ayrıca doğrulanmalıdır.
Küçük ekranlarda yoğun grafikler için yakınlaştırma ve sürükleme kontrolleri vardır.

## Doğrulama

- `npm run release:check`: TypeScript, 113 Vitest testi, ESLint, Prettier,
  üretim derleme, katı CSP, JS/CSS bütçeleri ve fixture izolasyonu.
- `CONTEXT_BROWSER_QA_HEADLESS=1 npm run test:electron`: gerçek Electron,
  başlangıç, 20 kaynak/20 bağlantı, iki tema, bağlam görünümü, kaynak açma,
  arama motoru IPC, SQLite geçmiş, gezinme ve kapanış.
- `npm run preview:build`: tek dosya offline grafik önizlemesi.
