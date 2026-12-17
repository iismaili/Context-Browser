# Context Browser — Frontend geliştirme kiti
**Sorumlu:** Yusuf Emin Kavak | **Dil:** Türkçe | **Sürüm:** 1.0 | 17.12.2026

Bu paket, Context_Browser_Proje_Raporu.docx (özellikle Bölüm 1, 5–10, 13–14, 16–18) temelinde hazırlanmış, uygulanabilir bir geliştirme yol haritasıdır. Çalışan uygulama veya doğrulanmış test sonucu değildir. SEO/GEO, raporda yer almayan yeni talep olarak ayrı genişleme fazıdır.

## Antigravity IDE'de ilk kullanım
1. ZIP'i çıkar; gizli `.agents` klasörünü de koru. Mevcut ortak repo varsa önce ekip ile hedef dizinleri karşılaştır; dosyaları üzerine yazma, birleştir.
2. Context Browser'ın Git kökünü Antigravity'de workspace olarak aç. Bu kitin AGENTS.md, .agents/rules, TODO.md, docs, phases ve templates dizinlerini köke yerleştir. Mevcut AGENTS.md ile çakışmaları ekipçe çöz.
3. Agent paneli → … → Customizations → Rules; yüklenen workspace kurallarını kontrol et. Güncel biçim `.agents/rules/*.md` + YAML `trigger:`; eski sürümde farklı tetikleyici görünürse kuralları IDE arayüzünden eşleştir, doğrulamadan devam etme.
4. `TODO.md` ve `phases/PHASE_00_DISCOVERY.md` ile başla. Her oturumda yalnızca ilk açık görev veya faz, belirtilen belge ve ilgili kaynak/test dosyalarını aç. Bütün paketi prompt'a yapıştırma.
5. İlk komut (kopyala):
   > AGENTS.md kurallarını uygula. TODO.md ve phases/PHASE_00_DISCOVERY.md dosyalarını oku. Repository'yi incele, mevcut teknolojileri ve ekip sınırlarını doğrula. P00 görevlerinden yalnızca sıradaki bağımlılığı hazır olanı planla ve uygula. Henüz onaylanmayan IPC veya paket seçimini uydurma. Test kanıtı bulunmayan kutuyu işaretleme. Faz sonu raporu ver ve dur.
6. Her görev sonrası test, diff ve kanıt; faz sonrası bir ekip üyesi PR incelemesi. Blokajı TODO'ya kaydet, yalnızca bağımsız mock/UI işlerine ilerle. Ekip onayı olmadan sonraki faza geçme.
7. Yeni sohbet açarken `TODO.md`, aktif faz dosyası ve son faz raporu yeterli. Kaynak kodun tamamını okumak yerine önce arama yap.

## Paket düzeni
- TODO.md: Ana kontrol listesi ve geçiş kapıları; tüm gerçek görevler ilgili faz dosyasında.
- phases/: Faz başına bağımsız TODO, bağımlılık, çıktı ve ölçülebilir kabul koşulları.
- .agents/rules/: Kısa zorunlu kurallar ve konuya göre yüklenen yönergeler.
- docs/: Sözleşme, mimari, tasarım, güvenlik, performans, SEO/GEO, test ayrıntıları.
- templates/: Faz raporu, performans kaydı ve ekip karar şablonları.

## Zaman ve kapsam
Proje 14 hafta; P00–P07 ile hafta 9 MVP hedefi (çekirdek entegrasyonu şart), P08–P12 ile v1.0. P13–P14 SEO/GEO, v1.0 sonrasında önerilen 2–3 haftalık ek kapsam; v1.0'i bloke etmez. Ekip kapasitesi onaylarsa MVP dondurulduktan sonra paralel mock geliştirilebilir. Başlangıçta eksik çekirdek işlerinde mock gerçek veriden açıkça ayrılmalıdır. Performans ve güvenlik hedefleri ölçülmeden garanti edilemez.
